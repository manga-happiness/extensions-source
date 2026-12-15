import { describe, expect, it } from 'vitest';
import { createDefaultContext, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import details from '../fixtures/details.json' with { type: 'json' };
import pages from '../fixtures/pages.json' with { type: 'json' };
import { createSource } from './index.js';

const manga: Manga = {
  sourceId: 'pt.mangaflix',
  id: '9007199254740993',
  title: 'Original',
  url: 'https://mangaflix.net/br/manga/9007199254740993',
  metadata: {},
};
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);

function fixture(emptyPages = false, htmlImage = false) {
  let now = 0;
  const requests: HttpRequest[] = [];
  const source = createSource(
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
          const url = new URL(input.url);

          if (url.hostname === 'cdn.example.test') {
            return htmlImage
              ? new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', {
                  headers: { 'content-type': 'image/jpeg' },
                })
              : new Response(png, { headers: { 'content-type': 'image/png' } });
          }

          if (url.pathname.startsWith('/v1/mangas/')) return Response.json(details);
          if (url.pathname.startsWith('/v1/chapters/')) return Response.json(emptyPages ? { data: { images: [] } } : pages);

          throw new Error('Unexpected controlled request');
        },
      },
    }),
  );

  return { source, requests };
}

describe('MangaFlix details, chapters and images', () => {
  it('preserves textual identities, names, scans and UTC dates with Z', async () => {
    const { source, requests } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true });

    expect(result.manga).toMatchObject({
      id: manga.id,
      title: 'Detailed fixture',
      genres: ['Ação'],
      authors: ['Group A'],
      status: 'unknown',
    });
    expect(result.chapters?.[0]).toMatchObject({
      id: '9223372036854775807',
      name: 'Capítulo 12.5',
      number: '12.5',
      scanlator: 'Group A,Group B',
      uploadedAt: '2026-11-21T01:30:00.000Z',
    });
    expect(result.chapters?.[1]).toMatchObject({
      name: 'A named chapter',
      uploadedAt: '2026-11-20T17:00:00.000Z',
    });
    expect(parseChapter(serializeChapter(result.chapters![0]!))).toEqual(result.chapters?.[0]);
    expect(new URL(requests[0]!.url).pathname).toBe('/v1/mangas/9007199254740993');
  });

  it('preserves API image ordering and acquires bytes through the SDK with source Referer', async () => {
    const { source, requests } = fixture();
    const chapter = (await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true })).chapters![0]!;
    const result = await source.getPageList(chapter);

    expect(result.map((page) => page.imageUrl)).toEqual(pages.data.images.map((image) => image.default_url));
    expect(result.map((page) => page.index)).toEqual([0, 1]);
    expect(new URL(requests[1]!.url).searchParams.get('selected_language')).toBe('pt-br');
    const image = await source.getImage(result[0]!);

    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)?.headers?.Referer).toBe('https://mangaflix.net/');
    expect(await source.getImageUrl(result[1]!)).toBe(pages.data.images[1]?.default_url);
  });

  it('honors update flags and rejects empty pages or challenge HTML as successful content', async () => {
    const { source, requests } = fixture(true);

    expect(await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: false })).toEqual({ manga });
    expect(requests).toHaveLength(0);
    const chapter = (await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true })).chapters![0]!;

    await expect(source.getPageList(chapter)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    const bad = fixture(false, true).source;
    const badPage = (await bad.getPageList(chapter))[0]!;

    await expect(bad.getImage(badPage)).rejects.toMatchObject({ code: 'CHALLENGE' });
  });
});
