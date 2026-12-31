// SPDX-License-Identifier: Apache-2.0
// Tests of the port of Keiyoushi extensions-source, src/pt/montetai, 8ca05b73ada878e8619bd9ed342171bffda107f4.
// Changes: deterministic synthetic fixtures through an injected transport and clock; no network.
import { describe, expect, it } from 'vitest';
import { createDefaultContext, SourceError } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import catalog from '../fixtures/catalog.html?raw';
import catalogLast from '../fixtures/catalog-last.html?raw';
import reader from '../fixtures/reader.html?raw';
import work from '../fixtures/work.html?raw';
import workChapters2 from '../fixtures/work-chapters-2.html?raw';
import { createSource } from './index.js';
import { manifest } from './manifest.js';

const NOW = Date.UTC(2026, 11, 22, 12);
const SITE = 'https://montetaiscanlator.xyz';
const SLUG = 'cavaleiro-sintetico';
const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=UTF-8' } });
const webp = (contentType = 'image/webp') =>
  new Response(
    new Uint8Array([
      ...Array.from('RIFF', (char) => char.charCodeAt(0)),
      0x40,
      0x27,
      0x06,
      0x00,
      ...Array.from('WEBPVP8 ', (char) => char.charCodeAt(0)),
    ]),
    {
      headers: { 'content-type': contentType },
    },
  );

type Route = (url: URL, request: HttpRequest) => Response | undefined;

function fixture(route: Route = () => undefined) {
  const requests: HttpRequest[] = [];
  let now = NOW;
  const source = createSource(
    createDefaultContext({
      clock: {
        now: () => now,
        async sleep(ms, signal) {
          signal?.throwIfAborted();
          now += ms;
        },
      },
      http: {
        async request(input) {
          requests.push(input);
          const url = new URL(input.url);
          const routed = route(url, input);

          if (routed) return routed;
          if (url.pathname === '/obras/') return html(url.searchParams.get('mt_page') === '2' ? catalogLast : catalog);
          if (url.pathname === `/obra/${SLUG}/`) return html(url.searchParams.get('mt_chapter_page') === '2' ? workChapters2 : work);
          if (url.pathname === `/obra/${SLUG}/capitulo-3/`) return html(reader);
          if (url.hostname === 'cdn.montetaiscanlator.xyz') return webp();

          throw new Error(`Unexpected controlled request: ${input.url}`);
        },
      },
    }),
  );

  return { source, requests, now: () => now };
}

const stored: Manga = {
  sourceId: manifest.id,
  id: SLUG,
  title: 'Cavaleiro Sintético',
  url: `${SITE}/obra/${SLUG}/`,
  metadata: { slug: SLUG },
};
/** A work stored by version 1.0 on the madara theme, with its `/manga/` address. */
const legacy: Manga = { ...stored, url: `${SITE}/manga/${SLUG}/`, metadata: { slug: SLUG, postId: '77' } };
const chapter: Chapter = {
  sourceId: manifest.id,
  id: 'capitulo-3',
  mangaId: SLUG,
  name: 'Capítulo 3',
  url: `${SITE}/obra/${SLUG}/capitulo-3/`,
  metadata: { slug: SLUG },
};
const failure = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );

  expect(error).toBeInstanceOf(SourceError);

  return error as SourceError;
};

