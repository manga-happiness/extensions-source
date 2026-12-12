import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import browse from '../fixtures/browse.json' with { type: 'json' };
import latest from '../fixtures/latest.json' with { type: 'json' };
import search from '../fixtures/search.json' with { type: 'json' };
import genres from '../fixtures/genres.json' with { type: 'json' };
import first from '../fixtures/genre-first.json' with { type: 'json' };
import last from '../fixtures/genre-last.json' with { type: 'json' };
import { createSource } from './index.js';

function fixture(failGenres = false) {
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
        const url = new URL(input.url);

        if (url.pathname === '/v1/genres') return Response.json(genres, { status: failGenres ? 503 : 200 });
        if (url.pathname === '/v1/search/mangas') return Response.json(search);
        if (url.pathname === '/v1/browse') return Response.json(browse);
        if (url.pathname === '/v1/latest-releases') return Response.json(latest);
        if (url.pathname === '/v1/genres/genre-action/mangas/') {
          return Response.json(url.searchParams.get('offset') === '20' ? last : first);
        }

        throw new Error(`Unexpected controlled request: ${input.url}`);
      },
    },
  });

  return { source: createSource(context), requests, now: () => now };
}

describe('MangaFlix catalogue port', () => {
  it('supports text search first, URL encoding and lazy genre discovery without UI setup', async () => {
    const { source, requests, now } = fixture();
    const result = await source.getSearchManga({
      page: 1,
      query: 'Ação & Luta',
      filters: { genre: 'ignored-for-text-query' },
    });

    expect(result.items[0]).toMatchObject({
      id: '9007199254740993',
      title: 'Ação & Luta',
      genres: ['Ação', 'Drama'],
    });
    expect(result.hasNextPage).toBe(false);
    const url = new URL(requests[0]!.url);

    expect(url.pathname).toBe('/v1/search/mangas');
    expect(url.searchParams.get('query')).toBe('Ação & Luta');
    expect(url.searchParams.get('selected_language')).toBe('pt-br');
    expect(requests[0]?.headers?.['X-Requested-With']).toBe('XMLHttpRequest');
    expect(now()).toBeGreaterThanOrEqual(500);
    expect((await source.getFilters())[0]?.choices).toContainEqual({
      value: 'genre-action',
      label: 'Ação',
    });
    expect(requests.filter((request) => new URL(request.url).pathname === '/v1/genres')).toHaveLength(1);
  });

  it('preserves genre selection and next-page semantics for 20-item pages', async () => {
    const { source, requests } = fixture();
    const one = await source.getSearchManga({ page: 1, filters: { genre: 'genre-action' } });
    const two = await source.getSearchManga({ page: 2, filters: { genre: 'genre-action' } });

    expect(one.items).toHaveLength(20);
    expect(one.hasNextPage).toBe(true);
    expect(two.items).toHaveLength(3);
    expect(two.hasNextPage).toBe(false);
    expect(two.metadata?.genre).toBe('genre-action');
    expect(new URL(requests[1]!.url).searchParams.get('offset')).toBe('20');
    expect(new URL(requests[1]!.url).searchParams.get('limit')).toBe('20');
    expect(new URL(requests[1]!.url).searchParams.get('include_adult')).toBe('true');
  });

  it('uses the most-read browse section and latest fallback without text/genre', async () => {
    const { source, requests } = fixture();

    expect((await source.getPopularManga(1)).items.map((item) => item.id)).toEqual(['popular-one']);
    const fallback = await source.getSearchManga({ page: 1 });

    expect(fallback.items.map((item) => item.id)).toEqual(['latest-one', 'latest-two']);
    expect(fallback.hasNextPage).toBe(false);
    expect(new URL(requests[1]!.url).searchParams.get('selected_language')).toBe('pt-br');
  });

  it('declares partial genre metadata when optional genre loading fails and keeps filter failure recoverable', async () => {
    const { source } = fixture(true);
    const result = await source.getSearchManga({ page: 1, query: 'title' });

    expect(result.items[0]).toMatchObject({
      genres: [],
      metadata: { genresPartial: true, unresolvedGenreIds: ['genre-action', 'genre-drama'] },
    });
    await expect(source.getFilters()).rejects.toMatchObject({ code: 'HTTP_ERROR' });
  });
});
