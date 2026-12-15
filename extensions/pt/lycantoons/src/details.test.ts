import { describe, expect, it } from 'vitest';
import { createDefaultContext, DefaultHttpTransport, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, HttpWire, Manga } from '@manga-happiness/extractor-sdk';
import chapterPage from '../fixtures/chapter.html?raw';
import chapterRsc from '../fixtures/chapter.rsc?raw';
import chaptersPage from '../fixtures/chapters.html?raw';
import seriesPage from '../fixtures/series.html?raw';
import viewPages from '../fixtures/view-pages.json' with { type: 'json' };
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
  sourceId: 'pt.lycantoons',
  id: 'serie-fixture',
  title: 'Listing title',
  url: 'https://lycantoons.com/series/serie-fixture',
  metadata: { slug: 'serie-fixture' },
};
const chapter: Chapter = {
  sourceId: 'pt.lycantoons',
  id: '280',
  mangaId: 'serie-fixture',
  name: 'Capítulo 280',
  number: '280',
  url: 'https://lycantoons.com/series/serie-fixture/280?pages=13',
  metadata: { slug: 'serie-fixture', number: '280', pageCount: 13 },
  uploadedAt: '2026-11-30T12:00:00.000Z',
};
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);
const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });

function fixture(options: { reader?: Response; series?: Response; image?: Response } = {}) {
  const requests: HttpRequest[] = [];
  const source = createSource(
    createDefaultContext({
      clock: advancingClock(),
      http: {
        async request(input) {
          requests.push(input);
          const url = new URL(input.url);

          if (url.hostname === 'cdn.example.test' || url.hostname === 'cdn.lycantoons.com') {
            return options.image ?? new Response(png, { headers: { 'content-type': 'image/png' } });
          }

          if (url.pathname === '/series/serie-fixture') return options.series ?? html(seriesPage);
          if (url.pathname === '/series/serie-fixture/1') return html(chaptersPage);
          if (url.pathname === '/series/serie-fixture/280') return options.reader ?? html(chapterPage);
          if (url.pathname === '/api/chapters/4242/view-pages') {
            return new Response(JSON.stringify(viewPages), { headers: { 'content-type': 'application/json' } });
          }

          throw new Error(`Unexpected controlled request: ${input.url}`);
        },
      },
    }),
  );

  return { source, requests };
}

