import { describe, expect, it } from 'vitest';
import { createDefaultContext, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import details from '../fixtures/manga.json' with { type: 'json' };
import pages from '../fixtures/pages.json' with { type: 'json' };
import { createSource } from './index.js';

/** Fake clock whose `sleep` advances time, as the SDK request gate waits until the clock reaches the next start. */
const advancingClock = () => {
  let now = 0;

  return {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms;
    },
  };
};

const manga: Manga = {
  sourceId: 'pt.yomucomics',
  id: 'obra-fixture',
  title: 'Listing title',
  url: 'https://yomu.com.br/obra/obra-fixture',
  metadata: { slug: 'obra-fixture' },
};
const chapter: Chapter = {
  sourceId: 'pt.yomucomics',
  id: '10.5',
  mangaId: 'obra-fixture',
  name: 'Capítulo 10.5',
  number: '10.5',
  url: 'https://yomu.com.br/ler/obra-fixture/10.5',
  metadata: { slug: 'obra-fixture', number: '10.5', apiId: 'ch-0003' },
  uploadedAt: '2026-11-30T15:00:00.000Z',
};
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

function fixture(options: { pages?: unknown; image?: Response } = {}) {
  const requests: HttpRequest[] = [];
  const source = createSource(
    createDefaultContext({
      clock: advancingClock(),
      http: {
        async request(input) {
          requests.push(input);
          const url = new URL(input.url);

          if (url.hostname === 'cdn.example.test') return options.image ?? new Response(png, { headers: { 'content-type': 'image/png' } });
          if (url.pathname === '/manga/obra-fixture') return json(details);
          if (url.pathname === '/chapter/obra-fixture/10.5') return json(options.pages ?? pages);

          throw new Error(`Unexpected controlled request: ${input.url}`);
        },
      },
    }),
  );

  return { source, requests };
}

describe('Yomu Comics details, chapters, pages and images', () => {
  it('reads details and chapters from one API response', async () => {
    const { source, requests } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true });

    expect(requests.map((request) => request.url)).toEqual(['https://yomu.tauruus.com/manga/obra-fixture']);
    expect(result.manga).toEqual({
      sourceId: 'pt.yomucomics',
      id: 'obra-fixture',
      title: 'Obra Fixture',
      url: 'https://yomu.com.br/obra/obra-fixture',
      metadata: { slug: 'obra-fixture' },
      coverUrl: 'https://cdn.example.test/covers/obra-fixture.webp',
      status: 'cancelled',
      description: 'Sinopse “controlada” com acentuação.',
      authors: ['Autor A'],
      genres: ['Ação', 'Fantasia'],
    });
    expect(result.chapters?.map((value) => [value.id, value.name, value.metadata.apiId, value.uploadedAt])).toEqual([
      ['10.5', 'Capítulo 10.5', 'ch-0003', '2026-11-30T15:00:00.000Z'],
      ['2', 'Capítulo 2 - O retorno', 'ch-0002', '2026-11-25T03:00:00.000Z'],
      ['1', 'Capítulo 1', 'ch-0001', undefined],
    ]);
    expect(result.chapters![0]).toEqual(chapter);
    expect(parseChapter(serializeChapter(chapter))).toEqual(chapter);
  });

  it('honours the update flags', async () => {
    const { source, requests } = fixture();

    expect((await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true })).manga).toBe(manga);
    expect(await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false })).not.toHaveProperty('chapters');
    expect(await source.getMangaUpdate({ manga, chapters: [chapter], fetchDetails: false, fetchChapters: false })).toEqual({
      manga,
      chapters: [chapter],
    });
    expect(requests).toHaveLength(2);
  });

  it('rejects foreign or inconsistent references without network work', async () => {
    const { source, requests } = fixture();

    await expect(
      source.getMangaUpdate({ manga: { ...manga, sourceId: 'pt.other' }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(
      source.getMangaUpdate({ manga: { ...manga, metadata: { slug: '../x' } }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(source.getPageList({ ...chapter, id: '11' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(requests).toHaveLength(0);
  });

  it('lists chapter images by work and number', async () => {
    const { source, requests } = fixture();
    const result = await source.getPageList(chapter);

    expect(requests[0]!.url).toBe('https://yomu.tauruus.com/chapter/obra-fixture/10.5');
    expect(result.map((page) => [page.id, page.index, page.imageUrl])).toEqual([
      ['10.5:0', 0, 'https://cdn.example.test/obra-fixture/10.5/01.webp'],
      ['10.5:1', 1, 'https://cdn.example.test/obra-fixture/10.5/02.webp'],
    ]);
    expect(result[0]).toMatchObject({ chapterId: '10.5', url: chapter.url, metadata: {} });
    expect(await source.getImageUrl(result[1]!)).toBe('https://cdn.example.test/obra-fixture/10.5/02.webp');
  });

  it('fails a chapter without images instead of completing it empty', async () => {
    await expect(fixture({ pages: { pages: [] } }).source.getPageList(chapter)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(fixture({ pages: {} }).source.getPageList(chapter)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(fixture({ pages: { pages: ['javascript:alert(1)'] } }).source.getPageList(chapter)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('streams binary images with the site referer and rejects markup served as an image', async () => {
    const { source, requests } = fixture();
    const [page] = await source.getPageList(chapter);
    const image = await source.getImage(page!);

    expect(image.contentType).toBe('image/png');
    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)?.headers?.Referer).toBe('https://yomu.com.br/');

    const challenged = fixture({
      image: new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', {
        headers: { 'content-type': 'image/jpeg' },
      }),
    });

    await expect(challenged.source.getImage(page!)).rejects.toMatchObject({ code: 'CHALLENGE' });
    await expect(source.getImage({ ...page!, imageUrl: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});
