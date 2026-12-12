import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import genres from '../fixtures/genres.json' with { type: 'json' };
import latest from '../fixtures/latest.json' with { type: 'json' };
import stories from '../fixtures/stories.json' with { type: 'json' };
import { createSource } from './index.js';

function fixture(options: { status?: number } = {}) {
  const requests: HttpRequest[] = [];
  let now = 0;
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

          if (url.hostname !== 'api.housesaikai.net') throw new Error(`Unexpected controlled request: ${input.url}`);
          if (url.pathname === '/api/stories') return Response.json(stories, { status: options.status ?? 200 });
          if (url.pathname === '/api/lancamentos') return Response.json(latest);
          if (url.pathname === '/api/genres') return Response.json(genres);

          throw new Error(`Unexpected controlled request: ${input.url}`);
        },
      },
    }),
  );

  return { source, requests, now: () => now };
}

const parameters = (request: HttpRequest | undefined) => Object.fromEntries(new URL(request!.url).searchParams);

describe('Saikai Scan catalog', () => {
  it('lists popular comics by page views with the API pagination', async () => {
    const { source, requests } = fixture();
    const result = await source.getPopularManga(1);

    expect(parameters(requests[0])).toEqual({
      format: '2',
      q: '',
      sortProperty: 'pageViews',
      sortDirection: 'desc',
      page: '1',
      per_page: '12',
      relationships: 'language,type,format',
    });
    expect(requests[0]!.headers).toMatchObject({
      Accept: 'application/json, text/plain, */*',
      Referer: 'https://housesaikai.net/',
      Origin: 'https://housesaikai.net',
    });
    expect(result.hasNextPage).toBe(true);
    expect(result.items[0]).toEqual({
      sourceId: 'pt.saikaiscan',
      id: 'fixture-story-one',
      title: 'Fixture Story One',
      url: 'https://housesaikai.net/comics/fixture-story-one',
      metadata: { slug: 'fixture-story-one' },
      coverUrl: 'https://s3-beta.housesaikai.net/stories/fixture-story-one.jpg',
      authors: ['Writer A'],
      artists: [],
      genres: ['Ação'],
      status: 'ongoing',
      description: 'Primeiro parágrafo.\n\nSegundo & último.',
    });
    expect(result.items[1]).not.toHaveProperty('description');
  });

  it('searches with text and the upstream filters, sorting by the filter order', async () => {
    const { source, requests } = fixture();

    await source.getSearchManga({ page: 2, query: ' deuses ' });
    await source.getSearchManga({
      page: 1,
      query: 'deuses',
      filters: { country: '115', status: '2', sort: { key: 'created_at', direction: 'asc' }, genres: ['1', '3'] },
    });

    expect(parameters(requests[0])).toMatchObject({ q: 'deuses', page: '2', sortProperty: 'pageviews', sortDirection: 'desc' });
    expect(parameters(requests[0])).not.toHaveProperty('genres');
    expect(parameters(requests[1])).toMatchObject({
      q: 'deuses',
      country: '115',
      status: '2',
      sortProperty: 'created_at',
      sortDirection: 'asc',
      genres: '1,3',
    });
  });

  it('reads latest releases', async () => {
    const { source, requests } = fixture();
    const result = await source.getLatestUpdates(4);

    expect(parameters(requests[0])).toEqual({
      format: '2',
      page: '4',
      per_page: '12',
      relationships: 'language,type,format,latestReleases.separator',
    });
    expect(result.hasNextPage).toBe(false);
    expect(result.items.map((item) => [item.id, item.status])).toEqual([['fixture-story-two', 'completed']]);
  });

  it('declares fixed and dynamic filters and rejects invalid selections', async () => {
    const { source, requests } = fixture();
    const filters = await source.getFilters();

    expect(filters.map((filter) => [filter.id, filter.type])).toEqual([
      ['country', 'select'],
      ['status', 'select'],
      ['sort', 'sort'],
      ['genres', 'multi-select'],
    ]);
    expect(filters[3]).toMatchObject({
      dynamic: true,
      choices: [
        { value: '1', label: 'Ação' },
        { value: '3', label: 'Fantasia' },
      ],
    });
    await expect(source.getSearchManga({ page: 1, filters: { status: '9' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 1, filters: { genres: 'Ação' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    expect(requests).toHaveLength(1);
  });

  it('keeps the upstream API rate limit of one request every two seconds', async () => {
    const { source, now } = fixture();

    await source.getPopularManga(1);
    await source.getPopularManga(2);
    await source.getPopularManga(3);
    expect(now()).toBeGreaterThanOrEqual(4000);
  });

  it('reports HTTP failures as typed errors', async () => {
    await expect(fixture({ status: 500 }).source.getPopularManga(1)).rejects.toMatchObject({ code: 'HTTP_ERROR' });
  });
});
