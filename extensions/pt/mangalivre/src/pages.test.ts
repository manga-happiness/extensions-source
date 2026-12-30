import { describe, expect, it } from 'vitest';
import { createDefaultContext, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest } from '@manga-happiness/extractor-sdk';
import access from '../fixtures/access.json' with { type: 'json' };
import { createSource } from './index.js';

const chapter: Chapter = {
  sourceId: 'pt.toonlivre',
  id: '9223372036854775807',
  mangaId: '9007199254740993',
  name: 'Capítulo 12.5',
  number: '12.5',
  url: 'https://toonlivre.net/acao-historia-otima/12.5',
  metadata: {
    mangaId: '9007199254740993',
    chapterId: '9223372036854775807',
    chapterNumber: '12.5',
  },
};
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);

function fixture(status = 200, data: unknown = access) {
  const requests: HttpRequest[] = [];
  let now = 0;

  return {
    requests,
    source: createSource(
      createDefaultContext({
        clock: {
          now: () => now,
          async sleep(ms) {
            now += ms;
          },
        },
        http: {
          async request(input) {
            requests.push(input);

            return new URL(input.url).hostname === 'cdn.toonlivre.net'
              ? new Response(png, { headers: { 'content-type': 'image/png' } })
              : Response.json(data, { status });
          },
        },
      }),
    ),
  };
}

describe('ToonLivre direct reader access', () => {
  it('posts opaque IDs, filters/normalizes pages, removes duplicates and preserves source ordering', async () => {
    const { source, requests } = fixture();
    const pages = await source.getPageList(parseChapter(serializeChapter(chapter)));

    expect(requests[0]).toMatchObject({
      method: 'POST',
      url: 'https://toonlivre.net/api/reader/chapter/access',
    });
    expect(JSON.parse(requests[0]!.body as string)).toEqual({
      mangaId: '9007199254740993',
      chapterId: '9223372036854775807',
    });
    expect(requests[0]?.headers).toMatchObject({
      Origin: 'https://toonlivre.net',
      Referer: chapter.url,
      'content-type': 'application/json',
      'Accept-Language': 'pt-BR,en-US;q=0.9,en;q=0.8',
    });
    expect(requests[0]?.headers).not.toHaveProperty('Cookie');
    expect(requests[0]?.headers).not.toHaveProperty('User-Agent');
    expect(pages.map((page) => page.imageUrl)).toEqual([
      'https://cdn.toonlivre.net/obras/9007199254740993/12.5/page_001.jpg',
      'https://cdn.toonlivre.net/obras/9007199254740993/12.5/page_002.jpg',
    ]);
    expect(pages.map((page) => page.index)).toEqual([0, 1]);
    const image = await source.getImage(pages[0]!);

    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)?.headers?.Referer).toBe(chapter.url);
    expect(requests.at(-1)?.headers?.['Accept-Language']).toBe('pt-BR,en-US;q=0.9,en;q=0.8');
  });

  it('asks for reader verification only when the site requires it, waits when told to, and keeps other errors as HTTP errors', async () => {
    for (const error of ['Reader verification required', 'Turnstile verification failed']) {
      await expect(fixture(403, { error, requiresTurnstile: true }).source.getPageList(chapter)).rejects.toMatchObject({
        code: 'READER_VERIFICATION_REQUIRED',
      });
    }

    // The site's reader shows only a wait then, so nobody could pass a check.
    await expect(fixture(429, { error: 'Interactive verification already in progress' }).source.getPageList(chapter)).rejects.toMatchObject(
      { code: 'SOURCE_LIMITED' },
    );

    // A refusal a person cannot solve keeps the site's message instead of opening a verification.
    for (const refusal of [{ error: 'Registered users only' }, { error: 'Registered users only', requiresTurnstile: false }]) {
      await expect(fixture(403, refusal).source.getPageList(chapter)).rejects.toMatchObject({
        code: 'HTTP_ERROR',
        message: 'Registered users only',
        details: { status: 403 },
      });
    }

    for (const [status, error] of [
      [404, 'Not Found'],
      [404, 'Reader verification required'],
      [429, 'Rate limit exceeded'],
      [429, 'Reader verification required'],
    ] as const) {
      await expect(fixture(status, { error }).source.getPageList(chapter)).rejects.toMatchObject({
        code: 'HTTP_ERROR',
      });
    }

    await expect(fixture(500, { error: 'Reader verification required' }).source.getPageList(chapter)).rejects.toMatchObject({
      code: 'HTTP_ERROR',
    });
    await expect(fixture(503, { error: 'Temporarily unavailable' }).source.getPageList(chapter)).rejects.toMatchObject({
      code: 'HTTP_ERROR',
      message: 'Temporarily unavailable',
    });
    const html = createSource(
      createDefaultContext({
        http: {
          async request() {
            return new Response('<html>Forbidden</html>', { status: 403, headers: { 'content-type': 'text/html' } });
          },
        },
      }),
    );

    await expect(html.getPageList(chapter)).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 403 } });
  });

  it('never treats empty or unrelated image lists as a completed chapter', async () => {
    await expect(fixture(200, { chapter: { pages: [] } }).source.getPageList(chapter)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(
      fixture(200, { chapter: { pages: ['https://unrelated.test/image.jpg'] } }).source.getPageList(chapter),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    const { source, requests } = fixture();

    await expect(source.getPageList({ ...chapter, id: 'wrong-chapter' })).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    expect(requests).toHaveLength(0);
  });
});
