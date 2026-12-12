// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/mangalivre (Filters.kt and the search and filter fetching of
// MangaLivre.kt), 755aba3059995425eeab7353ea83990c944e5032; Keiyoushi/Tachiyomi contributors.
// Changes: SDK filter definitions and validation; checkbox groups become multi-selects, the year list follows the
// injected clock in UTC, and searches accept any nonempty genre without fetching the genre list first.
import { resolveFilters, SourceError } from '@manga-happiness/extractor-sdk';
import type { FilterDefinition, JsonValue } from '@manga-happiness/extractor-sdk';

export const GENRES = 'genres';

/** Upstream `SortFilter` default: "Mais Visualizadas", descending. */
export const POPULAR_SORT = { sortBy: 'popular', sortOrder: 'desc' } as const;
/** Upstream latest updates: sort index 2 ("Última Atualização"), descending. */
export const LATEST_SORT = { sortBy: 'updated', sortOrder: 'desc' } as const;

const choices = (values: readonly (readonly [string, string])[]) => values.map(([label, value]) => ({ value, label }));

function staticFilters(now: number): FilterDefinition[] {
  const year = new Date(now).getUTCFullYear();

  return [
    // Upstream's single `Filter.Sort` stays two selects with the IDs earlier versions published, so search
    // criteria kept from them still apply.
    {
      id: 'sortBy',
      label: 'Ordenar por',
      type: 'select',
      defaultValue: POPULAR_SORT.sortBy,
      choices: choices([
        ['Mais Visualizadas', 'popular'],
        ['Lançamentos', 'release'],
        ['Última Atualização', 'updated'],
        ['Melhor Avaliação', 'rating'],
        ['A-Z', 'title'],
      ]),
    },
    {
      id: 'sortOrder',
      label: 'Direção',
      type: 'select',
      defaultValue: POPULAR_SORT.sortOrder,
      choices: choices([
        ['Decrescente', 'desc'],
        ['Crescente', 'asc'],
      ]),
    },
    {
      id: 'type',
      label: 'Tipo',
      type: 'multi-select',
      defaultValue: [],
      choices: choices(['Manga', 'Manhwa', 'Manhua', 'Webtoon'].map((value) => [value, value])),
    },
    {
      id: 'status',
      label: 'Status',
      type: 'multi-select',
      defaultValue: [],
      choices: choices([
        ['Em Lançamento', 'Ongoing'],
        ['Completo', 'Completed'],
        ['Em Hiato', 'Hiatus'],
        ['Cancelado', 'Canceled'],
      ]),
    },
    {
      id: 'year',
      label: 'Ano',
      type: 'multi-select',
      defaultValue: [],
      choices: choices(Array.from({ length: 11 }, (_, index) => String(year - index)).map((value) => [value, value])),
    },
  ];
}

/** Upstream order: sort and direction, type, status, year, then the fetched genres. */
export function filterDefinitions(now: number, genres: string[]): FilterDefinition[] {
  return [
    ...staticFilters(now),
    {
      id: GENRES,
      label: 'Gêneros',
      type: 'multi-select',
      dynamic: true,
      defaultValue: [],
      choices: genres.map((genre) => ({ value: genre, label: genre })),
    },
  ];
}

/** Upstream `fetchFilterData`: every work's genres, flattened, without repeats and sorted. */
export function genreList(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    !value.every((entry) => {
      const genres = (entry as { genres?: unknown } | null)?.genres;

      return (
        entry !== null &&
        typeof entry === 'object' &&
        (genres === undefined || genres === null || (Array.isArray(genres) && genres.every((genre) => typeof genre === 'string')))
      );
    })
  ) {
    throw new SourceError('INVALID_RESPONSE', 'ToonLivre genre list changed');
  }

  return [...new Set((value as { genres?: string[] | null }[]).flatMap((entry) => entry.genres ?? []).filter(Boolean))].sort();
}

/** Validates the input and returns the upstream search parameters after `page`, `limit` and `q`, in upstream order. */
export function filterParameters(input: Readonly<Record<string, JsonValue>> = {}, now: number): [string, string][] {
  const { [GENRES]: genres = [], ...rest } = input;
  const values = resolveFilters(staticFilters(now), rest);

  if (!Array.isArray(genres) || !genres.every((genre) => typeof genre === 'string' && genre !== '')) {
    throw new SourceError('INVALID_FILTER', `Invalid setting: ${GENRES}`, { key: GENRES });
  }

  return [
    ['sortBy', values.sortBy as string],
    ['sortOrder', values.sortOrder as string],
    ...(['type', 'status', 'year'] as const).flatMap((key) => (values[key] as string[]).map((value): [string, string] => [key, value])),
    ...(genres as string[]).map((genre): [string, string] => [GENRES, genre]),
  ];
}
