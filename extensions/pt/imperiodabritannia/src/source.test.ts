import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import details from '../fixtures/details.json' with { type: 'json' };
import pages from '../fixtures/pages.json' with { type: 'json' };
import { createSource } from './index.js';
import { manifest } from './manifest.js';
import env from '../fixtures/env-script.txt?raw';
import home from '../fixtures/home.html?raw';

const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);

const manga: Manga = {
  sourceId: manifest.id,
  id: '1625',
  title: 'Stored',
  url: 'https://imperiodabritannia.net/manga/mr-zombie',
  metadata: { slug: 'mr-zombie' },
};

function fixture(options: { homeStatus?: number; homeHtml?: string } = {}) {
  let now = 0;
  let homeFailures = options.homeStatus ? 1 : 0;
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
          input.signal?.throwIfAborted();
          requests.push(input);
          const url = new URL(input.url);

          if (url.href === 'https://imperiodabritannia.net/') {
            if (homeFailures-- > 0) return new Response('unavailable', { status: options.homeStatus! });

            return new Response(options.homeHtml ?? home, { headers: { 'content-type': 'text/html' } });
          }

          if (url.href === 'https://imperiodabritannia.net/assets/env-synthetic.js') {
            return new Response(env, { headers: { 'content-type': 'text/javascript' } });
          }

          if (url.hostname === 'cdn.imperiodabritannia.net') return new Response(png, { headers: { 'content-type': 'image/webp' } });
          if (url.hostname !== 'api.imperiodabritannia.net') throw new Error('Unexpected controlled request ' + url.href);
          if (url.pathname === '/api/obras/1625') return Response.json(details);
          if (url.pathname === '/api/obras/1625/capitulos/139') return Response.json(pages);
          if (url.pathname === '/api/obras' || url.pathname === '/api/capitulos/recentes' || url.pathname === '/api/obras/top10/views') {
            return Response.json({ obras: [details.obra], pagination: { hasNextPage: false } });
          }

          throw new Error('Unexpected controlled request ' + url.href);
        },
      },
    }),
  );

  return { source, requests };
}

describe('Sagrado Império da Britannia', () => {
  it('reads the API token once and sends the subclass headers to the API', async () => {
    const { source, requests } = fixture();

    await source.getPopularManga(1);
    await source.getLatestUpdates(1);
    expect(requests.map((request) => request.url)).toEqual([
      'https://imperiodabritannia.net/',
      'https://imperiodabritannia.net/assets/env-synthetic.js',
      'https://api.imperiodabritannia.net/api/obras/top10/views?periodo=total',
      'https://api.imperiodabritannia.net/api/capitulos/recentes?pagina=1&limite=24',
    ]);
    expect(requests[2]!.headers).toMatchObject({
      'X-API-Token': 'synthetic-token-123',
      'X-Brit-Cache': 'true',
      'X-Noencryptionbritta': '1',
      'Accept-Language': 'pt-BR, en-US;q=0.8, en;q=0.7',
    });
    expect(requests[0]!.headers?.['X-API-Token']).toBeUndefined();
  });

  it('maps works to the /manga/ web path with CDN covers and the filter options', async () => {
    const { source, requests } = fixture();
    const result = await source.getSearchManga({ page: 1, query: 'zombie', filters: { format: '25', tags: ['2'] } });

    expect(result.items[0]).toMatchObject({
      id: '1625',
      title: 'Synthetic Zombie',
      url: 'https://imperiodabritannia.net/manga/mr-zombie',
      coverUrl: 'https://cdn.imperiodabritannia.net/obras/1625/capa.webp',
      status: 'ongoing',
      metadata: { slug: 'mr-zombie' },
    });
    expect(requests.at(-1)?.url).toBe(
      'https://api.imperiodabritannia.net/api/obras?pagina=1&limite=20&busca=zombie&formato_id=25&tag_ids=2',
    );
    const filters = await source.getFilters();

    expect(filters.find((filter) => filter.id === 'status')?.choices).toHaveLength(7);
    expect(filters.find((filter) => filter.id === 'format')?.choices).toHaveLength(11);
    expect(filters.find((filter) => filter.id === 'tags')?.choices).toHaveLength(117);
  });

  it('lists chapters newest first and reads ordered CDN pages', async () => {
    const { source, requests } = fixture();
    const update = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true });

    expect(update.chapters?.map((chapter) => [chapter.id, chapter.url, chapter.uploadedAt])).toEqual([
      ['139', 'https://imperiodabritannia.net/manga/mr-zombie/capitulo/139', '2026-11-08T12:00:00.000Z'],
      ['138', 'https://imperiodabritannia.net/manga/mr-zombie/capitulo/138', '2026-11-01T12:00:00.000Z'],
    ]);
    const list = await source.getPageList(update.chapters![0]!);

    expect(list.map((page) => page.imageUrl)).toEqual([
      'https://cdn.imperiodabritannia.net/obras/1625/139/01.webp',
      'https://cdn.imperiodabritannia.net/obras/1625/139/02.webp',
    ]);
    const image = await source.getImage(list[0]!);

    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)?.headers).toMatchObject({ Referer: 'https://imperiodabritannia.net/', 'X-API-Token': 'synthetic-token-123' });
  });

  it('fails with a typed error when the token page fails and retries on the next operation', async () => {
    const { source, requests } = fixture({ homeStatus: 503 });

    await expect(source.getPopularManga(1)).rejects.toMatchObject({ code: 'HTTP_ERROR' });
    await source.getPopularManga(1);
    expect(requests.filter((request) => request.url === 'https://imperiodabritannia.net/')).toHaveLength(2);
    expect(requests.at(-1)?.headers?.['X-API-Token']).toBe('synthetic-token-123');
  });

  it('sends an empty token when the home page links no env script, as upstream', async () => {
    const { source, requests } = fixture({ homeHtml: '<html><head></head><body></body></html>' });

    await source.getPopularManga(1);
    expect(requests.map((request) => new URL(request.url).hostname)).toEqual(['imperiodabritannia.net', 'api.imperiodabritannia.net']);
    expect(requests.at(-1)?.headers?.['X-API-Token']).toBe('');
  });

  it('passes cancellation to the transport', async () => {
    const { source, requests } = fixture();
    const controller = new AbortController();

    controller.abort();
    await expect(source.getPopularManga(1, { signal: controller.signal })).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });
});
