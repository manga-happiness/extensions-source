import { describe, expect, it } from 'vitest';
import { createDefaultContext, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import first from '../fixtures/search-first.json' with { type: 'json' };
import last from '../fixtures/search-last.json' with { type: 'json' };
import details from '../fixtures/details.json' with { type: 'json' };
import genres from '../fixtures/genres.json' with { type: 'json' };
import { createSource, manifest } from './index.js';

// 2026-12-12T00:00:00Z; the year filter lists this year and the ten before it.
const START = Date.UTC(2026, 11, 12);

function fixture(alternativeTitlePref = false) {
  let now = START;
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
          if (url.pathname === '/api/mangas' && url.search === '?lite=1&includeRecentChapters=0') return Response.json(genres);

          throw new Error('Unexpected controlled request');
        },
      },
    }),
  );

  return { source, requests, now: () => now - START };
}

describe('ToonLivre discovery, preferences and references', () => {
  it('preserves 24-item pagination, sorting, filters, query and configured language', async () => {
    const { source, requests, now } = fixture(true);
    const one = await source.getSearchManga({
      page: 1,
      query: ' Ação & História ',
      filters: {
        sortBy: 'title',
        sortOrder: 'asc',
        type: ['Manhwa', 'Webtoon'],
        status: ['Hiatus'],
        year: ['2016'],
        genres: ['Ação', 'Fantasia'],
      },
    });

    expect(one.items).toHaveLength(24);
    expect(one.items[0]?.title).toBe('Título alternativo');
    expect(one.hasNextPage).toBe(true);
    const url = new URL(requests[0]!.url);

    expect([...url.searchParams]).toEqual([
      ['page', '1'],
      ['limit', '24'],
      ['q', ' Ação & História '],
      ['sortBy', 'title'],
      ['sortOrder', 'asc'],
      ['type', 'Manhwa'],
      ['type', 'Webtoon'],
      ['status', 'Hiatus'],
      ['year', '2016'],
      ['genres', 'Ação'],
      ['genres', 'Fantasia'],
    ]);
    expect(requests[0]?.headers?.['Accept-Language']).toBe('pt-BR,en-US;q=0.9,en;q=0.8');
    const two = await source.getSearchManga({ page: 2 });

    expect(two.items).toHaveLength(1);
    expect(two.hasNextPage).toBe(false);
    expect([...new URL(requests[1]!.url).searchParams]).toEqual([
      ['page', '2'],
      ['limit', '24'],
      ['sortBy', 'popular'],
      ['sortOrder', 'desc'],
    ]);
    expect(now()).toBeGreaterThanOrEqual(500);
    expect(await source.getPreferences()).toMatchObject([{ id: 'alternativeTitlePref', defaultValue: false }]);
  });

  it('offers the upstream sort, checkbox groups and fetched genres, and rejects unknown values', async () => {
    const { source, requests } = fixture();
    const filters = await source.getFilters();

    expect(filters.map((filter) => [filter.id, filter.type])).toEqual([
      ['sortBy', 'select'],
      ['sortOrder', 'select'],
      ['type', 'multi-select'],
      ['status', 'multi-select'],
      ['year', 'multi-select'],
      ['genres', 'multi-select'],
    ]);
    expect(filters[0]).toMatchObject({ label: 'Ordenar por', defaultValue: 'popular' });
    expect(filters[0]!.choices!.map((choice) => choice.value)).toEqual(['popular', 'release', 'updated', 'rating', 'title']);
    expect(filters[1]).toMatchObject({ label: 'Direção', defaultValue: 'desc' });
    expect(filters[1]!.choices!.map((choice) => choice.value)).toEqual(['desc', 'asc']);
    expect(filters[2]!.choices!.map((choice) => choice.value)).toEqual(['Manga', 'Manhwa', 'Manhua', 'Webtoon']);
    expect(filters[3]!.choices).toEqual([
      { value: 'Ongoing', label: 'Em Lançamento' },
      { value: 'Completed', label: 'Completo' },
      { value: 'Hiatus', label: 'Em Hiato' },
      { value: 'Canceled', label: 'Cancelado' },
    ]);
    expect(filters[4]!.choices!.map((choice) => choice.value)).toEqual(Array.from({ length: 11 }, (_, index) => String(2026 - index)));
    expect(filters[5]).toMatchObject({ label: 'Gêneros', dynamic: true, defaultValue: [] });
    expect(filters[5]!.choices!.map((choice) => choice.value)).toEqual(['Ação', 'Comédia', 'Drama']);
    expect(requests.map((request) => request.url)).toEqual(['https://toonlivre.net/api/mangas?lite=1&includeRecentChapters=0']);
    await source.getFilters();
    expect(requests).toHaveLength(1);

    for (const filters of [
      { sortBy: 'views' },
      { sortOrder: 'up' },
      { status: ['Dropped'] },
      { year: ['2015'] },
      { genres: [''] },
      { genres: 'Ação' },
    ]) {
      await expect(source.getSearchManga({ page: 1, filters })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    }

    expect(requests).toHaveLength(1);
  });

  it('maps popular/latest ordering and preserves disabled title preference', async () => {
    const { source, requests } = fixture(false);

    const popular = (await source.getPopularManga(1)).items;

    expect(popular[0]).toMatchObject({ title: details.title, alternateTitles: ['Título alternativo'], status: 'ongoing' });
    expect(popular[0]?.description).toBe('Synthetic detail fixture\n\nTítulo alternativo:\n- Título alternativo');
    expect(popular[1]).toMatchObject({ status: 'cancelled', genres: [] });
    expect(popular[1]).not.toHaveProperty('description');
    expect(popular[1]).not.toHaveProperty('alternateTitles');
    await source.getLatestUpdates(1);
    expect(new URL(requests[0]!.url).searchParams.get('sortBy')).toBe('popular');
    expect(new URL(requests[0]!.url).searchParams.get('sortOrder')).toBe('desc');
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
      alternateTitles: ['Ação: História Ótima!'],
      genres: ['Manhwa', 'Ação', 'Drama'],
      status: 'hiatus',
    });
    expect(result.manga.description).toBe(
      '★★★★✬ 4.26 (12)\nManhwa · 2024\n\n---\n\nSynthetic detail fixture\n\nTítulo alternativo:\n- Ação: História Ótima!',
    );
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
    expect(result.chapters!.map((value) => value.name)).toEqual(['Capítulo 12.5', 'Capítulo 12 Extra']);
    expect(new URL(requests[1]!.url).pathname).toBe('/api/manga-by-slug/9007199254740993');
    const count = requests.length;

    expect(await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: false })).toEqual({ manga });
    expect(requests).toHaveLength(count);
  });
});
