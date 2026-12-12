import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import genres from '../fixtures/genres.json' with { type: 'json' };
import search from '../fixtures/search.json' with { type: 'json' };
import tags from '../fixtures/tags.json' with { type: 'json' };
import updates from '../fixtures/updates.json' with { type: 'json' };
import { createSource } from './index.js';

function fixture(options: { failTags?: boolean; challenge?: boolean } = {}) {
  const requests: HttpRequest[] = [];
  const source = createSource(
    createDefaultContext({
      http: {
        async request(input) {
          requests.push(input);
          const url = new URL(input.url);

          if (options.challenge) {
            return new Response('<html><title>Just a moment...</title><div id="cf-chl-widget"></div></html>', {
              status: 403,
              headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' },
            });
          }

          if (url.hostname !== 'api.yomumangas.com') throw new Error(`Unexpected controlled request: ${input.url}`);
          if (url.pathname === '/search/medias') return Response.json(search);
          if (url.pathname === '/home/updates') return Response.json(updates);
          if (url.pathname === '/genres') return Response.json(genres);
          if (url.pathname === '/tags') return Response.json(tags, { status: options.failTags ? 503 : 200 });

          throw new Error(`Unexpected controlled request: ${input.url}`);
        },
      },
    }),
  );

  return { source, requests };
}

describe('Yomu Mangás catalog', () => {
  it('searches with text, fixed filters and term IDs, keeping numeric IDs as text', async () => {
    const { source, requests } = fixture();
    const result = await source.getSearchManga({
      page: 2,
      query: '  Ação  ',
      filters: { type: 'MANHWA', status: 'ONGOING', nsfw: 'false', genres: ['1', '2'], tags: ['8'] },
    });
    const url = new URL(requests[0]!.url);

    expect(url.pathname).toBe('/search/medias');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      page: '2',
      q: 'Ação',
      type: 'MANHWA',
      status: 'ONGOING',
      nsfw: 'false',
      genres: '1,2',
      tags: '8',
    });
    expect(requests[0]!.headers).toMatchObject({ Referer: 'https://yomumangas.com/', Origin: 'https://yomumangas.com' });
    expect(result.page).toBe(2);
    expect(result.hasNextPage).toBe(true);
    expect(result.items[0]).toEqual({
      sourceId: 'pt.yomumangas',
      id: '87',
      title: 'Fixture Work One',
      url: 'https://yomumangas.com/mangas/87/fixture-work-one',
      metadata: { slug: 'fixture-work-one' },
      coverUrl: 'https://b2.yomumangas.com/covers/fixture-one.webp',
    });
  });

  it('uses the unfiltered search as popular and stops after the last page', async () => {
    const { source, requests } = fixture();
    const last = await source.getPopularManga(3);

    expect(Object.fromEntries(new URL(requests[0]!.url).searchParams)).toEqual({ page: '3' });
    expect(last.hasNextPage).toBe(false);
    expect(last.items.map((item) => item.id)).toEqual(['87', '90']);
  });

  it('reads latest updates with the upstream 20-page limit', async () => {
    const { source, requests } = fixture();

    expect((await source.getLatestUpdates(19)).hasNextPage).toBe(true);
    expect((await source.getLatestUpdates(20)).hasNextPage).toBe(false);
    expect(requests.map((request) => request.url)).toEqual([
      'https://api.yomumangas.com/home/updates?page=19',
      'https://api.yomumangas.com/home/updates?page=20',
    ]);
  });

  it('declares fixed and sorted dynamic filters and rejects invalid selections', async () => {
    const { source, requests } = fixture();
    const filters = await source.getFilters();

    expect(filters.map((filter) => [filter.id, filter.type, filter.dynamic ?? false])).toEqual([
      ['type', 'select', false],
      ['status', 'select', false],
      ['nsfw', 'select', false],
      ['genres', 'multi-select', true],
      ['tags', 'multi-select', true],
    ]);
    expect(filters[3]!.choices).toEqual([
      { value: '1', label: 'Ação' },
      { value: '2', label: 'Drama' },
    ]);
    await source.getFilters();
    expect(requests).toHaveLength(2);
    await expect(source.getSearchManga({ page: 1, filters: { type: 'COMIC' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 1, filters: { genres: ['ação'] } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 1, filters: { unknown: '' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    expect(requests).toHaveLength(2);
  });

  it('reports failures as typed errors instead of empty results', async () => {
    await expect(fixture({ failTags: true }).source.getFilters()).rejects.toMatchObject({ code: 'HTTP_ERROR' });
    await expect(fixture({ challenge: true }).source.getSearchManga({ page: 1 })).rejects.toMatchObject({ code: 'CHALLENGE' });
    await expect(fixture().source.getSearchManga({ page: 0 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it('passes cancellation to the transport', async () => {
    const { source, requests } = fixture();
    const controller = new AbortController();

    await source.getSearchManga({ page: 1, query: 'x' }, { signal: controller.signal });
    expect(requests[0]!.signal).toBe(controller.signal);
  });
});
