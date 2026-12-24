import { describe, expect, it } from 'vitest';
import { createDefaultContext, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import chapterPage from '../fixtures/chapter.html?raw';
import mangaPage from '../fixtures/manga.html?raw';
import { chapterDate } from './dates.js';
import { createSource } from './index.js';

const manga: Manga = {
  sourceId: 'pt.mangaonline',
  id: 'fixture-work-one',
  title: 'Listing title',
  url: 'https://mangaonline.love/manga/fixture-work-one/',
  metadata: { slug: 'fixture-work-one' },
};
const chapter: Chapter = {
  sourceId: 'pt.mangaonline',
  id: 'fixture-work-one-capitulo-12',
  mangaId: 'fixture-work-one',
  name: 'Capítulo 12',
  number: '12',
  url: 'https://mangaonline.love/capitulo/fixture-work-one-capitulo-12/',
  metadata: {},
  uploadedAt: '2026-10-26T03:00:00.000Z',
};
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);
const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=UTF-8' } });

function fixture(options: { pages?: string; image?: Response; work?: string } = {}) {
  const requests: HttpRequest[] = [];
  let now = Date.parse('2026-12-04T12:00:00Z');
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

          if (url.pathname.startsWith('/wp-content/')) {
            return options.image ?? new Response(png, { headers: { 'content-type': 'image/png' } });
          }

          if (url.pathname === '/manga/fixture-work-one/') return html(options.work ?? mangaPage);
          if (url.pathname.startsWith('/capitulo/')) return html(options.pages ?? chapterPage);

          throw new Error(`Unexpected controlled request: ${input.url}`);
        },
      },
    }),
  );

  return { source, requests };
}

