import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { BrowserObservation, Chapter } from '@manga-happiness/extractor-sdk';
import { createSource } from './index.js';
import { InMemorySessionStore, PlaywrightBrowserController, SessionManager, StandaloneRecovery } from '@manga-happiness/source-runtime';
import type { RuntimeBrowser, RuntimeSession } from '@manga-happiness/source-runtime';

const chapter: Chapter = {
  sourceId: 'pt.toonlivre',
  id: 'chapter-1',
  mangaId: 'manga-one',
  name: 'Capítulo 12',
  url: 'https://toonlivre.net/controlled/12',
  metadata: { mangaId: 'manga-one', chapterId: 'chapter-1', chapterNumber: '12' },
};
const urls = ['https://cdn.toonlivre.net/obras/manga-one/12/page_001.jpg', 'https://cdn.toonlivre.net/obras/manga-one/12/page_002.jpg'];

class ReaderBrowser extends PlaywrightBrowserController {
  opens = 0;

  override async open(session: RuntimeSession): Promise<RuntimeBrowser> {
    this.opens++;
    let observer: ((resource: BrowserObservation) => boolean | void) | undefined;
    let closed = false;

    return {
      sessionId: session.id,
      generation: session.generation,
      get closed() {
        return closed;
      },
      page: {
        async goto() {
          for (const url of urls) observer?.({ url, resourceType: 'image' });
        },
        observeResources(listener) {
          observer = listener;

          return () => {
            observer = undefined;
          };
        },
        async imageUrls() {
          return urls;
        },
      },
      async cookies() {
        return [];
      },
      async syncCookies() {},
      onLost() {
        return () => {};
      },
      async close() {
        closed = true;
      },
    };
  }
}

describe('ToonLivre source with the shared recovery runtime', () => {
  it.each([
    { status: 403, body: { error: 'Reader verification required', requiresTurnstile: true } },
    { status: 429, body: { error: 'Interactive verification already in progress' } },
  ])('reuses the $status intervention result on resume without another access POST', async ({ status, body }) => {
    let now = 0;
    let posts = 0;
    const clock = {
      now: () => now,
      async sleep(ms: number) {
        now += ms;
      },
    };
    const session = await new SessionManager(new InMemorySessionStore()).open({
      sourceId: 'pt.toonlivre',
      accountId: 'default',
      networkKey: 'direct',
    });
    const browser = new ReaderBrowser();
    const recovery = new StandaloneRecovery(browser, undefined, {
      clock,
      pollIntervalMs: 20,
      timeoutMs: 1000,
    });
    const source = createSource(
      createDefaultContext({
        sourceId: 'pt.toonlivre',
        clock,
        browser: recovery.browserCapability(session),
        http: {
          async request(input) {
            posts++;
            expect(input.headers).toMatchObject({
              Origin: 'https://toonlivre.net',
              Referer: chapter.url,
            });

            return Response.json(body, { status });
          },
        },
      }),
    );

    try {
      const first = await source.getPageList(chapter, { operationId: 'reader-operation' });
      const resumed = await source.getPageList(chapter, { operationId: 'reader-operation' });

      expect(resumed).toEqual(first);
      expect(first.map((page) => page.imageUrl)).toEqual(urls);
      expect(posts).toBe(1);
      expect(browser.opens).toBe(1);
      expect(session.cookieHeader('https://toonlivre.net')).toBe('');
      expect(session.status).toBe('UNVALIDATED');
      await expect(
        source.getPageList(
          { ...chapter, id: 'other', metadata: { ...chapter.metadata, chapterId: 'other' } },
          { operationId: 'reader-operation' },
        ),
      ).rejects.toMatchObject({ code: 'STALE_SESSION' });
      expect(posts).toBe(1);
    } finally {
      await recovery.close();
    }
  });
});