describe('Monte Tai catalog', () => {
  it('declares the implemented capabilities', () => {
    expect(manifest.version).toBe('1.1.4');
    expect(manifest.capabilities).toMatchObject({
      popular: true,
      latestUpdates: true,
      filters: true,
      dynamicFilters: true,
      imageUrlResolution: true,
      upstreamIdentity: 'online',
    });
  });

  it('lists popular and latest works from /obras/ with mt_sort and mt_page, three requests per second', async () => {
    const { source, requests, now } = fixture();
    const popular = await source.getPopularManga(1);

    expect(requests[0]).toMatchObject({ url: `${SITE}/obras/?mt_sort=views&mt_page=1`, destination: 'document' });
    expect(popular).toEqual({
      page: 1,
      hasNextPage: true,
      items: [
        {
          sourceId: manifest.id,
          id: SLUG,
          title: 'Cavaleiro Sintético',
          url: `${SITE}/obra/${SLUG}/`,
          metadata: { slug: SLUG, postId: '77' },
          status: 'ongoing',
          coverUrl: 'https://cdn.montetaiscanlator.xyz/monte-tai/media/77/cover-fixture.png',
        },
        {
          sourceId: manifest.id,
          id: 'torre-de-teste',
          title: 'Torre de Teste',
          url: `${SITE}/obra/torre-de-teste/`,
          metadata: { slug: 'torre-de-teste', postId: '91' },
          status: 'hiatus',
          coverUrl: 'https://cdn.montetaiscanlator.xyz/monte-tai/media/91/cover-fixture.png',
        },
      ],
    });

    const latest = await source.getLatestUpdates(2);

    expect(requests[1]!.url).toBe(`${SITE}/obras/?mt_sort=latest&mt_page=2`);
    expect(latest).toMatchObject({ page: 2, hasNextPage: false, items: [{ id: 'ultima-obra', status: 'completed' }] });

    for (let page = 1; page <= 2; page++) await source.getPopularManga(page);

    expect(now() - NOW).toBeGreaterThanOrEqual(333);
  });

  it('reads the select filters of the catalog form and searches with them', async () => {
    const { source, requests } = fixture();
    const filters = await source.getFilters!();

    expect(filters.map((filter) => [filter.id, filter.label, filter.type, filter.defaultValue, filter.choices?.length])).toEqual([
      ['mt_genre', 'Gênero', 'select', '', 3],
      ['mt_status', 'Status', 'select', '', 3],
      ['mt_sort', 'Ordenar por', 'select', 'latest', 2],
    ]);
    expect(filters[0]!.choices![1]).toEqual({ value: 'acao', label: 'Ação' });

    const result = await source.getSearchManga({ page: 1, query: ' cavaleiro ', filters: { mt_genre: 'fantasia', mt_sort: 'views' } });

    expect(requests).toHaveLength(2);
    expect(requests[1]!.url).toBe(`${SITE}/obras/?s=cavaleiro&mt_genre=fantasia&mt_sort=views&mt_page=1`);
    expect(result.items[0]!.id).toBe(SLUG);

    await source.getSearchManga({ page: 1, query: 'torre' });
    expect(requests[2]!.url).toBe(`${SITE}/obras/?s=torre&mt_page=1`);
    expect((await failure(source.getSearchManga({ page: 1, filters: { mt_genre: 'unknown' } }))).code).toBe('INVALID_FILTER');
  });

  it('reports a changed catalog as a typed error, never as an empty page', async () => {
    const noForm = fixture((url) =>
      url.pathname === '/obras/' ? html('<html><body><div class="mtv-grid"></div></body></html>') : undefined,
    );

    expect((await failure(noForm.source.getPopularManga(1))).code).toBe('INVALID_RESPONSE');
    const noLink = fixture((url) =>
      url.pathname === '/obras/' ? html(catalog.replace('href="https://montetaiscanlator.xyz/obra/cavaleiro-sintetico/"', '')) : undefined,
    );

    expect((await failure(noLink.source.getPopularManga(1))).code).toBe('INVALID_RESPONSE');
    const failed = fixture((url) => (url.pathname === '/obras/' ? html('erro', 503) : undefined));

    expect(await failure(failed.source.getPopularManga(1))).toMatchObject({ code: 'HTTP_ERROR', details: { status: 503 } });
    const noSelects = fixture((url) => (url.pathname === '/obras/' ? html('<form class="mtv-filters"></form>') : undefined));

    expect((await failure(noSelects.source.getFilters!())).code).toBe('INVALID_RESPONSE');
  });
});