describe('Manga Online details, chapters, pages and images', () => {
  it('reads details from the work page without numeric tags', async () => {
    const { source, requests } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false });

    expect(result.chapters).toBeUndefined();
    expect(result.manga).toEqual({
      sourceId: 'pt.mangaonline',
      id: 'fixture-work-one',
      title: 'Fixture Work One',
      url: 'https://mangaonline.love/manga/fixture-work-one/',
      metadata: { slug: 'fixture-work-one' },
      coverUrl: 'https://mangaonline.love/wp-content/uploads/fixture-one.jpg',
      description: 'Primeiro parágrafo.\n\nSegundo & último.',
      genres: ['Ação', 'Fantasia'],
      status: 'ongoing',
    });
    expect(requests.map((request) => request.url)).toEqual(['https://mangaonline.love/manga/fixture-work-one/']);
  });

  it('lists chapters in page order with slug IDs, numbers and dates from the relative list and the grid', async () => {
    const { source } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true });

    expect(result.manga).toBe(manga);
    expect(result.chapters?.map((value) => [value.id, value.name, value.number, value.uploadedAt])).toEqual([
      ['fixture-work-one-capitulo-12', 'Capítulo 12', '12', '2026-10-26T03:00:00.000Z'],
      ['fixture-work-one-capitulo-11-5', 'Capítulo 11,5', '11.5', '2025-12-02T03:00:00.000Z'],
      ['fixture-work-one-extra', 'Extra', undefined, undefined],
    ]);
    expect(result.chapters![0]).toEqual(chapter);
    expect(parseChapter(serializeChapter(chapter))).toEqual(chapter);
  });

  it('reads chapter links on the domain the site redirected to, matching grid dates by path', async () => {
    const { source } = fixture({ work: mangaPage.replaceAll('https://mangaonline.love/', 'https://mangaonline.example/') });
    const result = await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true });

    expect(result.chapters?.map((value) => [value.id, value.url, value.uploadedAt])).toEqual([
      ['fixture-work-one-capitulo-12', 'https://mangaonline.love/capitulo/fixture-work-one-capitulo-12/', '2026-10-26T03:00:00.000Z'],
      ['fixture-work-one-capitulo-11-5', 'https://mangaonline.love/capitulo/fixture-work-one-capitulo-11-5/', '2025-12-02T03:00:00.000Z'],
      ['fixture-work-one-extra', 'https://mangaonline.love/capitulo/fixture-work-one-extra/', undefined],
    ]);
  });

  it('dates grid days within six months of the relative date, as upstream', () => {
    const now = Date.parse('2026-01-10T12:00:00Z');

    expect(chapterDate('há 3 dias', '28 DE DEZ.', now)).toBe('2025-12-28T03:00:00.000Z');
    expect(chapterDate('há 2 meses', '5 DE NOV.', now)).toBe('2025-11-05T03:00:00.000Z');
    expect(chapterDate('há 1 hora', '29 DE FEV.', now)).toBe('2026-02-28T03:00:00.000Z');
    expect(chapterDate('há 3 dias', '31 DE FEV.', now)).toBeUndefined();
    expect(chapterDate('há 3 dias', undefined, now)).toBeUndefined();
  });

  it('avoids network work without update flags and rejects foreign or mismatched references', async () => {
    const { source, requests } = fixture();

    expect(await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: false })).toEqual({ manga });
    await expect(
      source.getMangaUpdate({ manga: { ...manga, sourceId: 'pt.other' }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    await expect(
      source.getMangaUpdate({ manga: { ...manga, metadata: { slug: '../x' } }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    await expect(source.getPageList({ ...chapter, id: 'outro' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(source.getPageList({ ...chapter, url: 'https://evil.test/capitulo/fixture-work-one-capitulo-12/' })).rejects.toMatchObject(
      {
        code: 'INVALID_ARGUMENT',
      },
    );
    expect(requests).toHaveLength(0);
  });

  it('lists only the chapter images, in order, as absolute URLs', async () => {
    const { source } = fixture();
    const pages = await source.getPageList(chapter);

    expect(pages.map((page) => [page.id, page.index, page.imageUrl])).toEqual([
      ['fixture-work-one-capitulo-12:0', 0, 'https://mangaonline.love/wp-content/uploads/chapters/fixture/01.jpg'],
      ['fixture-work-one-capitulo-12:1', 1, 'https://mangaonline.love/wp-content/uploads/chapters/fixture/02.jpg'],
    ]);
    expect(await source.getImageUrl(pages[1]!)).toBe('https://mangaonline.love/wp-content/uploads/chapters/fixture/02.jpg');
    await expect(
      fixture({ pages: '<html><body><div class="reader-content"></div></body></html>' }).source.getPageList(chapter),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('streams binary images without a referer and rejects markup served as an image', async () => {
    const { source, requests } = fixture();
    const [page] = await source.getPageList(chapter);
    const image = await source.getImage(page!);

    expect(image.contentType).toBe('image/png');
    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    // The site refuses images asked from its previous domain, which its links and redirects may still name.
    expect(requests.at(-1)).toMatchObject({ destination: 'image' });
    expect(new Headers(requests.at(-1)!.headers).has('referer')).toBe(false);

    const challenged = fixture({
      image: new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', {
        headers: { 'content-type': 'image/jpeg' },
      }),
    });

    await expect(challenged.source.getImage(page!)).rejects.toMatchObject({ code: 'CHALLENGE' });
    await expect(source.getImage({ ...page!, imageUrl: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it('streams covers without a referer', async () => {
    const { source, requests } = fixture();
    const cover = await source.getCover({ ...manga, coverUrl: 'https://mangaonline.example/wp-content/uploads/fixture-one.jpg' });

    expect(new Uint8Array(await new Response(cover.body).arrayBuffer())).toEqual(png);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ url: 'https://mangaonline.example/wp-content/uploads/fixture-one.jpg', destination: 'image' });
    expect(new Headers(requests[0]!.headers).has('referer')).toBe(false);

    await expect(source.getCover(manga)).rejects.toMatchObject({ code: 'COVER_NOT_FOUND' });
    await expect(source.getCover({ ...manga, coverUrl: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(
      fixture({ image: new Response('Forbidden', { status: 403 }) }).source.getCover({
        ...manga,
        coverUrl: 'https://mangaonline.example/wp-content/uploads/fixture-one.jpg',
      }),
    ).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 403 } });
  });
});
