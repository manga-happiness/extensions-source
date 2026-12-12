import { describe, expect, it } from 'vitest';
import { fixture } from '../fixtures/context.ts';
import { sources } from './index.js';

describe('MANGA Plus catalogue port', () => {
  it('declares one independently installable source per upstream language', () => {
    expect(Object.keys(sources)).toEqual([
      'en.mangaplus',
      'es.mangaplus',
      'fr.mangaplus',
      'id.mangaplus',
      'pt.mangaplus',
      'ru.mangaplus',
      'th.mangaplus',
      'vi.mangaplus',
      'de.mangaplus',
    ]);
    expect(sources['pt.mangaplus']!.manifest).toMatchObject({
      language: 'pt-BR',
      name: 'MANGA Plus by SHUEISHA',
      upstream: { path: 'src/all/mangaplus' },
    });
  });

  it('ranks hottest titles in the source language without duplicates or placeholders', async () => {
    const { source, requests } = fixture();
    const result = await source.getPopularManga(1);

    expect(result.items.map((item) => item.id)).toEqual(['100001', '100002']);
    expect(result.hasNextPage).toBe(false);
    expect(result.items[0]).toMatchObject({
      title: 'Ação Hunter',
      url: 'https://mangaplus.shueisha.co.jp/titles/100001',
      authors: ['Autor A', 'Artista B'],
      artists: ['Autor A', 'Artista B'],
      metadata: { titleId: '100001' },
    });
    const url = new URL(requests[0]!.url);

    expect(url.host).toBe('jumpg-webapi.tokyo-cdn.com');
    expect(Object.fromEntries(url.searchParams)).toEqual({ lang: 'eng', type: 'hottest', clang: 'eng' });
    expect(requests[0]!.headers?.['SESSION-TOKEN']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('filters by the internal language code of each variant', async () => {
    const { source, requests } = fixture('pt.mangaplus');

    expect((await source.getPopularManga(1)).items.map((item) => item.id)).toEqual(['100003']);
    expect(new URL(requests[0]!.url).searchParams.get('clang')).toBe('ptb');
  });

  it('orders latest updates by update time, including the featured entry', async () => {
    const { source } = fixture();

    expect((await source.getLatestUpdates(1)).items.map((item) => item.id)).toEqual(['100002', '100004', '100001']);
  });

  it('searches every title by name or author for a default text query', async () => {
    const { source, requests } = fixture();

    expect((await source.getSearchManga({ page: 1, query: 'dragon' })).items.map((item) => item.id)).toEqual(['100002']);
    expect((await source.getSearchManga({ page: 1, query: 'artista' })).items.map((item) => item.id)).toEqual(['100001']);
    expect(new URL(requests[0]!.url).pathname).toBe('/api/title_list/allV2');
  });

  it('applies type and genre filters through all_v3 and exposes dynamic genres', async () => {
    const { source, requests } = fixture();
    const filters = await source.getFilters();

    expect(filters[0]).toMatchObject({ id: 'type', defaultValue: 'serializing' });
    expect(filters[1]).toMatchObject({ id: 'genre', dynamic: true });
    expect(filters[1]!.choices).toEqual([
      { value: '', label: 'All' },
      { value: 'action', label: 'Action' },
      { value: 'fantasy', label: 'Fantasy' },
    ]);
    const action = await source.getSearchManga({ page: 1, query: 'hunter', filters: { genre: 'action' } });

    expect(action.items.map((item) => item.id)).toEqual(['100001']);
    expect(action.metadata).toEqual({ type: 'serializing', genre: 'action' });
    const oneShots = await source.getSearchManga({ page: 1, filters: { type: 'one-shot' } });

    expect(oneShots.items.map((item) => item.id)).toEqual(['100004']);
    expect(new URL(requests.at(-1)!.url).searchParams.get('type')).toBe('one-shot');
    await expect(source.getSearchManga({ page: 1, filters: { type: 'unknown' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
  });

  it('rate-limits the API host to one request per second', async () => {
    const { source, now } = fixture();

    await source.getPopularManga(1);
    await source.getLatestUpdates(1);
    expect(now()).toBeGreaterThanOrEqual(1000);
  });

  it('declares translated preferences with upstream defaults', async () => {
    const english = await fixture().source.getPreferences();
    const portuguese = await fixture('pt.mangaplus').source.getPreferences();

    expect(english.map((preference) => [preference.id, preference.defaultValue])).toEqual([
      ['imageResolution', 'super_high'],
      ['splitImage', true],
      ['subtitleOnly', false],
    ]);
    expect(portuguese[0]).toMatchObject({
      label: 'Qualidade da imagem',
      choices: [{ label: 'Baixa' }, { label: 'Média' }, { label: 'Alta' }],
    });
    expect(() => fixture('en.mangaplus', { imageResolution: 'ultra' })).toThrow();
  });
});
