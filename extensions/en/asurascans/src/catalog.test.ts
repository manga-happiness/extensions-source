import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import browse from '../fixtures/browse.html?raw';
import creators from '../fixtures/creators.json' with { type: 'json' };
import first from '../fixtures/series-first.json' with { type: 'json' };
import last from '../fixtures/series-last.json' with { type: 'json' };
import { createSource } from './index.js';

function fixture(options: { creatorsStatus?: number; series?: () => Response } = {}) {
  const requests: HttpRequest[] = [];
  let now = Date.parse('2026-12-04T00:00:00Z');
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
        const url = new URL(input.url);

        if (url.href === 'https://api.asurascans.com/api/series' + url.search) {
          if (options.series) return options.series();

          return Response.json(url.searchParams.get('offset') === '20' ? last : first);
        }

        if (url.href === 'https://api.asurascans.com/api/creators') {
          return Response.json(creators, { status: options.creatorsStatus ?? 200 });
        }

        if (url.href === 'https://asurascans.com/browse') return new Response(browse, { headers: { 'Content-Type': 'text/html' } });
        if (url.pathname.includes('/covers/')) {
          return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), { headers: { 'Content-Type': 'image/jpeg' } });
        }

        throw new Error(`Unexpected controlled request: ${input.url}`);
      },
    },
  });

  return { source: createSource(context), requests, now: () => now };
}

describe('Asura Scans catalogue port', () => {
  it('declares truthful capabilities and the hide premium preference', async () => {
    const { source } = fixture();

    expect(source.manifest.capabilities).toMatchObject({
      popular: true,
      latestUpdates: true,
      filters: true,
      dynamicFilters: true,
      preferences: true,
      browserVerification: false,
      imageUrlResolution: false,
      upstreamIdentity: 'offline',
    });
    expect(await source.getPreferences()).toEqual([
      expect.objectContaining({ id: 'hidePremiumChapters', type: 'boolean', defaultValue: true }),
    ]);
  });

  it('searches the series API with offset paging, the query and the default sort', async () => {
    const { source, requests } = fixture();
    const one = await source.getSearchManga({ page: 1, query: 'Fixture & Co' });
    const two = await source.getSearchManga({ page: 2, query: 'Fixture & Co' });

    expect(one.items).toEqual([
      {
        sourceId: 'en.asurascans',
        id: 'fixture-series-3',
        title: 'Fixture Series 3',
        url: 'https://asurascans.com/comics/fixture-series-3-00000003',
        metadata: { slug: 'fixture-series-3-00000003' },
        coverUrl: 'https://cdn.asurascans.com/covers/fixture-series-3.webp',
      },
      expect.objectContaining({ id: 'fixture-series-2', coverUrl: 'https://cdn.asurascans.com/covers/alt.webp' }),
    ]);
    expect(one.hasNextPage).toBe(true);
    expect(two.items.map((item) => item.id)).toEqual(['fixture-series-4']);
    expect(two.hasNextPage).toBe(false);
    const url = new URL(requests[1]!.url);

    expect([...url.searchParams]).toEqual([
      ['offset', '20'],
      ['limit', '20'],
      ['search', 'Fixture & Co'],
      ['sort', 'latest'],
      ['order', 'desc'],
    ]);
    expect(requests[0]!.headers?.Accept).toContain('application/json');
  });

  it('maps popular and latest to the upstream sort parameters', async () => {
    const { source, requests } = fixture();

    await source.getPopularManga(1);
    await source.getLatestUpdates(3);
    expect(new URL(requests[0]!.url).search).toBe('?offset=0&limit=20&sort=popular&order=desc');
    expect(new URL(requests[1]!.url).search).toBe('?offset=40&limit=20&sort=latest&order=desc');
  });

  it('loads the dynamic genre and creator filters and sends them in upstream order', async () => {
    const { source, requests } = fixture();
    const filters = await source.getFilters();

    expect(filters.map((filter) => filter.id)).toEqual(['sort', 'status', 'type', 'genres', 'creator', 'minChapters']);
    expect(filters.find((filter) => filter.id === 'genres')).toMatchObject({
      type: 'multi-select',
      dynamic: true,
      choices: [
        { value: 'action', label: 'Action' },
        { value: 'slice-of-life', label: 'Slice of Life' },
      ],
    });
    expect(filters.find((filter) => filter.id === 'creator')?.choices).toEqual([
      { value: '', label: 'All' },
      { value: 'artist:Fixture Artist', label: 'Fixture Artist' },
      { value: 'author:Fixture Author', label: 'Fixture Author' },
      { value: 'author:Second Author', label: 'Second Author' },
    ]);
    await source.getFilters();
    expect(requests).toHaveLength(2);

    await source.getSearchManga({
      page: 1,
      filters: {
        sort: { key: 'rating', direction: 'asc' },
        status: 'completed',
        type: 'manga',
        genres: ['action', 'slice-of-life'],
        creator: 'author:Second Author',
        minChapters: '10',
      },
    });
    expect([...new URL(requests[2]!.url).searchParams]).toEqual([
      ['offset', '0'],
      ['limit', '20'],
      ['sort', 'rating'],
      ['order', 'asc'],
      ['status', 'completed'],
      ['type', 'manga'],
      ['genres', 'action,slice-of-life'],
      ['author', 'Second Author'],
      ['min_chapters', '10'],
    ]);
  });

  it('rejects invalid filters and filter data failures with typed errors', async () => {
    const { source } = fixture({ creatorsStatus: 503 });

    await expect(source.getSearchManga({ page: 1, filters: { status: 'unknown' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 1, filters: { creator: 'Somebody' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 1, filters: { minChapters: 'ten' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 1, filters: { other: true } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getFilters()).rejects.toMatchObject({ code: 'HTTP_ERROR' });
  });

  it('never turns a failed or changed series response into an empty page', async () => {
    const failed = fixture({ series: () => new Response('down', { status: 502 }) });

    await expect(failed.source.getSearchManga({ page: 1 })).rejects.toMatchObject({ code: 'HTTP_ERROR' });
    const changed = fixture({ series: () => Response.json({ data: [] }) });

    await expect(changed.source.getSearchManga({ page: 1 })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('rate limits the site and API like upstream but leaves covers outside the quota', async () => {
    const { source, now } = fixture();
    const start = now();

    await source.getSearchManga({ page: 1 });
    await source.getSearchManga({ page: 2 });
    await source.getSearchManga({ page: 3 });
    expect(now() - start).toBeGreaterThanOrEqual(2000);
    const afterSearch = now();
    const cover = await source.getCover({
      sourceId: 'en.asurascans',
      id: 'fixture-series-3',
      title: 'Fixture Series 3',
      url: 'https://asurascans.com/comics/fixture-series-3-00000003',
      metadata: {},
      coverUrl: 'https://cdn.asurascans.com/covers/fixture-series-3.webp',
    });

    await cover.cancel();
    expect(now()).toBe(afterSearch);
  });
});