describe('Monte Tai details and chapters', () => {
  it('reads details and every chapter page by mt_chapter_page, keeping the first copy of each chapter', async () => {
    const { source, requests } = fixture();
    const update = await source.getMangaUpdate({ manga: stored, fetchDetails: true, fetchChapters: true });

    expect(requests.map((request) => request.url)).toEqual([`${SITE}/obra/${SLUG}/`, `${SITE}/obra/${SLUG}/?mt_chapter_page=2`]);
    expect(requests[1]!.headers?.Referer).toBe(`${SITE}/obra/${SLUG}/`);
    expect(update.manga).toEqual({
      sourceId: manifest.id,
      id: SLUG,
      title: 'Cavaleiro Sintético',
      url: `${SITE}/obra/${SLUG}/`,
      metadata: { slug: SLUG, postId: '77' },
      status: 'ongoing',
      description: 'Uma sinopse sintética para testes.',
      coverUrl: 'https://cdn.montetaiscanlator.xyz/monte-tai/media/77/cover-fixture.png',
    });
    expect(update.chapters).toEqual([
      {
        sourceId: manifest.id,
        id: 'capitulo-3',
        mangaId: SLUG,
        name: 'Capítulo 3',
        url: `${SITE}/obra/${SLUG}/capitulo-3/`,
        metadata: { slug: SLUG },
        uploadedAt: '2026-12-20T15:30:00.000Z',
      },
      {
        sourceId: manifest.id,
        id: 'capitulo-2',
        mangaId: SLUG,
        name: 'Capítulo 2',
        url: `${SITE}/obra/${SLUG}/capitulo-2/`,
        metadata: { slug: SLUG },
        uploadedAt: '2026-12-13T15:00:00.000Z',
      },
      {
        sourceId: manifest.id,
        id: 'capitulo-1',
        mangaId: SLUG,
        name: 'Capítulo 1',
        url: `${SITE}/obra/${SLUG}/capitulo-1/`,
        metadata: { slug: SLUG },
      },
    ]);
  });

  it('reads a work stored with the legacy /manga/ address from /obra/ and honors the update flags', async () => {
    const { source, requests } = fixture();
    const details = await source.getMangaUpdate({ manga: legacy, fetchDetails: true, fetchChapters: false });

    expect(requests.map((request) => request.url)).toEqual([`${SITE}/obra/${SLUG}/`]);
    expect(details.manga).toMatchObject({ id: SLUG, url: `${SITE}/obra/${SLUG}/`, metadata: { slug: SLUG, postId: '77' } });
    expect(details.chapters).toBeUndefined();

    const bare = await source.getMangaUpdate({ manga: { ...legacy, metadata: {} }, fetchDetails: false, fetchChapters: true });

    expect(bare.manga).toEqual({ ...legacy, metadata: {} });
    expect(bare.chapters).toHaveLength(3);
    expect(await source.getMangaUpdate({ manga: stored, fetchDetails: false, fetchChapters: false })).toEqual({ manga: stored });
    expect(requests).toHaveLength(3);
  });

  it('lists and opens works without a cover, which have no post ID', async () => {
    const { source } = fixture((url) => {
      if (url.pathname === '/obras/') return html(catalog.replace(/<img src="[^"]*\/77\/[^"]*" alt="" \/>/, ''));
      if (url.pathname === `/obra/${SLUG}/`) return html(work.replace(/<img class="mtv-work-cover"[^>]*>/, ''));

      return undefined;
    });
    const { items } = await source.getPopularManga(1);

    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      sourceId: manifest.id,
      id: SLUG,
      title: 'Cavaleiro Sintético',
      url: `${SITE}/obra/${SLUG}/`,
      metadata: { slug: SLUG },
      status: 'ongoing',
    });

    const { manga } = await source.getMangaUpdate({ manga: items[0]!, fetchDetails: true, fetchChapters: false });

    expect(manga).toEqual({ ...items[0], description: 'Uma sinopse sintética para testes.' });
  });

  it('refuses foreign references, renamed works and changed pages with typed errors', async () => {
    const { source } = fixture();

    expect(
      (await failure(source.getMangaUpdate({ manga: { ...stored, sourceId: 'other' }, fetchDetails: true, fetchChapters: true }))).code,
    ).toBe('INVALID_ARGUMENT');
    expect(
      (await failure(source.getMangaUpdate({ manga: { ...stored, id: 'outra' }, fetchDetails: true, fetchChapters: true }))).code,
    ).toBe('INVALID_ARGUMENT');

    const renamed = fixture((url) => {
      if (url.pathname !== `/obra/${SLUG}/`) return undefined;
      const response = html(work);

      Object.defineProperty(response, 'url', { value: `${SITE}/obra/cavaleiro-renomeado/` });

      return response;
    });

    expect(await failure(renamed.source.getMangaUpdate({ manga: stored, fetchDetails: true, fetchChapters: true }))).toMatchObject({
      code: 'IDENTITY_CONFLICT',
      details: { current: 'cavaleiro-renomeado' },
    });

    const noTitle = fixture((url) => (url.pathname === `/obra/${SLUG}/` ? html(work.replace('id="mtv-work-title"', '')) : undefined));

    expect((await failure(noTitle.source.getMangaUpdate({ manga: stored, fetchDetails: true, fetchChapters: false }))).code).toBe(
      'INVALID_RESPONSE',
    );
    const noChapters = fixture((url) =>
      url.pathname === `/obra/${SLUG}/`
        ? html(work.replaceAll('class="mtv-chapter', 'class="other').replace(/<nav class="mtv-pagination"[\s\S]*?<\/nav>/, ''))
        : undefined,
    );

    expect((await failure(noChapters.source.getMangaUpdate({ manga: stored, fetchDetails: false, fetchChapters: true }))).code).toBe(
      'INVALID_RESPONSE',
    );
    const foreign = fixture((url) =>
      url.pathname === `/obra/${SLUG}/` && !url.search
        ? html(work.replace('/obra/cavaleiro-sintetico/capitulo-2/', '/obra/outra/capitulo-2/'))
        : undefined,
    );

    expect((await failure(foreign.source.getMangaUpdate({ manga: stored, fetchDetails: false, fetchChapters: true }))).code).toBe(
      'INVALID_RESPONSE',
    );
    const emptySecond = fixture((url) =>
      url.searchParams.get('mt_chapter_page') === '2' ? html('<section id="mtv-chapters"></section>') : undefined,
    );

    expect((await failure(emptySecond.source.getMangaUpdate({ manga: stored, fetchDetails: false, fetchChapters: true }))).code).toBe(
      'INVALID_RESPONSE',
    );
  });
});

