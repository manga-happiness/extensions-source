import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, Manga, SourceManifest } from '@manga-happiness/extractor-sdk';
import details from '../fixtures/details.json' with { type: 'json' };
import latest from '../fixtures/latest.json' with { type: 'json' };
import pages from '../fixtures/pages.json' with { type: 'json' };
import search from '../fixtures/search.json' with { type: 'json' };
import top10 from '../fixtures/top10.json' with { type: 'json' };
import { createMangoThemeSource, decryptMangoPayload, mangoThemeTimedHash } from './index.js';
import type { MangoThemeOptions } from './index.js';

const manifest: SourceManifest = {
  id: 'pt.mangotest',
  name: 'Mango Test',
  language: 'pt-BR',
  version: '1.0.0',
  manifestVersion: 1,
  entrypoint: 'index.mjs',
  capabilities: {
    popular: true,
    latestUpdates: true,
    filters: true,
    dynamicFilters: false,
    preferences: false,
    browserVerification: false,
    imageUrlResolution: true,
    upstreamIdentity: 'offline',
  },
};
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);
const KEY = 'synthetic_key';

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

async function encrypt(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(KEY + 'salt'));
  const key = await crypto.subtle.importKey('raw', digest, { name: 'AES-CBC' }, false, ['encrypt']);
  const iv = Uint8Array.from({ length: 16 }, (_, index) => index);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, new TextEncoder().encode(text)));

  return `${hex(iv)}:${hex(data)}`;
}

type Handler = (url: URL, request: HttpRequest) => Response | Promise<Response>;

const defaultHandler: Handler = (url) => {
  if (url.hostname === 'images.example.test' || url.hostname === 'cdn.example.test') {
    return new Response(png, { headers: { 'content-type': 'image/png' } });
  }

  if (url.pathname === '/api/obras/top10/views') return Response.json(top10);
  if (url.pathname === '/api/capitulos/recentes') return Response.json(latest);
  if (url.pathname === '/api/obras') return Response.json(search);
  if (url.pathname === '/api/obras/101') return Response.json(details);
  if (url.pathname === '/api/obras/101/capitulos/10.5') return Response.json(pages);

  throw new Error('Unexpected controlled request ' + url.href);
};

function fixture(handler: Handler = defaultHandler, overrides: Partial<MangoThemeOptions> = {}) {
  let now = 0;
  const requests: HttpRequest[] = [];
  const source = createMangoThemeSource({
    manifest,
    baseUrl: 'https://mango.example.test',
    cdnUrl: 'https://cdn.example.test',
    encryptionKey: KEY,
    statusOptions: [
      ['Todos', ''],
      ['Ativo', '6'],
    ],
    formatOptions: [
      ['Todos', ''],
      ['Manhwa', '25'],
    ],
    tagOptions: [
      { name: 'Ação', id: '2' },
      { name: 'Drama', id: '92' },
    ],
    headers: () => async () => ({ 'X-Test': 'yes' }),
    ...overrides,
  })(
    createDefaultContext({
      clock: {
        now: () => now,
        async sleep(ms) {
          now += ms;
        },
      },
      http: {
        async request(input) {
          input.signal?.throwIfAborted();
          requests.push(input);

          return handler(new URL(input.url), input);
        },
      },
    }),
  );

  return { source, requests, now: () => now };
}

const manga: Manga = {
  sourceId: manifest.id,
  id: '101',
  title: 'Stored',
  url: 'https://mango.example.test/obra/stored-slug',
  metadata: { slug: 'stored-slug' },
};

