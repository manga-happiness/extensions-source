import { describe, expect, it } from 'vitest';
import { createDefaultContext, SourceError } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, JsonValue } from '@manga-happiness/extractor-sdk';
import { CapturingSourceLogger, FakeBrowserCapability, FakeCheckPage } from '@manga-happiness/extractor-testkit';
import protectedFixture from '../fixtures/published-protected-sequence.json' with { type: 'json' };
import { createSource } from './index.js';

const SITE = 'https://toonlivre.net';
const HOUR = 60 * 60 * 1000;
/** The scripts wait on this clock, so a test never takes the time a page does. */
const SPEED = 50;
const chapter: Chapter = {
  sourceId: 'pt.toonlivre',
  id: 'chapter-1',
  mangaId: 'manga-one',
  name: '12',
  url: `${SITE}/controlled/12`,
  metadata: { mangaId: 'manga-one', chapterId: 'chapter-1', chapterNumber: '12' },
};
const another: Chapter = {
  ...chapter,
  id: 'chapter-2',
  url: `${SITE}/controlled/13`,
  metadata: { ...chapter.metadata, chapterId: 'chapter-2', chapterNumber: '13' },
};
const asks = { status: 403, body: { error: 'Reader verification required', requiresTurnstile: true, turnstileCData: 'bound' } };
const opens = { status: 200, body: protectedFixture.access as Record<string, unknown> };

interface Behaviour {
  /** What the site answers to an access without and with a token of its check. */
  without?: { status: number; body: Record<string, unknown> };
  with?: { status: number; body: Record<string, unknown> };
  /** Clicks an advertisement swallows before the link works. */
  swallowed?: number;
  /** The link loads the reader as a new page instead of moving inside the open one. */
  reloads?: boolean;
  linked?: boolean;
  passes?: boolean;
}

/** The pages of the site as far as its reader and the scripts of the source go, each with globals of its own. */
class ReaderSite {
  readonly accesses: { token: boolean }[] = [];
  /** Requests of the reader that reached the site after the access: each would spend the address of a page. */
  readonly spent: string[] = [];
  clicks = 0;
  private window!: Record<string, unknown>;
  private widget: (() => Promise<void>) | undefined;

  constructor(readonly behaviour: Behaviour) {}

  readonly page = new FakeCheckPage({
    evaluate: (script, argument) => this.run(script, argument),
    pass: async () => {
      if (this.behaviour.passes === false || !this.widget) return false;

      await this.widget();

      return true;
    },
  });

  open(address: string): void {
    const location = new URL(address);
    const timers = { setTimeout: (run: () => void, ms: number) => setTimeout(run, ms / SPEED) };
    const window: Record<string, unknown> = {
      URL,
      Request,
      Response,
      location,
      ...timers,
      Date: { now: () => Date.now() * SPEED },
      addEventListener: () => {},
      XMLHttpRequest: class {
        open() {}

        addEventListener() {}
      },
      fetch: async (input: string, init?: { body?: string }) => this.answer(new URL(input, location), init),
    };

    window.window = window;
    const link = {
      href: chapter.url,
      getClientRects: () => [1],
      removeAttribute: () => {},
      click: () => {
        if (this.clicks++ < (this.behaviour.swallowed ?? 0)) return;
        if (this.behaviour.reloads) this.open(chapter.url);
        else {
          location.href = chapter.url;
          void this.read();
        }
      },
    };

    window.document = {
      querySelectorAll: () => (this.behaviour.linked === false || location.pathname === '/controlled/12' ? [] : [link]),
    };
    this.window = window;
    this.widget = undefined;

    if (location.pathname === '/controlled/12') void this.read();
  }

  /** The site's own reader: it asks for the chapter, shows the check when told to and then loads the first page. */
  private async read(token?: string): Promise<void> {
    const { window } = this;
    const request = window.fetch as (input: string, init?: object) => Promise<Response>;
    const response = await request('/api/reader/chapter/access', {
      method: 'POST',
      body: JSON.stringify({ mangaId: 'manga-one', chapterId: 'chapter-1', turnstileToken: token ?? null }),
    });
    const body = (await response.json()) as { requiresTurnstile?: boolean; firstHandle?: { token: string } };

    if (body.requiresTurnstile) this.widget = () => this.read('PRIVATE-TOKEN');
    if (body.firstHandle) void request(`/api/${body.firstHandle.token}`);
  }

