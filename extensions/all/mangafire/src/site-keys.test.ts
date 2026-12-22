import { describe, expect, it } from 'vitest';
import { createDefaultContext, SourceError } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import { FakeBrowserCapability, FakeBrowserPage } from '@manga-happiness/extractor-testkit';
import titles from '../fixtures/titles.json' with { type: 'json' };
import keyRetired from '../fixtures/key-retired.json' with { type: 'json' };
import { sources } from './index.js';
import { signVrf } from './vrf.js';
import type { SiteKeys } from './vrf.js';

const SITE = 'https://mangafire.to';
const SCRIPT = 'https://static.mangafire.test/assets/polyfill-1a2b3c.js';
const FIRST: SiteKeys = { prefix: 'mfa', sign: '11'.repeat(32), data: '22'.repeat(32) };
const SECOND: SiteKeys = { prefix: 'mfb', sign: '33'.repeat(32), data: '44'.repeat(32) };

/**
 * A site whose home names its signing module and whose API accepts only requests signed with [accepted] keys,
 * plus a browser whose page reveals the keys of [revealed], in order, one per task.
 */
function site(accepted: () => SiteKeys, revealed: SiteKeys[], failure?: () => SourceError | undefined) {
  const requests: HttpRequest[] = [];
  const pages: FakeBrowserPage[] = [];
  const browser = new FakeBrowserCapability({
    page: () => {
      const keys = revealed.shift();
      const page = new FakeBrowserPage({ evaluate: () => (keys ? { ...keys } : { prefix: 'bad', sign: 'x', data: 'y' }) });

      pages.push(page);

      return page;
    },
    ...(failure ? { failure } : {}),
  });
  let now = 0;
  const context = createDefaultContext({
    // The source's rate limit waits on this clock, so sleeping advances it.
    clock: {
      now: () => now,
      sleep: async (ms) => {
        now += ms;
      },
    },
    browser,
    http: {
      async request(input) {
        requests.push(input);
        const url = new URL(input.url);

        if (url.pathname === '/') {
          return new Response(`<html><script type="module" src="${SCRIPT}"></script></html>`, { headers: { 'content-type': 'text/html' } });
        }

        const vrf = url.searchParams.get('vrf') ?? '';
        const expected = accepted();
        const target = input.url.slice(SITE.length, input.url.search(/[?&]vrf=/));

        const [prefix, period] = vrf.split('.');

        if (prefix !== expected.prefix || vrf !== (await signVrf(target, parseInt(period ?? '', 36) * 600000, expected))) {
          return Response.json(keyRetired, { status: 403 });
        }

        return Response.json(titles);
      },
    },
  });
  const api = () => requests.filter((request) => new URL(request.url).pathname.startsWith('/api/'));

  return { source: sources['en.mangafire']!.createSource(context), browser, pages, requests, api };
}

describe('MangaFire site keys', () => {
  it('reads the keys once by an automatic browser task and signs with them', async () => {
    const { source, browser, pages, api } = site(() => FIRST, [FIRST]);

    expect((await source.getPopularManga(1)).items.length).toBeGreaterThan(0);
    await source.getLatestUpdates(1);
    expect(browser.tasks).toHaveLength(1);
    expect(browser.tasks[0]).toMatchObject({ url: `${SITE}/robots.txt`, origin: SITE });
    expect(pages[0]!.visited).toEqual([`${SITE}/robots.txt`]);
    expect(pages[0]!.evaluations[0]!.argument).toEqual({ script: SCRIPT, origin: SITE });
    expect(pages[0]!.evaluations[0]!.script).toContain('SubtleCrypto.prototype.importKey');
    expect(api()).toHaveLength(2);
  });

  it('reads the keys again once when the site retires them and repeats the request once', async () => {
    let current = FIRST;
    const { source, browser, api } = site(() => current, [FIRST, SECOND]);

    await source.getPopularManga(1);
    current = SECOND;
    expect((await source.getPopularManga(1)).items.length).toBeGreaterThan(0);
    expect(browser.tasks).toHaveLength(2);
    expect(api()).toHaveLength(3);

    // Keys the site refuses right after revealing them are an error, never a loop.
    current = { prefix: 'mfz', sign: '55'.repeat(32), data: '66'.repeat(32) };
    const refused = site(() => current, [FIRST, FIRST]);

    await expect(refused.source.getPopularManga(1)).rejects.toMatchObject({
      code: 'HTTP_ERROR',
      details: { status: 403, reason: 'key_retired' },
    });
    expect(refused.browser.tasks).toHaveLength(2);
    expect(refused.api()).toHaveLength(2);
  });

  it('reads retired keys again only once for concurrent requests', async () => {
    let current = FIRST;
    const { source, browser } = site(() => current, [FIRST, SECOND]);

    await source.getPopularManga(1);
    current = SECOND;
    await Promise.all([source.getPopularManga(1), source.getLatestUpdates(1), source.getPopularManga(2)]);
    expect(browser.tasks).toHaveLength(2);
  });

  it('fails with a typed error when the task cannot run or reveals no usable keys', async () => {
    const unavailable = site(
      () => FIRST,
      [FIRST],
      () => new SourceError('BROWSER_UNAVAILABLE', 'No solver'),
    );

    await expect(unavailable.source.getPopularManga(1)).rejects.toMatchObject({ code: 'BROWSER_UNAVAILABLE' });
    expect(unavailable.api()).toHaveLength(0);

    const garbled = site(() => FIRST, []);

    await expect(garbled.source.getPopularManga(1)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    expect(garbled.api()).toHaveLength(0);
  });
});
