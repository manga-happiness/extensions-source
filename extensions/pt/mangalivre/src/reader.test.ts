import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { BrowserObservation, BrowserPage, Chapter } from '@manga-happiness/extractor-sdk';
import { createSource } from './index.js';

const chapter: Chapter = {
  sourceId: 'pt.toonlivre',
  id: 'chapter-1',
  mangaId: 'manga-one',
  name: 'Capítulo 12',
  url: 'https://toonlivre.net/controlled/12',
  metadata: { mangaId: 'manga-one', chapterId: 'chapter-1', chapterNumber: '12' },
};
const cdn = 'https://cdn.toonlivre.net/obras/manga-one/12/';

function fixture(mode: 'success' | 'empty' | 'cancel' = 'success') {
  let now = 0;
  let stopped = 0;
  let late = false;
  let observer: ((resource: BrowserObservation) => boolean | void) | undefined;
  const aborted: boolean[] = [];
  const cancel = new AbortController();
  const page: BrowserPage = {
    async goto(url) {
      expect(url).toBe(chapter.url);

      for (const value of mode === 'success'
        ? [
            cdn + 'page_010.jpg',
            'https://slightly-free-mayfly.edgecompute.app/image?url=' + encodeURIComponent(cdn + 'page_002.jpg'),
            'https://evil.test/ad.png',
            'http://cdn.toonlivre.net/obras/manga-one/12/page_005.jpg',
            'https://cdn.toonlivre.net/obras/manga-one/13/page_005.jpg',
          ]
        : ['https://evil.test/ad.png']) {
        aborted.push(observer?.({ url: value, resourceType: 'image' }) === true);
      }
    },
    observeResources(listener) {
      observer = listener;

      return () => {
        observer = undefined;
        stopped++;
      };
    },
    async imageUrls() {
      if (mode !== 'success') return ['https://evil.test/ad.png'];
      if (now >= 750 && !late) {
        late = true;
        observer?.({ url: cdn + 'page_001.jpg', resourceType: 'image' });
      }

      return [cdn + 'page_002.jpg'];
    },
  };
  const source = createSource(
    createDefaultContext({
      clock: {
        now: () => now,
        async sleep(ms, signal) {
          signal?.throwIfAborted();
          now += ms;

          if (mode === 'cancel' && now >= 1000) cancel.abort();
          signal?.throwIfAborted();
        },
      },
      http: {
        async request() {
          return Response.json({ error: 'Reader verification required', requiresTurnstile: true }, { status: 403 });
        },
      },
      browser: {
        async resolve(request) {
          const result = await request.collect(page, request.signal ?? new AbortController().signal);

          if (!(await request.validate(result))) throw new Error('Invalid controlled collection');

          return result;
        },
      },
    }),
  );

  return { source, cancel, now: () => now, stopped: () => stopped, aborted };
}

describe('ToonLivre browser collection port', () => {
  it('waits one second after the last new valid page, filters unrelated resources and numerically orders images', async () => {
    const { source, now, stopped, aborted } = fixture();
    const result = await source.getPageList(chapter);

    expect(result.map((page) => page.imageUrl)).toEqual([cdn + 'page_001.jpg', cdn + 'page_002.jpg', cdn + 'page_010.jpg']);
    expect(now()).toBe(2000);
    expect(stopped()).toBe(1);
    expect(aborted).toEqual([true, true, false, false, false]);
  });

  it('times out rather than completing with an empty list', async () => {
    const { source, now, stopped } = fixture('empty');

    await expect(source.getPageList(chapter)).rejects.toMatchObject({
      code: 'INTERVENTION_EXPIRED',
    });
    expect(now()).toBe(120000);
    expect(stopped()).toBe(1);
  });

  it('cancels collection and removes observers promptly', async () => {
    const { source, cancel, stopped, now } = fixture('cancel');

    await expect(source.getPageList(chapter, { signal: cancel.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(now()).toBe(1000);
    expect(stopped()).toBe(1);
  });
});