  private answer(url: URL, init?: { body?: string }): Response {
    if (url.pathname !== '/api/reader/chapter/access') {
      this.spent.push(url.pathname);

      return Response.json({}, { status: 404 });
    }

    const token = (JSON.parse(init!.body!) as { turnstileToken: string | null }).turnstileToken !== null;
    const { status, body } = token ? (this.behaviour.with ?? opens) : (this.behaviour.without ?? asks);

    this.accesses.push({ token });

    return Response.json(body, { status });
  }

  private async run(script: string, argument: JsonValue | undefined): Promise<JsonValue> {
    const { window } = this;
    const evaluate = new Function(...Object.keys(window), `return (${script})`) as (...globals: unknown[]) => (value: unknown) => unknown;
    const result = (await evaluate(...Object.values(window))(argument)) as JsonValue;

    // A page that was replaced meanwhile answers nothing.
    if (window !== this.window) throw new Error('Execution context was destroyed');

    return structuredClone(JSON.parse(JSON.stringify(result ?? null))) as JsonValue;
  }
}

function setup(behaviour: Behaviour = {}, direct: { status: number; body: Record<string, unknown> } = asks) {
  let now = 1_800_000_000_000;
  let generation = 1;
  const site = new ReaderSite(behaviour);
  const requests: HttpRequest[] = [];
  const log = new CapturingSourceLogger();
  const goto = site.page.goto.bind(site.page);

  site.page.goto = async (url, signal) => {
    await goto(url, signal);
    site.open(url);
  };
  const browser = new FakeBrowserCapability({ checkPage: () => site.page });
  const context = createDefaultContext({
    sourceId: 'pt.toonlivre',
    log,
    sessionScope: {
      id: 'controlled-session',
      get generation() {
        return generation;
      },
    },
    clock: {
      now: () => now,
      async sleep(ms) {
        now += ms;
      },
    },
    browser: {
      // The session moves to the identity of the browser that passed the check before the source goes on.
      resolve: async (request) => {
        const result = await browser.resolve(request);

        generation++;

        return result;
      },
    },
    http: {
      async request(request) {
        requests.push(request);

        if (request.url.endsWith('/chapter/access')) return Response.json(direct.body, { status: direct.status });
        if (request.url.includes('/mangas/search')) return Response.json({ mangas: [], pagination: { hasNextPage: false } });

        return Response.json(protectedFixture.pages[0]);
      },
    },
  });

  return {
    site,
    browser,
    requests,
    log,
    source: createSource(context),
    accesses: () => requests.filter(({ url }) => url.endsWith('/chapter/access')).length,
    advance: (ms: number) => (now += ms),
    now: () => now,
  };
}