describe('MangoTheme catalog', () => {
  it('maps top 10 works with absolute covers, slugs, statuses and trimmed tags', async () => {
    const { source, requests } = fixture();
    const result = await source.getPopularManga(1);

    expect(result.hasNextPage).toBe(false);
    expect(result.items).toEqual([
      {
        sourceId: manifest.id,
        id: '101',
        title: 'Synthetic Work',
        url: 'https://mango.example.test/obra/synthetic-work',
        metadata: { slug: 'synthetic-work' },
        coverUrl: 'https://cdn.example.test/capas/101.webp',
        genres: ['Ação', 'Fantasia'],
        status: 'ongoing',
      },
      {
        sourceId: manifest.id,
        id: '102',
        title: 'Second Work',
        url: 'https://mango.example.test/obra/second-work',
        metadata: { slug: 'second-work' },
        coverUrl: 'https://images.example.test/second.jpg',
        status: 'completed',
      },
    ]);
    expect(requests[0]!.url).toBe('https://mango.example.test/api/obras/top10/views?periodo=total');
    expect(requests[0]!.headers).toMatchObject({
      'Accept-Language': 'pt-BR, en-US;q=0.8, en;q=0.7',
      'X-Test': 'yes',
      Referer: 'https://mango.example.test/',
    });
  });

  it('pages latest updates and ignores blank descriptions', async () => {
    const { source, requests } = fixture();
    const result = await source.getLatestUpdates(2);

    expect(result).toMatchObject({ page: 2, hasNextPage: true });
    expect(result.items[0]).toEqual({
      sourceId: manifest.id,
      id: '103',
      title: 'Latest Work',
      url: 'https://mango.example.test/obra/103',
      metadata: {},
      coverUrl: 'https://cdn.example.test/banners/103.webp',
      status: 'hiatus',
    });
    expect(requests[0]!.url).toBe('https://mango.example.test/api/capitulos/recentes?pagina=2&limite=24');
  });

  it('searches with the upstream query parameters and validates filters', async () => {
    const { source, requests } = fixture();
    const filters = await source.getFilters();

    expect(filters.map((filter) => filter.id)).toEqual(['status', 'format', 'minChapters', 'tags']);
    const result = await source.getSearchManga({
      page: 3,
      query: 'zombie',
      filters: { status: '6', format: '25', minChapters: ' 10 ', tags: ['2', '92'] },
    });

    expect(result).toMatchObject({ page: 3, hasNextPage: false, items: [{ id: '104', status: 'cancelled' }] });
    expect(requests[0]!.url).toBe(
      'https://mango.example.test/api/obras?pagina=3&limite=20&busca=zombie&status_id=6&formato_id=25&min_capitulos=10&tag_ids=2%2C92',
    );

    await source.getSearchManga({ page: 1, query: '   ', filters: { minChapters: 'many' } });
    expect(requests[1]!.url).toBe('https://mango.example.test/api/obras?pagina=1&limite=20');
    await expect(source.getSearchManga({ page: 1, filters: { status: '99' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 0 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it('omits the tag filter when the source has no tags', async () => {
    const { source } = fixture(defaultHandler, { tagOptions: [] });

    expect((await source.getFilters()).map((filter) => filter.id)).toEqual(['status', 'format', 'minChapters']);
  });
});

describe('MangoTheme details, chapters and pages', () => {
  it('reads details and chapters from one endpoint, sorted by number with UTC dates', async () => {
    const { source, requests } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true });

    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe('https://mango.example.test/api/obras/101');
    expect(result.manga).toEqual({
      sourceId: manifest.id,
      id: '101',
      title: 'Synthetic Work',
      url: 'https://mango.example.test/obra/stored-slug',
      metadata: { slug: 'stored-slug' },
      coverUrl: 'https://cdn.example.test/capas/101.webp',
      description: 'A synthetic description.',
      genres: ['Drama'],
      status: 'hiatus',
    });
    expect(result.chapters).toEqual([
      {
        sourceId: manifest.id,
        id: '10.5',
        mangaId: '101',
        name: 'Capitulo 10.5',
        number: '10.5',
        url: 'https://mango.example.test/obra/stored-slug/capitulo/10.5',
        metadata: { mangaId: '101' },
        uploadedAt: '2026-02-01T13:00:00.000Z',
      },
      {
        sourceId: manifest.id,
        id: '2',
        mangaId: '101',
        name: 'Capitulo 2',
        number: '2',
        url: 'https://mango.example.test/obra/stored-slug/capitulo/2',
        metadata: { mangaId: '101' },
      },
      {
        sourceId: manifest.id,
        id: '1',
        mangaId: '101',
        name: 'Capitulo 1',
        number: '1',
        url: 'https://mango.example.test/obra/stored-slug/capitulo/1',
        metadata: { mangaId: '101' },
        uploadedAt: '2026-01-02T00:30:00.000Z',
      },
      {
        sourceId: manifest.id,
        id: 'Extra',
        mangaId: '101',
        name: 'Capitulo Extra',
        number: 'Extra',
        url: 'https://mango.example.test/obra/stored-slug/capitulo/Extra',
        metadata: { mangaId: '101' },
      },
    ]);
  });

  it('honors update flags without requests', async () => {
    const { source, requests } = fixture();

    expect(await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: false })).toEqual({ manga });
    expect(requests).toHaveLength(0);
    const chaptersOnly = await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true });

    expect(chaptersOnly.manga).toBe(manga);
    expect(chaptersOnly.chapters).toHaveLength(4);
  });

  it('orders pages by number, resolves CDN paths, skips blank URLs and streams images', async () => {
    const { source, requests } = fixture();
    const chapter = (await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true })).chapters![0]!;
    const result = await source.getPageList(chapter);

    expect(requests[1]!.url).toBe('https://mango.example.test/api/obras/101/capitulos/10.5');
    expect(result.map((page) => [page.index, page.imageUrl, page.chapterId])).toEqual([
      [0, 'https://images.example.test/101/1.webp', '10.5'],
      [1, 'https://cdn.example.test/obras/101/10.5/2.webp', '10.5'],
    ]);
    expect(await source.getImageUrl(result[1]!)).toBe('https://cdn.example.test/obras/101/10.5/2.webp');
    const image = await source.getImage(result[1]!);

    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)?.headers).toMatchObject({ Referer: 'https://mango.example.test/', 'X-Test': 'yes' });
  });

  it('rejects empty page lists, foreign references and challenge HTML as images', async () => {
    const chapter: Chapter = {
      sourceId: manifest.id,
      id: '10.5',
      mangaId: '101',
      name: 'Capitulo 10.5',
      url: 'https://mango.example.test/obra/101/capitulo/10.5',
      metadata: {},
    };
    const empty = fixture((url) =>
      url.pathname.startsWith('/api/')
        ? Response.json({ capitulo: { obra_id: 101, numero: 1, paginas: [] } })
        : defaultHandler(url, {} as HttpRequest),
    );

    await expect(empty.source.getPageList(chapter)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(empty.source.getPageList({ ...chapter, sourceId: 'pt.other' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    const challenge = fixture((url) =>
      url.hostname === 'cdn.example.test'
        ? new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', { headers: { 'content-type': 'image/webp' } })
        : defaultHandler(url, {} as HttpRequest),
    );
    const page = (await challenge.source.getPageList(chapter))[1]!;

    await expect(challenge.source.getImage(page)).rejects.toMatchObject({ code: 'CHALLENGE' });
  });
});

describe('MangoTheme transport', () => {
  it('decrypts x-encrypted responses with the source key', async () => {
    const body = await encrypt(JSON.stringify(search));
    const { source } = fixture(() => new Response(body, { headers: { 'x-encrypted': 'true', 'content-type': 'text/plain' } }));
    const result = await source.getSearchManga({ page: 1 });

    expect(result.items[0]?.id).toBe('104');
    expect(await decryptMangoPayload(' {"a":1} ', 'any')).toBe('{"a":1}');
    await expect(decryptMangoPayload('zz:00', KEY)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(decryptMangoPayload(`${'00'.repeat(16)}:${'00'.repeat(16)}`, KEY)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('turns HTTP failures, challenge pages and missing payloads into typed errors', async () => {
    await expect(fixture(() => new Response('nope', { status: 500 })).source.getPopularManga(1)).rejects.toMatchObject({
      code: 'HTTP_ERROR',
    });
    await expect(
      fixture(
        () =>
          new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', { headers: { 'content-type': 'text/html' } }),
      ).source.getPopularManga(1),
    ).rejects.toMatchObject({ code: 'CHALLENGE' });
    await expect(fixture(() => Response.json({ sucesso: false })).source.getPopularManga(1)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    await expect(fixture(() => Response.json({ obras: [{ nome: 'No id' }] })).source.getPopularManga(1)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('passes cancellation to the transport', async () => {
    const { source, requests } = fixture();
    const controller = new AbortController();

    controller.abort();
    await expect(source.getPopularManga(1, { signal: controller.signal })).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });

  it('limits requests to two per second', async () => {
    const { source, now } = fixture();

    for (let index = 0; index < 3; index++) await source.getPopularManga(1);

    expect(now()).toBeGreaterThan(0);
  });

  it('builds the timed public web reference when the source has a salt', async () => {
    expect(mangoThemeTimedHash('101', 'pepper', 0, 7_200_000)).toBe(mangoThemeTimedHash('101', 'pepper', 7_199_999, 7_200_000));
    expect(mangoThemeTimedHash('101', 'pepper', 0, 7_200_000)).not.toBe(mangoThemeTimedHash('101', 'pepper', 7_200_000, 7_200_000));
    const { source } = fixture(defaultHandler, { webUrlSalt: 'pepper' });
    const result = await source.getPopularManga(1);

    expect(result.items[0]!.url).toBe(`https://mango.example.test/obra/101-${mangoThemeTimedHash('101', 'pepper', 0, 7_200_000)}`);
  });
});
