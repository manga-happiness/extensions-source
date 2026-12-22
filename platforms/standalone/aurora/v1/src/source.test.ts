import { describe, expect, it } from 'vitest';
import { createDefaultContext, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { HttpRequest, Manga, SourceManifest } from '@manga-happiness/extractor-sdk';
import key from '../fixtures/key.json' with { type: 'json' };
import urls from '../fixtures/urls.json' with { type: 'json' };
import catalog from '../fixtures/catalog.html?raw';
import latest from '../fixtures/latest.html?raw';
import work from '../fixtures/work.html?raw';
import workWithoutLd from '../fixtures/work-without-json-ld.html?raw';
import chapterRsc from '../fixtures/chapter.rsc?raw';
import lockedRsc from '../fixtures/chapter-locked.rsc?raw';
import { createAuroraSource } from './source.js';

const BASE = 'https://aurora.example.test';
const manifest: SourceManifest = {
  id: 'pt.auroratest',
  name: 'Aurora Test',
  language: 'pt-BR',
  version: '1.0.0',
  manifestVersion: 1,
  entrypoint: 'index.mjs',
  capabilities: {
    popular: true,
    latestUpdates: true,
    filters: false,
    dynamicFilters: false,
    preferences: false,
    browserVerification: false,
    imageUrlResolution: true,
    upstreamIdentity: 'offline',
  },
};
const manga: Manga = {
  sourceId: 'pt.auroratest',
  id: 'obra-sintetica',
  title: 'Obra Sintética',
  url: `${BASE}/manga/obra-sintetica`,
  metadata: { slug: 'obra-sintetica', type: 'manga' },
};
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);
const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
const rsc = (body: string, url?: string) => {
  const response = new Response(body, { headers: { 'content-type': 'text/x-component' } });

  if (url) Object.defineProperty(response, 'url', { value: url });

  return response;
};

type Responder = (request: HttpRequest, url: URL) => Response | undefined;

function fixture(respond: Responder = () => undefined) {
  let now = 0;
  const requests: HttpRequest[] = [];
  const times: number[] = [];
  const source = createAuroraSource({ manifest, baseUrl: BASE })(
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
          input.signal?.throwIfAborted();
          requests.push(input);
          times.push(now);
          const url = new URL(input.url);
          const custom = respond(input, url);

          if (custom) return custom;
          if (url.hostname === 'cdn.example.test') return new Response(png, { headers: { 'content-type': 'image/png' } });
          if (url.pathname === '/catalogo') return html(catalog);
          if (url.pathname === '/novidades') return html(latest);
          if (url.pathname === '/manga/obra-sintetica') return html(work);
          if (url.pathname === '/manga/obra-sintetica/12.5') return rsc(chapterRsc);
          if (url.pathname === '/api/atfield/key') return Response.json(key);

          return new Response('Not found', { status: 404 });
        },
      },
    }),
  );

  return { source, requests, times };
}

describe('Aurora catalogue', () => {
  it('lists the catalogue and latest updates from the flight data, without further pages', async () => {
    const { source, requests } = fixture();
    const popular = await source.getPopularManga(1);
    const updates = await source.getLatestUpdates(1);

    expect(popular.hasNextPage).toBe(false);
    expect(popular.items).toEqual([
      {
        sourceId: 'pt.auroratest',
        id: 'obra-sintetica',
        title: 'Obra Sintética',
        url: `${BASE}/manga/obra-sintetica`,
        metadata: { slug: 'obra-sintetica', type: 'manga' },
        genres: [],
        coverUrl: 'https://cdn.example.test/capa-1.webp',
      },
      {
        sourceId: 'pt.auroratest',
        id: 'outra-historia',
        title: 'Outra História',
        url: `${BASE}/manhwa/outra-historia`,
        metadata: { slug: 'outra-historia', type: 'manhwa' },
        genres: [],
      },
    ]);
    expect(updates.items.map(({ id, url, metadata }) => ({ id, url, metadata }))).toEqual([
      { id: 'terceira-obra', url: `${BASE}/manhua/terceira-obra`, metadata: { slug: 'terceira-obra', type: 'manhua' } },
      { id: 'obra-sintetica', url: `${BASE}/manga/obra-sintetica`, metadata: { slug: 'obra-sintetica', type: 'manga' } },
    ]);
    expect(await source.getPopularManga(2)).toEqual({ items: [], page: 2, hasNextPage: false });
    expect(requests.map((request) => request.headers?.['Alt-Used'])).toEqual(['aurora.example.test', 'aurora.example.test']);
    // Upstream `Fetch.DOCUMENT`: Chrome's navigation headers, coming from the site itself.
    expect(requests[0]!.headers).toEqual({
      'Alt-Used': 'aurora.example.test',
      'Upgrade-Insecure-Requests': '1',
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,' +
        'application/signed-exchange;v=b3;q=0.7',
      'Sec-Fetch-Site': 'same-origin',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-User': '?1',
      'Sec-Fetch-Dest': 'document',
      'Accept-Language': 'pt-BR,pt;q=0.9',
    });
  });

  it('searches the catalogue by title, ignoring case', async () => {
    const { source } = fixture();

    expect((await source.getSearchManga({ page: 1, query: 'HISTÓRIA' })).items.map((item) => item.id)).toEqual(['outra-historia']);
    expect((await source.getSearchManga({ page: 1, query: 'nada' })).items).toEqual([]);
    await expect(source.getFilters()).rejects.toMatchObject({ code: 'UNSUPPORTED_CAPABILITY' });
  });

  it('reports a page without catalogue data and HTTP failures as errors', async () => {
    const empty = fixture((_, url) => (url.pathname === '/catalogo' ? html('<html><body>Manutenção</body></html>') : undefined));

    await expect(empty.source.getPopularManga(1)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    const down = fixture((_, url) => (url.pathname === '/novidades' ? new Response('', { status: 503 }) : undefined));

    await expect(down.source.getLatestUpdates(1)).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 503 } });
  });
});