describe('ToonLivre reader check without a person', () => {
  it('lets the site reader pass its check and leaves every page for the server', async () => {
    const run = setup({ swallowed: 1 });
    const pages = await run.source.getPageList(chapter);

    expect(pages).toHaveLength(3);
    expect(run.site.page.visited).toEqual([`${SITE}/manga-one`]);
    // An advertisement took the first click, and the reader still asked once before its check and once after it.
    expect(run.site.clicks).toBe(2);
    expect(run.site.accesses).toEqual([{ token: false }, { token: true }]);
    expect(run.site.page.passed).toEqual(['turnstile']);
    expect(run.site.spent).toEqual([]);
    // The authorization belongs to the session the check left, so the server can use it.
    const resolved = run.requests.length;

    await run.source.getImageUrl!(pages[0]!);
    expect(run.requests).toHaveLength(resolved + 1);
    expect(JSON.stringify([pages, run.site.page.evaluations.map(({ argument }) => argument ?? null)])).not.toMatch(/PRIVATE|[ZMA]{43}/);
  });

  it('asks for no check when the reader opens the chapter by itself, and goes back to the direct access', async () => {
    const run = setup({ without: opens });

    await expect(run.source.getPageList(chapter)).resolves.toHaveLength(3);
    expect(run.site.page.passed).toEqual([]);
    await run.source.getPageList(chapter);
    expect(run.accesses()).toBe(2);
  });

  it('opens the next chapter in the browser at once while the site asks every chapter for its check', async () => {
    const run = setup();

    await run.source.getPageList(chapter);
    await run.source.getPageList(chapter);
    expect(run.accesses()).toBe(1);
    expect(run.browser.verifications).toHaveLength(2);
    // A check that fails starts over from the direct access.
    run.site.behaviour.passes = false;
    await expect(run.source.getPageList(chapter)).rejects.toMatchObject({ code: 'BROWSER_FAILED' });
    await expect(run.source.getPageList(chapter)).rejects.toMatchObject({ code: 'BROWSER_FAILED' });
    expect(run.accesses()).toBe(2);
  });

  it.each([
    ['the link loads another page', { reloads: true }, [`${SITE}/manga-one`]],
    ['the page of the work does not list the chapter', { linked: false }, [`${SITE}/manga-one`, chapter.url]],
  ])('still collects the access after the check when %s', async (_name, behaviour, visited) => {
    const run = setup(behaviour);

    await expect(run.source.getPageList(chapter)).resolves.toHaveLength(3);
    expect(run.site.page.visited).toEqual(visited);
    expect(run.site.page.passed).toEqual(['turnstile']);
  });

  it.each([
    [
      'another chapter',
      { with: { status: 200, body: { ...opens.body, chapter: { ...protectedFixture.access.chapter, id: 'other' } } } },
      'INVALID_RESPONSE',
    ],
    ['a check the site does not accept', { with: asks }, 'BROWSER_FAILED'],
    ['a link that never works', { swallowed: 99 }, 'BROWSER_FAILED'],
    ['a chapter that needs an account', { without: { status: 403, body: { error: 'Entre na sua conta' } } }, 'HTTP_ERROR'],
  ])('fails for %s and mixes no pages', async (_name, behaviour, code) => {
    const run = setup(behaviour);

    await expect(run.source.getPageList(chapter)).rejects.toMatchObject({ code });
    expect(run.site.clicks).toBeLessThanOrEqual(4);
    expect(run.site.spent).toEqual([]);
  });

  it.each([
    [
      'restarts',
      { error: 'Bloqueio por reinício do Turnstile.', readerRestartLimited: true, retryAfterSeconds: 21600 },
      6 * HOUR,
      'check restarts',
    ],
    ['chapters', { error: 'Limite de capítulos.', readerChapterQuotaLimited: true, retryAfterSeconds: 90.5 }, 90_500, 'chapters'],
    ['open verifications', { ...asks.body, interactivePending: true }, 6 * HOUR, 'unfinished check'],
    ['the message of an open verification', { error: 'Interactive verification already in progress' }, 6 * HOUR, 'unfinished check'],
  ])('waits when the site limits %s, whoever finds it, and asks it nothing meanwhile', async (_name, body, wait, limit) => {
    const refusal = { status: 429, body };

    for (const run of [setup({}, refusal), setup({ without: refusal })]) {
      const limited = { code: 'SOURCE_LIMITED', details: { pausedUntil: run.now() + wait } };

      await expect(run.source.getPageList(chapter)).rejects.toMatchObject(limited);
      expect(run.site.page.passed).toEqual([]);
      expect(run.log.at('warn')).toMatchObject([{ tags: { limit, minutes: String(Math.ceil(wait / 60_000)) } }]);
      const { length } = run.requests;

      await expect(run.source.getPageList(another)).rejects.toMatchObject(limited);
      expect(run.requests).toHaveLength(length);
      // Only the reader waits.
      await expect(run.source.getSearchManga({ page: 1, query: 'work' })).resolves.toMatchObject({ items: [] });
      run.advance(wait);
      await expect(run.source.getPageList(chapter)).rejects.toBeInstanceOf(SourceError);
      expect(run.accesses()).toBe(2);
    }
  });
});
