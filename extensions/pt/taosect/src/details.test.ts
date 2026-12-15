import { describe, expect, it } from 'vitest';
import { createDefaultContext, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import chapterPage from '../fixtures/chapter.html?raw';
import project from '../fixtures/project.html?raw';
import { createSource } from './index.js';

const manga: Manga = {
  sourceId: 'pt.taosect',
  id: 'fixture-project-one',
  title: 'Listing title',
  url: 'https://taosect.com/projeto/fixture-project-one/',
  metadata: { slug: 'fixture-project-one' },
};
const chapter: Chapter = {
  sourceId: 'pt.taosect',
  id: 'cap-tulo-01',
  mangaId: 'fixture-project-one',
  name: 'Capítulo 01',
  url: 'https://taosect.com/leitor-online/projeto/fixture-project-one/cap-tulo-01/',
  metadata: { projectSlug: 'fixture-project-one', chapterSlug: 'cap-tulo-01' },
};
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);
const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=UTF-8' } });

function fixture(options: { pages?: string; image?: Response } = {}) {
  const requests: HttpRequest[] = [];
  let now = 0;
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

          if (url.hostname === 'cdn.example.test') return options.image ?? new Response(png, { headers: { 'content-type': 'image/png' } });
          if (url.pathname === '/projeto/fixture-project-one/') return html(project);
          if (url.pathname.startsWith('/leitor-online/projeto/')) return html(options.pages ?? chapterPage);

          throw new Error(`Unexpected controlled request: ${input.url}`);
        },
      },
    }),
  );

  return { source, requests };
}

describe('TaoSect details, chapters, pages and images', () => {
  it('reads project details, every genre and the origin status', async () => {
    const { source, requests } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false });

    expect(result.chapters).toBeUndefined();
    expect(result.manga).toEqual({
      sourceId: 'pt.taosect',
      id: 'fixture-project-one',
      title: 'Fixture Project One',
      url: 'https://taosect.com/projeto/fixture-project-one/',
      metadata: { slug: 'fixture-project-one' },
      alternateTitles: ['フィクスチャ'],
      coverUrl: 'https://taosect.com/wp-content/uploads/fixture-one.jpg',
      description: 'Primeiro parágrafo – “controlado”.\n\nSegundo parágrafo.',
      authors: ['Writer A', 'Writer B'],
      artists: ['Artist A'],
      genres: ['Comédia', 'Romance'],
      status: 'completed',
    });
    expect(requests.map((request) => request.url)).toEqual(['https://taosect.com/projeto/fixture-project-one/']);
  });

  it('lists unique chapters across volumes by URL-safe slug, highest number first, with textual numbers and UTC dates', async () => {
    const { source } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true });

    expect(result.manga).toBe(manga);
    expect(result.chapters?.map((value) => [value.id, value.name, value.number, value.uploadedAt])).toEqual([
      ['cap-tulo-10', 'Capítulo 10', '10', '2021-01-01T03:00:00.000Z'],
      ['cap-tulo-02-5', 'Capítulo 02,5', '2.5', undefined],
      ['cap-tulo-01', 'Capítulo 01', '1', '2020-05-28T03:00:00.000Z'],
      ['extra', 'Extra especial', undefined, undefined],
    ]);
    // IDs travel in the application's reader route, so they need no URL encoding.
    expect(result.chapters!.every((value) => encodeURIComponent(value.id) === value.id)).toBe(true);
    const first = result.chapters![2]!;

    expect(first).toEqual({ ...chapter, number: '1', uploadedAt: '2020-05-28T03:00:00.000Z' });
    expect(result.chapters![3]).not.toHaveProperty('number');
    expect(parseChapter(serializeChapter(first))).toEqual(first);
  });

  it('avoids network work when no update is requested and rejects foreign or mismatched references', async () => {
    const { source, requests } = fixture();

    expect(await source.getMangaUpdate({ manga, chapters: [chapter], fetchDetails: false, fetchChapters: false })).toEqual({
      manga,
      chapters: [chapter],
    });
    expect(requests).toHaveLength(0);
    await expect(
      source.getMangaUpdate({ manga: { ...manga, sourceId: 'pt.other' }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(
      source.getMangaUpdate({ manga: { ...manga, metadata: { slug: '../x' } }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(
      source.getPageList({ ...chapter, url: 'https://evil.test/leitor-online/projeto/fixture-project-one/cap-tulo-01/' }),
    ).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    await expect(source.getPageList({ ...chapter, id: 'cap-tulo-02' })).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    expect(requests).toHaveLength(0);
  });

  it('lists reader images in order from the page selector only', async () => {
    const { source, requests } = fixture();
    const pages = await source.getPageList(chapter);

    expect(pages.map((page) => [page.id, page.index, page.imageUrl])).toEqual([
      ['cap-tulo-01:0', 0, 'https://cdn.example.test/thumbnail?id=page-one&sz=w1000'],
      ['cap-tulo-01:1', 1, 'https://cdn.example.test/thumbnail?id=page-two&sz=w1000'],
      ['cap-tulo-01:2', 2, 'https://cdn.example.test/page-three.webp'],
    ]);
    expect(pages[0]).toMatchObject({ chapterId: chapter.id, url: chapter.url, metadata: {} });
    expect(requests[0]?.url).toBe(chapter.url);
    expect(await source.getImageUrl(pages[1]!)).toBe('https://cdn.example.test/thumbnail?id=page-two&sz=w1000');
  });

  it('fails a chapter without images instead of completing it empty', async () => {
    const { source } = fixture({ pages: '<html><body><select id="leitor_pagina_projeto"></select></body></html>' });

    await expect(source.getPageList(chapter)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('streams binary images with the site referer and rejects markup served as an image', async () => {
    const { source, requests } = fixture();
    const [page] = await source.getPageList(chapter);
    const image = await source.getImage(page!);

    expect(image.contentType).toBe('image/png');
    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)?.headers?.Referer).toBe('https://taosect.com/');

    const challenged = fixture({
      image: new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', {
        headers: { 'content-type': 'image/jpeg' },
      }),
    });

    await expect(challenged.source.getImage(page!)).rejects.toMatchObject({ code: 'CHALLENGE' });
    await expect(source.getImage({ ...page!, imageUrl: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});
