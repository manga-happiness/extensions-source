import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import genres from '../fixtures/genres.json' with { type: 'json' };
import list from '../fixtures/list.json' with { type: 'json' };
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

        if (url.pathname === '/list') return json(list);
        if (url.pathname === '/genres') return json(genres);

        throw new Error(`Unexpected controlled request: ${input.url}`);
      },
    },
  });

  return { source: createSource(context), requests, now: () => now };
}

describe('Yomu Comics catalogue port', () => {
  it('lists popular and latest works from the API with their sort', async () => {
    const { source, requests } = fixture();
    const popular = await source.getPopularManga(2);

    expect(popular).toEqual({
      page: 2,
      hasNextPage: true,
      items: [
        {
          sourceId: 'pt.yomucomics',
          id: 'obra-fixture',
          title: 'Obra Fixture',
          url: 'https://yomu.com.br/obra/obra-fixture',
          metadata: { slug: 'obra-fixture' },
          coverUrl: 'https://cdn.example.test/covers/obra-fixture.webp',
        },
        {
          sourceId: 'pt.yomucomics',
          id: 'segunda-fixture',
          title: 'Segunda Fixture',
          url: 'https://yomu.com.br/obra/segunda-fixture',
          metadata: { slug: 'segunda-fixture' },
        },
      ],
    });
    await source.getLatestUpdates(1);
    expect(requests.map((request) => request.url)).toEqual([
      'https://yomu.tauruus.com/list?page=2&sort=popular',
      'https://yomu.tauruus.com/list?page=1&sort=newest',
    ]);
    expect(requests[0]!.headers).toMatchObject({ Origin: 'https://yomu.com.br', Referer: 'https://yomu.com.br/' });
  });

  it('searches with the text and every selected filter, sorting by newest by default', async () => {
    const { source, requests } = fixture();

    await source.getSearchManga({ page: 1, query: '  Ação & luta ', filters: { type: 'MANHWA', genre: 'Ação' } });
    await source.getSearchManga({ page: 3, filters: { sort: 'az', status: 'CANCELED' } });
    expect(requests.map((request) => new URL(request.url).search)).toEqual([
      `?${new URLSearchParams({ page: '1', q: 'Ação & luta', sort: 'newest', type: 'MANHWA', genre: 'Ação' })}`,
      '?page=3&sort=az&status=CANCELED',
    ]);
  });

  it('validates filters and loads genre choices once', async () => {
    const { source, requests } = fixture();

    await expect(source.getSearchManga({ page: 1, filters: { type: 'COMIC' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 1, filters: { other: 'x' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 0 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(requests).toHaveLength(0);

    const definitions = await source.getFilters();

    expect(definitions.map((filter) => [filter.id, filter.defaultValue])).toEqual([
      ['sort', 'newest'],
      ['type', ''],
      ['status', ''],
      ['genre', ''],
    ]);
    expect(definitions[3]).toMatchObject({
      dynamic: true,
      choices: [{ value: '', label: 'Todos' }, { value: 'Ação', label: 'Ação' }, {}, {}],
    });
    await source.getFilters();
    expect(requests.map((request) => request.url)).toEqual(['https://yomu.tauruus.com/genres']);
  });

  it('limits API requests to five per second', async () => {
    const { source, now } = fixture();

    for (let page = 1; page <= 6; page++) await source.getPopularManga(page);

    expect(now()).toBeGreaterThanOrEqual(200);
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
    await expect(fixture(() => json({ error: 'x' }, 502)).source.getLatestUpdates(1)).rejects.toMatchObject({ code: 'HTTP_ERROR' });
    await expect(fixture(() => json({ hasNextPage: false })).source.getPopularManga(1)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(fixture(() => json({ series: [{ slug: 'a/b', title: 'x' }] })).source.getPopularManga(1)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    await expect(fixture(() => json({ genres: [] })).source.getFilters()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