describe('Aurora details and chapters', () => {
  it('reads the ComicSeries JSON-LD and the chapter list of the work page', async () => {
    const { source, requests } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true });

    expect(result.manga).toEqual({
      sourceId: 'pt.auroratest',
      id: 'obra-sintetica',
      title: 'Obra Sintética',
      url: `${BASE}/manga/obra-sintetica`,
      metadata: { slug: 'obra-sintetica', type: 'manga' },
      genres: ['Ação', 'Aventura'],
      coverUrl: 'https://cdn.example.test/capa-1.webp',
      description: 'Sinopse sintética para testes.',
      alternateTitles: ['Synthetic Work'],
      authors: ['Autora Fictícia'],
    });
    expect(result.chapters).toEqual([
      {
        sourceId: 'pt.auroratest',
        id: 'cap-0b5f',
        mangaId: 'obra-sintetica',
        name: 'Capítulo 12.5',
        number: '12.5',
        url: `${BASE}/manga/obra-sintetica/12.5`,
        metadata: { id: 'cap-0b5f', number: '12.5', slug: 'obra-sintetica', type: 'manga' },
        uploadedAt: '2026-01-05T00:00:00.000Z',
      },
      {
        sourceId: 'pt.auroratest',
        id: 'cap-0b4e',
        mangaId: 'obra-sintetica',
        name: 'Capítulo 12',
        number: '12',
        url: `${BASE}/manga/obra-sintetica/12`,
        metadata: { id: 'cap-0b4e', number: '12', slug: 'obra-sintetica', type: 'manga' },
      },
      {
        sourceId: 'pt.auroratest',
        id: 'cap-0a01',
        mangaId: 'obra-sintetica',
        name: 'Capítulo 1',
        number: '1',
        url: `${BASE}/manga/obra-sintetica/1`,
        metadata: { id: 'cap-0a01', number: '1', slug: 'obra-sintetica', type: 'manga' },
        uploadedAt: '2024-12-31T00:00:00.000Z',
      },
    ]);
    expect(parseChapter(serializeChapter(result.chapters![0]!))).toEqual(result.chapters![0]);
    expect(requests).toHaveLength(1);
  });

  it('falls back to the ComicSeries script text and keeps the known work fields', async () => {
    const { source } = fixture((_, url) => (url.pathname === '/manga/obra-sintetica' ? html(workWithoutLd) : undefined));
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false });

    expect(result).toEqual({
      manga: {
        ...manga,
        description: 'Sinopse alternativa',
        genres: ['Drama', 'Mistério'],
        authors: ['Autor Fictício'],
      },
    });
  });

  it('honours the update flags and finds the type of a work restored with its slug only', async () => {
    const { source, requests } = fixture();

    expect(await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: false })).toEqual({ manga });
    expect(requests).toHaveLength(0);
    const restored: Manga = {
      sourceId: 'pt.auroratest',
      id: 'obra-sintetica',
      title: 'Obra',
      url: '',
      metadata: { slug: 'obra-sintetica' },
    };
    const result = await source.getMangaUpdate({ manga: restored, fetchDetails: false, fetchChapters: true });

    expect(result.manga).toEqual({ ...restored, url: `${BASE}/manga/obra-sintetica`, metadata: { slug: 'obra-sintetica', type: 'manga' } });
    expect(result.chapters).toHaveLength(3);
    expect(requests.map((request) => new URL(request.url).pathname)).toEqual(['/catalogo', '/manga/obra-sintetica']);
    const unknown = { ...restored, id: 'fora-do-catalogo', metadata: {} };

    await expect(source.getMangaUpdate({ manga: unknown, fetchDetails: true, fetchChapters: true })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('refuses a work page without chapter data and references of other sources', async () => {
    const { source } = fixture((_, url) => (url.pathname === '/manga/obra-sintetica' ? html('<html><body></body></html>') : undefined));

    await expect(source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    await expect(
      source.getMangaUpdate({ manga: { ...manga, sourceId: 'pt.other' }, fetchDetails: true, fetchChapters: true }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});

describe('Aurora pages and images', () => {
  const chapter = async (source: ReturnType<typeof fixture>['source']) =>
    (await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true })).chapters![0]!;

  it('decrypts the RSC page list with one cached key request and streams images', async () => {
    const { source, requests } = fixture();
    const pages = await source.getPageList(await chapter(source));

    expect(pages.map((page) => page.imageUrl)).toEqual(urls);
    expect(pages.map((page) => [page.id, page.index, page.chapterId])).toEqual([
      ['cap-0b5f:0', 0, 'cap-0b5f'],
      ['cap-0b5f:1', 1, 'cap-0b5f'],
    ]);
    const reader = requests.find((request) => request.url === `${BASE}/manga/obra-sintetica/12.5`)!;

    // Upstream `Fetch.XHR.from(entryUrl)`: a same-origin fetch() of the work page, without Origin on a GET.
    expect(reader.headers).toEqual({
      'Alt-Used': 'aurora.example.test',
      Accept: '*/*',
      'Sec-Fetch-Site': 'same-origin',
      'Sec-Fetch-Mode': 'cors',
      'Sec-Fetch-Dest': 'empty',
      Referer: `${BASE}/manga/obra-sintetica`,
      'Accept-Language': 'pt-BR,pt;q=0.9',
      rsc: '1',
      'next-url': '/manga/obra-sintetica',
    });
    expect(requests.find((request) => request.url.includes('/api/atfield/key'))!.headers).toMatchObject({
      'Sec-Fetch-Mode': 'cors',
      Referer: `${BASE}/manga/obra-sintetica/12.5`,
    });
    expect(requests.filter((request) => request.url.includes('/api/atfield/key'))).toHaveLength(1);
    expect(requests.find((request) => request.url.includes('/api/atfield/key'))!.url).toBe(`${BASE}/api/atfield/key?v=1&e=20260101`);
    const image = await source.getImage(pages[0]!);

    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)!.headers).toMatchObject({ Referer: `${BASE}/` });
    expect(requests.at(-1)!.headers).not.toHaveProperty('Alt-Used');
    expect(await source.getImageUrl(pages[1]!)).toBe(urls[1]);
  });

  it('opens a locked chapter through the gate after its wait, retrying too_fast callbacks', async () => {
    let callbacks = 0;
    const { source, requests, times } = fixture((request, url) => {
      if (url.pathname === '/manga/obra-sintetica/12.5') return rsc(lockedRsc);
      if (url.pathname === '/api/gate/start') {
        return Response.json({ data: { token: 'tok 1', gateUrl: 'https://gate.example.test/go?id=1' } });
      }

      if (url.hostname === 'gate.example.test') {
        return new Response(null, { status: 302, headers: { location: 'https://elsewhere.example.test/' } });
      }

      if (url.pathname === '/gate/callback') {
        callbacks++;

        return callbacks === 1 ? rsc('', `${BASE}/manga/obra-sintetica?gate_error=too_fast`) : rsc(chapterRsc, request.url);
      }

      return undefined;
    });
    const pages = await source.getPageList(await chapter(source));

    expect(pages.map((page) => page.imageUrl)).toEqual(urls);
    const start = requests.find((request) => request.url === `${BASE}/api/gate/start`)!;

    expect(start.method).toBe('POST');
    expect(JSON.parse(String(start.body))).toEqual({ returnTo: '/manga/obra-sintetica/12.5' });
    // A POST sends Origin; the gate link opens as a navigation from another origin (the same site here, both under
    // example.test), with the origin as Referer.
    expect(start.headers).toMatchObject({
      'Content-Type': 'application/json',
      Origin: BASE,
      Referer: `${BASE}/manga/obra-sintetica/12.5`,
      'Sec-Fetch-Site': 'same-origin',
      'Sec-Fetch-Mode': 'cors',
    });
    const gate = requests.find((request) => request.url.startsWith('https://gate.example.test/'))!;

    expect(gate.redirect).toBe('error');
    expect(gate.headers).toMatchObject({ 'Sec-Fetch-Site': 'same-site', 'Sec-Fetch-Mode': 'navigate', Referer: `${BASE}/` });
    expect(gate.headers).not.toHaveProperty('Alt-Used');
    expect(gate.headers).not.toHaveProperty('Origin');
    expect(requests.filter((request) => request.url === `${BASE}/gate/callback?token=tok+1`)).toHaveLength(2);
    const at = (url: string) => requests.flatMap((request, index) => (request.url === url ? [times[index]!] : []));
    // The wait counts from just before the gate start, after the locked reader response.
    const [started] = at(`${BASE}/manga/obra-sintetica/12.5`);
    const [first, second] = at(`${BASE}/gate/callback?token=tok+1`);

    expect(first! - started!).toBeGreaterThanOrEqual(10_000);
    expect(second! - first!).toBeGreaterThanOrEqual(2_000);
    // Upstream `rateLimit(3, 1.seconds)` applies to every request of the source.
    expect(times.slice(1).every((time, index) => time - times[index]! >= 1000 / 3 - 1e-6)).toBe(true);
  });

  it('fails a gate error, a page list without images and challenge HTML as typed errors', async () => {
    const refused = fixture((_, url) => {
      if (url.pathname === '/manga/obra-sintetica/12.5') return rsc(lockedRsc);
      if (url.pathname === '/api/gate/start') return Response.json({ data: { token: 't', gateUrl: 'https://gate.example.test/' } });
      if (url.pathname === '/gate/callback') return rsc('', `${BASE}/?gate_error=expired`);

      return undefined;
    });

    await expect(refused.source.getPageList(await chapter(refused.source))).rejects.toMatchObject({
      code: 'HTTP_ERROR',
      details: { gateError: 'expired' },
    });
    const empty = fixture((_, url) => (url.pathname === '/manga/obra-sintetica/12.5' ? rsc('0:{"pages":[]}\n') : undefined));

    await expect(empty.source.getPageList(await chapter(empty.source))).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    const challenge = fixture((_, url) =>
      url.hostname === 'cdn.example.test'
        ? new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', { headers: { 'content-type': 'image/webp' } })
        : undefined,
    );
    const pages = await challenge.source.getPageList(await chapter(challenge.source));

    await expect(challenge.source.getImage(pages[0]!)).rejects.toMatchObject({ code: 'CHALLENGE' });
  });

  it('tells the human check of the gate from other refusals, without waiting or asking again', async () => {
    const refusing = (response: () => Response) =>
      fixture((_, url) => {
        if (url.pathname === '/manga/obra-sintetica/12.5') return rsc(lockedRsc);

        return url.pathname === '/api/gate/start' ? response() : undefined;
      });
    const captcha = refusing(() =>
      Response.json({ error: { code: 'captcha_required', message: 'Verificacao humana necessaria' } }, { status: 403 }),
    );

    await expect(captcha.source.getPageList(await chapter(captcha.source))).rejects.toMatchObject({ code: 'SERVER_BLOCKED' });
    expect(captcha.requests.at(-1)!.url).toBe(`${BASE}/api/gate/start`);
    expect(captcha.requests.filter((request) => request.url === `${BASE}/api/gate/start`)).toHaveLength(1);

    for (const response of [() => new Response('Forbidden', { status: 403 }), () => Response.json({ error: null }, { status: 403 })]) {
      const other = refusing(response);

      await expect(other.source.getPageList(await chapter(other.source))).rejects.toMatchObject({
        code: 'HTTP_ERROR',
        details: { status: 403 },
      });
    }
  });

  it('cancels the gate wait with the operation signal', async () => {
    const controller = new AbortController();
    const { source, requests } = fixture((_, url) => {
      if (url.pathname === '/manga/obra-sintetica/12.5') return rsc(lockedRsc);

      if (url.pathname === '/api/gate/start') {
        controller.abort(new DOMException('Cancelled', 'AbortError'));

        return Response.json({ data: { token: 't', gateUrl: 'https://gate.example.test/' } });
      }

      return undefined;
    });
    const reference = await chapter(source);

    await expect(source.getPageList(reference, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(requests.some((request) => request.url.includes('/gate/callback'))).toBe(false);
  });

  it('asks for a refreshed chapter when its reference lacks the work address', async () => {
    const { source } = fixture();

    await expect(
      source.getPageList({
        sourceId: 'pt.auroratest',
        id: 'cap-0b5f',
        mangaId: 'obra-sintetica',
        name: 'Capítulo',
        url: '',
        metadata: { id: 'cap-0b5f' },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});
