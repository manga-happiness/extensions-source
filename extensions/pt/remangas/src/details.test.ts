import { describe, expect, it } from 'vitest';
import { createDefaultContext, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import chapters from '../fixtures/chapters.json' with { type: 'json' };
import comic from '../fixtures/comic.json' with { type: 'json' };
import pages from '../fixtures/pages.json' with { type: 'json' };
import signerScript from '../fixtures/signer.js?raw';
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
  sourceId: 'pt.noxmanga',
  id: 'obra-fixture',
  title: 'Listing title',
  url: 'https://noxmangas.org/manga/obra-fixture',
  metadata: { slug: 'obra-fixture' },
};
const chapter: Chapter = {
  sourceId: 'pt.noxmanga',
  id: 'a1b2c3d4-0254',
  mangaId: 'obra-fixture',
  name: 'Capítulo 254 - O fim',
  number: '254',
  url: 'https://noxmangas.org/read/obra-fixture/capitulo-254',
  metadata: { mangaSlug: 'obra-fixture', slug: 'capitulo-254' },
  uploadedAt: '2026-11-30T12:00:00.000Z',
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
          if (url.pathname === '/_nix/signer.js') {
            return new Response(signerScript, { headers: { 'content-type': 'application/javascript' } });
          }

          if (url.pathname === '/api/v1/comics/slug/obra-fixture') return json(comic);
          if (url.pathname === '/api/v1/comics/slug/obra-fixture/chapters') return json(chapters);
          if (url.pathname === '/api/v1/chapters/a1b2c3d4-0254') return json(options.pages ?? pages);

          throw new Error(`Unexpected controlled request: ${input.url}`);
        },
      },
    }),
  );
  const api = () => requests.filter((request) => request.url.includes('/api/')).map((request) => request.url);

  return { source, requests, api };
}

describe('NoxManga details, chapters, pages and images', () => {
  it('reads details and the full chapter list by slug', async () => {
    const { source, api } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true });

    expect(api()).toEqual([
      'https://noxmangas.org/api/v1/comics/slug/obra-fixture',
      'https://noxmangas.org/api/v1/comics/slug/obra-fixture/chapters?page=1&per_page=10000&sort=newest',
    ]);
    expect(result.manga).toEqual({
      sourceId: 'pt.noxmanga',
      id: 'obra-fixture',
      title: 'Obra Fixture',
      url: 'https://noxmangas.org/manga/obra-fixture',
      metadata: { slug: 'obra-fixture' },
      coverUrl: 'https://cdn.example.test/covers/obra-fixture.webp',
      status: 'ongoing',
      genres: ['Manhwa', 'Ação'],
      alternateTitles: ['Fixture Work'],
      description: 'Sinopse “controlada”.',
    });
    expect(result.chapters?.map((value) => [value.id, value.name, value.number, value.uploadedAt])).toEqual([
      ['a1b2c3d4-0254', 'Capítulo 254 - O fim', '254', '2026-11-30T12:00:00.000Z'],
      ['a1b2c3d4-2535', 'Capítulo 253.5', '253.5', undefined],
      ['a1b2c3d4-0253', 'Capítulo 253', '253', undefined],
    ]);
    expect(result.chapters![0]).toEqual(chapter);
    expect(parseChapter(serializeChapter(chapter))).toEqual(chapter);
  });

  it('honours the update flags and rejects foreign or broken references', async () => {
    const { source, api } = fixture();

    expect((await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true })).manga).toBe(manga);
    expect(await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false })).not.toHaveProperty('chapters');
    expect(await source.getMangaUpdate({ manga, chapters: [chapter], fetchDetails: false, fetchChapters: false })).toEqual({
      manga,
      chapters: [chapter],
    });
    expect(api()).toHaveLength(2);
    await expect(
      source.getMangaUpdate({ manga: { ...manga, sourceId: 'pt.other' }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(
      source.getMangaUpdate({ manga: { ...manga, metadata: { slug: '../x' } }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(source.getPageList({ ...chapter, id: 'a/b' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(api()).toHaveLength(2);
  });

  it('lists chapter images ordered by page number', async () => {
    const { source, api } = fixture();
    const result = await source.getPageList(chapter);

    expect(api()).toEqual(['https://noxmangas.org/api/v1/chapters/a1b2c3d4-0254?skip_view=true']);
    expect(result.map((page) => [page.id, page.index, page.imageUrl])).toEqual([
      ['a1b2c3d4-0254:0', 0, 'https://cdn.example.test/obra-fixture/254/01.webp'],
      ['a1b2c3d4-0254:1', 1, 'https://cdn.example.test/obra-fixture/254/02.webp'],
    ]);
    expect(result[0]).toMatchObject({ chapterId: chapter.id, url: chapter.url, metadata: {} });
    expect(await source.getImageUrl(result[1]!)).toBe('https://cdn.example.test/obra-fixture/254/02.webp');
  });

  it('fails a chapter without images instead of completing it empty', async () => {
    await expect(fixture({ pages: { pages: [] } }).source.getPageList(chapter)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(fixture({ pages: {} }).source.getPageList(chapter)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(
      fixture({ pages: { pages: [{ number: 1, image_url: 'javascript:alert(1)' }] } }).source.getPageList(chapter),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('streams binary images unsigned with the site referer and rejects markup served as an image', async () => {
    const { source, requests } = fixture();
    const [page] = await source.getPageList(chapter);
    const image = await source.getImage(page!);

    expect(image.contentType).toBe('image/png');
    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)?.headers?.Referer).toBe('https://noxmangas.org/');
    expect(requests.at(-1)?.headers).not.toHaveProperty('X-Web-Signature');

    const challenged = fixture({
      image: new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', {
        headers: { 'content-type': 'image/jpeg' },
      }),
    });

    await expect(challenged.source.getImage(page!)).rejects.toMatchObject({ code: 'CHALLENGE' });
    await expect(source.getImage({ ...page!, imageUrl: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});