describe('Lycan Toons details, chapters, pages and images', () => {
  it('reads series details from the App Router flight data', async () => {
    const { source, requests } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false });

    expect(result.chapters).toBeUndefined();
    expect(result.manga).toEqual({
      sourceId: 'pt.lycantoons',
      id: 'serie-fixture',
      title: 'Série Fixture',
      url: 'https://lycantoons.com/series/serie-fixture',
      metadata: { slug: 'serie-fixture' },
      status: 'ongoing',
      coverUrl: 'https://cdn.example.test/covers/serie-fixture.webp',
      description: 'Descrição “controlada” 🐺 com acentos.',
      authors: ['Autora A'],
      genres: ['Ação', 'Vida escolar', 'custom_tag'],
    });
    expect(requests.map((request) => request.url)).toEqual(['https://lycantoons.com/series/serie-fixture']);
    // The site serves its pages only to what looks like a browser opening them.
    expect(requests[0]).toMatchObject({
      destination: 'document',
      headers: { Referer: 'https://lycantoons.com/', 'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7' },
    });
  });

  it('lists unique chapters from the first reader page, highest number first', async () => {
    const { source, requests } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true });

    expect(result.manga).toBe(manga);
    expect(requests.map((request) => request.url)).toEqual(['https://lycantoons.com/series/serie-fixture/1']);
    expect(result.chapters?.map((value) => [value.id, value.number, value.url, value.uploadedAt])).toEqual([
      ['280', '280', 'https://lycantoons.com/series/serie-fixture/280?pages=13', '2026-11-30T12:00:00.000Z'],
      ['279.5', '279.5', 'https://lycantoons.com/series/serie-fixture/279.5', undefined],
      ['279', '279', 'https://lycantoons.com/series/serie-fixture/279?pages=12', '2026-11-20T13:00:00.000Z'],
      ['extra', undefined, 'https://lycantoons.com/series/serie-fixture/extra', undefined],
    ]);
    const first = result.chapters![0]!;

    expect(first).toEqual(chapter);
    expect(parseChapter(serializeChapter(first))).toEqual(first);
  });

  it('avoids network work when no update is requested and rejects foreign or broken references', async () => {
    const { source, requests } = fixture();

    expect(await source.getMangaUpdate({ manga, chapters: [chapter], fetchDetails: false, fetchChapters: false })).toEqual({
      manga,
      chapters: [chapter],
    });
    await expect(
      source.getMangaUpdate({ manga: { ...manga, sourceId: 'pt.other' }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(
      source.getMangaUpdate({ manga: { ...manga, metadata: { slug: '../x' } }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(source.getPageList({ ...chapter, id: '279' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(requests).toHaveLength(0);
  });

  it('resolves the chapter id from the reader page, then lists its images in order', async () => {
    const { source, requests } = fixture();
    const pages = await source.getPageList(chapter);

    expect(requests.map((request) => request.url)).toEqual([
      'https://lycantoons.com/series/serie-fixture/280?pages=13',
      'https://lycantoons.com/api/chapters/4242/view-pages',
    ]);
    expect(pages.map((page) => [page.id, page.index, page.imageUrl])).toEqual([
      ['280:0', 0, 'https://cdn.example.test/chapters/4242/001.webp'],
      ['280:1', 1, 'https://cdn.example.test/chapters/4242/002.webp'],
      ['280:2', 2, 'https://cdn.example.test/chapters/4242/003.webp'],
    ]);
    expect(pages[0]).toMatchObject({ chapterId: '280', url: chapter.url, metadata: {} });
    expect(await source.getImageUrl(pages[1]!)).toBe('https://cdn.example.test/chapters/4242/002.webp');
  });

  it('reads a raw text/x-component reader response too', async () => {
    const { source } = fixture({ reader: new Response(chapterRsc, { headers: { 'content-type': 'text/x-component' } }) });

    expect(await source.getPageList(chapter)).toHaveLength(3);
  });

  it('fails pages whose data is missing instead of completing them empty', async () => {
    await expect(fixture({ reader: html('<html><body>changed</body></html>') }).source.getPageList(chapter)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    await expect(
      fixture({ series: html('<html><body>changed</body></html>') }).source.getMangaUpdate({
        manga,
        fetchDetails: true,
        fetchChapters: false,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(
      fixture({ reader: new Response('{"capituloId":1}', { headers: { 'content-type': 'application/json' } }) }).source.getPageList(
        chapter,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('streams binary images and rejects markup served as an image', async () => {
    const { source, requests } = fixture();
    const [page] = await source.getPageList(chapter);
    const image = await source.getImage(page!);

    expect(image.contentType).toBe('image/png');
    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.slice(0, -1).map((request) => request.destination)).toEqual(['document', 'empty']);
    expect(requests.at(-1)).toMatchObject({
      destination: 'image',
      initiator: chapter.url,
      headers: { Referer: 'https://lycantoons.com/' },
    });

    const challenged = fixture({
      image: new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', {
        headers: { 'content-type': 'image/jpeg' },
      }),
    });

    await expect(challenged.source.getImage(page!)).rejects.toMatchObject({ code: 'CHALLENGE' });
    await expect(source.getImage({ ...page!, imageUrl: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it('loads covers from the site CDN as a page of the site shows them', async () => {
    const { source, requests } = fixture();
    const cover = await source.getCover({ ...manga, coverUrl: 'https://cdn.lycantoons.com/covers/serie-fixture.png' });

    expect(cover.contentType).toBe('image/png');
    expect(new Uint8Array(await new Response(cover.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)).toMatchObject({
      url: 'https://cdn.lycantoons.com/covers/serie-fixture.png',
      destination: 'image',
      initiator: manga.url,
    });
    await expect(source.getCover({ ...manga, coverUrl: undefined })).rejects.toMatchObject({ code: 'COVER_NOT_FOUND' });
    await expect(
      fixture({
        image: new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', {
          headers: { 'content-type': 'image/png' },
        }),
      }).source.getCover({
        ...manga,
        coverUrl: 'https://cdn.lycantoons.com/covers/serie-fixture.png',
      }),
    ).rejects.toMatchObject({ code: 'CHALLENGE' });
  });

  it('reaches the site with the fetch metadata a browser sends, through the host transport', async () => {
    const sent: { url: string; headers: Headers }[] = [];
    const wire: HttpWire = {
      async send(exchange) {
        sent.push({ url: exchange.url.href, headers: new Headers(exchange.headers) });

        if (exchange.url.hostname === 'cdn.lycantoons.com') return new Response(png, { headers: { 'content-type': 'image/png' } });

        return html(seriesPage);
      },
      async close() {},
    };
    const source = createSource(
      createDefaultContext({ clock: advancingClock(), http: new DefaultHttpTransport({ wire, requestsPerSecond: 1000 }) }),
    );
    const metadata = (url: string) => {
      const headers = sent.find((entry) => entry.url === url)!.headers;

      return ['sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'referer'].map((name) => headers.get(name));
    };

    await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false });
    await (await source.getCover({ ...manga, coverUrl: 'https://cdn.lycantoons.com/covers/serie-fixture.png' })).body.cancel();

    expect(metadata(manga.url)).toEqual(['same-origin', 'navigate', 'document', 'https://lycantoons.com/']);
    expect(metadata('https://cdn.lycantoons.com/covers/serie-fixture.png')).toEqual([
      'same-site',
      'no-cors',
      'image',
      'https://lycantoons.com/',
    ]);
  });
});
