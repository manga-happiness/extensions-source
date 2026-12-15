import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import popular from '../fixtures/popular.json' with { type: 'json' };
import search from '../fixtures/search.json' with { type: 'json' };
import { createSource } from './index.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fixture(respond?: (request: HttpRequest) => Response) {
  const requests: HttpRequest[] = [];
  let now = 0;
  const context = createDefaultContext({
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

        if (respond) return respond(input);
        const url = new URL(input.url);

        if (url.pathname.startsWith('/api/metrics/')) return json(popular);
        if (url.pathname === '/api/series') return json(search);

        throw new Error(`Unexpected controlled request: ${input.url}`);
      },
    },
  });

  return { source: createSource(context), requests, now: () => now };
}

describe('Lycan Toons catalogue port', () => {
  it('lists popular series with mapped tags, people and status', async () => {
    const { source, requests } = fixture();
    const result = await source.getPopularManga(2);

    expect(result.page).toBe(2);
    expect(result.hasNextPage).toBe(true);
    expect(result.items).toEqual([
      {
        sourceId: 'pt.lycantoons',
        id: 'serie-fixture',
        title: 'Série Fixture',
        url: 'https://lycantoons.com/series/serie-fixture',
        metadata: { slug: 'serie-fixture' },
        status: 'completed',
        coverUrl: 'https://cdn.example.test/covers/serie-fixture.webp',
        description: 'Resumo controlado.',
        authors: ['Autora A'],
        genres: ['Fantasia', 'Romance'],
      },
      {
        sourceId: 'pt.lycantoons',
        id: 'outra-fixture',
        title: 'Outra Fixture',
        url: 'https://lycantoons.com/series/outra-fixture',
        metadata: { slug: 'outra-fixture' },
        status: 'unknown',
      },
    ]);
    expect(requests[0]).toMatchObject({ url: 'https://lycantoons.com/api/metrics/popular?limit=20&page=2' });
    // An API call is a fetch from the site's pages; the host sends its fetch metadata.
    expect(requests[0]).toMatchObject({
      destination: 'empty',
      headers: { Referer: 'https://lycantoons.com/', Accept: 'application/json, text/plain, */*' },
    });
  });

  it('reads the recently updated metric for latest updates', async () => {
    const { source, requests } = fixture();

    await source.getLatestUpdates(1);
    expect(requests[0]!.url).toBe('https://lycantoons.com/api/metrics/recently-updated?limit=20&page=1');
  });

  it('posts the search body with filters and turns a genre name into its tag', async () => {
    const { source, requests, now } = fixture();
    const result = await source.getSearchManga({ page: 1, query: 'Lobo', filters: { seriesType: 'MANHWA', tags: ['drama', 'action'] } });

    expect(result).toEqual({
      page: 1,
      hasNextPage: false,
      items: [
        {
          sourceId: 'pt.lycantoons',
          id: 'busca-fixture',
          title: 'Busca Fixture',
          url: 'https://lycantoons.com/series/busca-fixture',
          metadata: { slug: 'busca-fixture' },
          status: 'hiatus',
          coverUrl: 'https://lycantoons.com/uploads/busca-fixture.png',
        },
      ],
    });
    expect(requests[0]).toMatchObject({ url: 'https://lycantoons.com/api/series', method: 'POST' });
    expect(requests[0]!.headers).toMatchObject({ 'Content-Type': 'application/json; charset=utf-8', Origin: 'https://lycantoons.com' });
    expect(JSON.parse(String(requests[0]!.body))).toEqual({
      limit: 20,
      page: 1,
      search: 'Lobo',
      seriesType: 'MANHWA',
      status: '',
      tags: ['drama', 'action'],
    });

    await source.getSearchManga({ page: 3, query: 'comédia', filters: { tags: ['comedy'] } });
    expect(JSON.parse(String(requests[1]!.body))).toMatchObject({ page: 3, search: '', tags: ['comedy'] });
    await source.getSearchManga({ page: 1, query: 'x' });
    // Two requests per second, as upstream rateLimit(2).
    expect(now()).toBeGreaterThanOrEqual(500);
  });

  it('validates filters and exposes the static definitions', async () => {
    const { source, requests } = fixture();

    await expect(source.getSearchManga({ page: 1, filters: { status: 'UNKNOWN' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 1, filters: { tags: ['nope'] } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 0 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(requests).toHaveLength(0);
    expect((await source.getFilters()).map((filter) => [filter.id, filter.type])).toEqual([
      ['seriesType', 'select'],
      ['status', 'select'],
      ['tags', 'multi-select'],
    ]);
  });

  it('classifies challenges, failures and changed payloads instead of returning empty results', async () => {
    const challenge = fixture(
      () =>
        new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', {
          status: 403,
          headers: { 'content-type': 'text/html' },
        }),
    );

    await expect(challenge.source.getPopularManga(1)).rejects.toMatchObject({ code: 'CHALLENGE' });
    await expect(fixture(() => json({ error: 'x' }, 500)).source.getPopularManga(1)).rejects.toMatchObject({ code: 'HTTP_ERROR' });
    await expect(fixture(() => json({ items: [] })).source.getPopularManga(1)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(fixture(() => json({ series: [] })).source.getSearchManga({ page: 1 })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    await expect(fixture(() => json({ data: [{ title: 'x', slug: '../x' }] })).source.getPopularManga(1)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});
