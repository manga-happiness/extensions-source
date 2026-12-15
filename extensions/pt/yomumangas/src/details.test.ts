import { describe, expect, it } from 'vitest';
import { createDefaultContext, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import chapters from '../fixtures/chapters.json' with { type: 'json' };
import details from '../fixtures/details.json' with { type: 'json' };
import reader from '../fixtures/reader.html?raw';
import { createSource } from './index.js';

const manga: Manga = {
  sourceId: 'pt.yomumangas',
  id: '87',
  title: 'Listing title',
  url: 'https://yomumangas.com/mangas/87/fixture-work-one',
  metadata: { slug: 'fixture-work-one' },
};
const chapter: Chapter = {
  sourceId: 'pt.yomumangas',
  id: '175',
  mangaId: '87',
  name: 'Capítulo 175 - Final',
  number: '175',
  url: 'https://yomumangas.com/mangas/87/fixture-work-one/175',
  metadata: { slug: 'fixture-work-one' },
};
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);

function fixture(options: { reader?: string; image?: Response } = {}) {
  const requests: HttpRequest[] = [];
  const source = createSource(
    createDefaultContext({
      http: {
        async request(input) {
          requests.push(input);
          const url = new URL(input.url);

          if (url.hostname === 'b2.yomumangas.com') return options.image ?? new Response(png, { headers: { 'content-type': 'image/png' } });
          if (url.href === 'https://api.yomumangas.com/mangas/87') return Response.json(details);
          if (url.href === 'https://api.yomumangas.com/mangas/87/chapters') return Response.json(chapters);
          if (url.href === 'https://yomumangas.com/mangas/87/fixture-work-one/175') {
            return new Response(options.reader ?? reader, { headers: { 'content-type': 'text/html; charset=UTF-8' } });
          }

          throw new Error(`Unexpected controlled request: ${input.url}`);
        },
      },
    }),
  );

  return { source, requests };
}

describe('Yomu Mangás details, chapters, pages and images', () => {
  it('reads details with merged genres and tags and the upstream status', async () => {
    const { source, requests } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false });

    expect(result.chapters).toBeUndefined();
    expect(result.manga).toEqual({
      sourceId: 'pt.yomumangas',
      id: '87',
      title: 'Fixture Work One',
      url: 'https://yomumangas.com/mangas/87/fixture-work-one',
      metadata: { slug: 'fixture-work-one' },
      coverUrl: 'https://b2.yomumangas.com/covers/fixture-one.webp',
      description: 'Sinopse controlada da obra.',
      authors: ['Writer A', 'Writer B'],
      artists: ['Artist A'],
      genres: ['Ação', 'Drama', 'Regressão'],
      status: 'hiatus',
    });
    expect(requests.map((request) => request.url)).toEqual(['https://api.yomumangas.com/mangas/87']);
  });

  it('lists chapters newest first by number text, with zoned dates only', async () => {
    const { source } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true });

    expect(result.manga).toBe(manga);
    expect(result.chapters?.map((value) => [value.id, value.name, value.number, value.url, value.uploadedAt])).toEqual([
      ['175', 'Capítulo 175 - Final', '175', 'https://yomumangas.com/mangas/87/fixture-work-one/175', undefined],
      ['81.0', 'Capítulo 81.0 - Retorno', '81.0', 'https://yomumangas.com/mangas/87/fixture-work-one/81.0', '2024-02-01T13:30:00.000Z'],
      ['1', 'Capítulo 1', '1', 'https://yomumangas.com/mangas/87/fixture-work-one/1', '2024-01-05T12:00:00.000Z'],
    ]);
    expect(result.chapters![0]).toEqual(chapter);
    expect(parseChapter(serializeChapter(result.chapters![1]!))).toEqual(result.chapters![1]);
  });

  it('takes the slug from the details when the reference has none', async () => {
    const { source } = fixture();
    const bare = { ...manga, url: 'https://yomumangas.com/mangas/87', metadata: {} };
    const result = await source.getMangaUpdate({ manga: bare, fetchDetails: true, fetchChapters: true });

    expect(result.chapters?.[0]?.url).toBe('https://yomumangas.com/mangas/87/fixture-work-one/175');
    await expect(source.getMangaUpdate({ manga: bare, fetchDetails: false, fetchChapters: true })).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
  });

  it('avoids network work without update flags and rejects foreign or mismatched references', async () => {
    const { source, requests } = fixture();

    expect(await source.getMangaUpdate({ manga, chapters: [chapter], fetchDetails: false, fetchChapters: false })).toEqual({
      manga,
      chapters: [chapter],
    });
    await expect(
      source.getMangaUpdate({ manga: { ...manga, sourceId: 'pt.other' }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    await expect(
      source.getMangaUpdate({ manga: { ...manga, id: '../87' }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    await expect(source.getPageList({ ...chapter, id: '174' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(source.getPageList({ ...chapter, url: 'https://evil.test/mangas/87/fixture-work-one/175' })).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    expect(requests).toHaveLength(0);
  });

  it('lists every b2 chapter reference of the reader page in order', async () => {
    const { source } = fixture();
    const pages = await source.getPageList(chapter);

    expect(pages.map((page) => [page.id, page.index, page.imageUrl])).toEqual([
      ['175:0', 0, 'https://b2.yomumangas.com/chapters/87/175/01.webp'],
      ['175:1', 1, 'https://b2.yomumangas.com/chapters/87/175/02.webp'],
      ['175:2', 2, 'https://b2.yomumangas.com/chapters/87/175/03.webp'],
    ]);
    expect(await source.getImageUrl(pages[0]!)).toBe('https://b2.yomumangas.com/chapters/87/175/01.webp');
  });

  it('fails when the reader page has no images', async () => {
    await expect(fixture({ reader: '<html><body>Sem páginas</body></html>' }).source.getPageList(chapter)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('streams binary images with the site referer and rejects markup served as an image', async () => {
    const { source, requests } = fixture();
    const [page] = await source.getPageList(chapter);
    const image = await source.getImage(page!);

    expect(image.contentType).toBe('image/png');
    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)?.headers?.Referer).toBe('https://yomumangas.com/');

    const challenged = fixture({
      image: new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', {
        headers: { 'content-type': 'image/jpeg' },
      }),
    });

    await expect(challenged.source.getImage(page!)).rejects.toMatchObject({ code: 'CHALLENGE' });
    await expect(source.getImage({ ...page!, imageUrl: 'https://evil.test/a.png' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});