describe('Monte Tai pages and images', () => {
  it('lists the reader images of /obra/<work>/<chapter>/ and streams them', async () => {
    const { source, requests } = fixture();
    const pages = await source.getPageList(chapter);

    expect(requests[0]).toMatchObject({ url: `${SITE}/obra/${SLUG}/capitulo-3/`, destination: 'document' });
    expect(pages.map((page) => [page.id, page.index, page.imageUrl])).toEqual([
      ['capitulo-3:0', 0, 'https://cdn.montetaiscanlator.xyz/fixture/capitulo-3/001.webp'],
      ['capitulo-3:1', 1, 'https://cdn.montetaiscanlator.xyz/fixture/capitulo-3/002.webp'],
    ]);
    expect(await source.getImageUrl(pages[1]!)).toBe(pages[1]!.imageUrl);
    const image = await source.getImage(pages[0]!);

    expect(image.contentType).toBe('image/webp');
    expect(requests.at(-1)!.headers).toMatchObject({ Referer: `${SITE}/` });
  });

  it('reads chapters stored with the legacy /manga/ path from /obra/', async () => {
    const { source, requests } = fixture();

    await source.getPageList({ ...chapter, url: `${SITE}/manga/${SLUG}/capitulo-3/`, metadata: { mangaPath: `/manga/${SLUG}/` } });
    expect(requests[0]!.url).toBe(`${SITE}/obra/${SLUG}/capitulo-3/`);
  });

  it('fails a reader without images or with broken ones, never with an empty list', async () => {
    const empty = fixture((url) => (url.pathname.endsWith('/capitulo-3/') ? html('<div class="mtv-reader-pages"></div>') : undefined));

    expect((await failure(empty.source.getPageList(chapter))).code).toBe('INVALID_RESPONSE');
    const broken = fixture((url) =>
      url.pathname.endsWith('/capitulo-3/') ? html('<div class="mtv-reader-pages"><img alt="x"></div>') : undefined,
    );

    expect((await failure(broken.source.getPageList(chapter))).code).toBe('INVALID_RESPONSE');
    const missing = fixture((url) => (url.pathname.endsWith('/capitulo-3/') ? html('<main></main>') : undefined));

    expect((await failure(missing.source.getPageList(chapter))).code).toBe('INVALID_RESPONSE');
    expect((await failure(fixture().source.getPageList({ ...chapter, mangaId: 'a/b' }))).code).toBe('INVALID_ARGUMENT');
  });

  it('reads the image type from the bytes when the CDN answers a generic content type', async () => {
    let body = () => webp('application/octet-stream');
    const { source, requests } = fixture((url) => (url.hostname === 'cdn.montetaiscanlator.xyz' ? body() : undefined));
    const pages = await source.getPageList(chapter);
    const image = await source.getImage(pages[0]!);

    expect(image.contentType).toBe('image/webp');
    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(new Uint8Array(await webp().arrayBuffer()));
    expect(requests.at(-1)).toMatchObject({ destination: 'image', initiator: pages[0]!.url });

    for (const content of ['<!doctype html><html><body>Blocked</body></html>', 'not an image at all']) {
      body = () => new Response(content, { headers: { 'content-type': 'application/octet-stream' } });
      expect((await failure(source.getImage(pages[0]!))).code).toBe('INVALID_IMAGE');
    }
  });

  it('never treats challenge HTML as an image', async () => {
    const { source } = fixture((url) =>
      url.hostname === 'cdn.montetaiscanlator.xyz'
        ? new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', { headers: { 'content-type': 'image/webp' } })
        : undefined,
    );
    const pages = await source.getPageList(chapter);

    expect((await failure(source.getImage(pages[0]!))).code).toBe('CHALLENGE');
  });
});
