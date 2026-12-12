import { describe, expect, it } from 'vitest';
import { createDefaultContext, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import first from '../fixtures/search-first.json' with { type: 'json' };
import last from '../fixtures/search-last.json' with { type: 'json' };
import details from '../fixtures/details.json' with { type: 'json' };
import { createSource, manifest } from './index.js';

function fixture(alternativeTitlePref = false) {
  let now = 0;
  const requests: HttpRequest[] = [];
  const source = createSource(
    createDefaultContext({
      preferences: { alternativeTitlePref },
      clock: {
        now: () => now,
        async sleep(ms) {
          now += ms;
        },
      },
      http: {
        async request(input) {
          requests.push(input);
          const url = new URL(input.url);

          if (url.pathname === '/api/mangas/search') return Response.json(url.searchParams.get('page') === '2' ? last : first);
          if (url.pathname === '/api/manga-by-slug/9007199254740993') return Response.json(details);

          throw new Error('Unexpected controlled request');
        },
      },
    }),
  );

  return { source, requests, now: () => now };
}

describe('ToonLivre discovery, preferences and references', () => {
  it('preserves 24-item pagination, sorting, query and configured language', async () => {
    const { source, requests, now } = fixture(true);
    const one = await source.getSearchManga({
      page: 1,
      query: ' Ação & História ',
      filters: { sortBy: 'title', sortOrder: 'asc' },
    });

    expect(one.items).toHaveLength(24);
    expect(one.items[0]?.title).toBe('Título alternativo');
    expect(one.hasNextPage).toBe(true);
    const url = new URL(requests[0]!.url);

    expect(Object.fromEntries(url.searchParams)).toEqual({
      page: '1',
      limit: '24',
      sortBy: 'title',
      sortOrder: 'asc',
      q: ' Ação & História ',
    });
    expect(requests[0]?.headers?.['Accept-Language']).toBe('pt-BR,en-US;q=0.9,en;q=0.8');
    const two = await source.getSearchManga({ page: 2 });

    expect(two.items).toHaveLength(1);
    expect(two.hasNextPage).toBe(false);
    expect(now()).toBeGreaterThanOrEqual(500);
    expect((await source.getFilters()).map((filter) => filter.id)).toEqual(['sortBy', 'sortOrder']);
    expect(await source.getPreferences()).toMatchObject([{ id: 'alternativeTitlePref', defaultValue: false }]);
  });

  it('maps popular/latest ordering and preserves disabled title preference', async () => {
    const { source, requests } = fixture(false);

    expect((await source.getPopularManga(1)).items[0]?.title).toBe(details.title);
    await source.getLatestUpdates(1);
    expect(new URL(requests[0]!.url).searchParams.get('sortBy')).toBe('popular');
    expect(new URL(requests[1]!.url).searchParams.get('sortBy')).toBe('updated');
    expect(new URL(requests[1]!.url).searchParams.get('sortOrder')).toBe('desc');
    expect(typeof manifest.upstream?.sourceId).toBe('string');
  });

  it('preserves opaque mangaId/chapterId, canonical reader slug and dates after JSON round-trip', async () => {
    const { source, requests } = fixture(true);
    const manga = (await source.getSearchManga({ page: 1 })).items[0]!;
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true });

    expect(result.manga).toMatchObject({
      title: 'Título alternativo',
      authors: ['Author'],
      artists: ['Artist'],
      genres: ['Ação', 'Drama'],
      status: 'ongoing',
    });
    expect(result.manga.description).toContain('Nome alternativo: Título alternativo');
    const chapter = parseChapter(serializeChapter(result.chapters![0]!));

    expect(chapter).toMatchObject({
      id: '9223372036854775807',
      mangaId: '9007199254740993',
      number: '12.5',
      uploadedAt: '2026-11-21T00:00:00.000Z',
      url: 'https://toonlivre.net/acao-historia-otima/12.5',
      metadata: {
        mangaId: '9007199254740993',
        chapterId: '9223372036854775807',
        chapterNumber: '12.5',
      },
    });
    expect(new URL(requests[1]!.url).pathname).toBe('/api/manga-by-slug/9007199254740993');
    const count = requests.length;

    expect(await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: false })).toEqual({ manga });
    expect(requests).toHaveLength(count);
  });
});
