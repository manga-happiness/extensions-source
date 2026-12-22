// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/iken (Iken.kt, Filters.kt), 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: SDK filter definitions; the sort key and direction selects become one SDK `sort` filter, genres one multi-select.
import { resolveFilters, SourceError } from '@manga-happiness/extractor-sdk';
import type { Choice, FilterDefinition, JsonValue } from '@manga-happiness/extractor-sdk';

export interface IkenFilterSettings {
  statusFilterKey: string;
  statusFilterOptions: Choice[];
  typeFilterKey: string;
  typeFilterOptions: Choice[];
  sortOptions: Choice[];
  sortFilterKey: string;
  sortDirectionFilterKey: string;
  genreFilterKey: string;
}

export const GENRES_FILTER = 'genres';

/** Filters without the dynamic genres; upstream drops a select without options. */
export function staticFilters(settings: IkenFilterSettings): FilterDefinition[] {
  const filters: FilterDefinition[] = [];
  const first = (choices: Choice[]) => choices[0]?.value ?? '';

  if (settings.statusFilterOptions.length) {
    filters.push({
      id: 'status',
      label: 'Status',
      type: 'select',
      defaultValue: first(settings.statusFilterOptions),
      choices: settings.statusFilterOptions.map((choice) => ({ ...choice })),
    });
  }

  if (settings.typeFilterOptions.length) {
    filters.push({
      id: 'type',
      label: 'Type',
      type: 'select',
      defaultValue: first(settings.typeFilterOptions),
      choices: settings.typeFilterOptions.map((choice) => ({ ...choice })),
    });
  }

  if (settings.sortOptions.length) {
    filters.push({
      id: 'sort',
      label: 'Sort',
      type: 'sort',
      defaultValue: { key: first(settings.sortOptions), direction: 'desc' },
      choices: settings.sortOptions.map((choice) => ({ ...choice })),
    });
  }

  return filters;
}

export function genreFilter(genres: Choice[]): FilterDefinition[] {
  return genres.length
    ? [
        {
          id: GENRES_FILTER,
          label: 'Genres',
          type: 'multi-select',
          dynamic: true,
          defaultValue: [],
          choices: genres.map((genre) => ({ ...genre })),
        },
      ]
    : [];
}

/**
 * Query parameters of a search, in the upstream order: status, type, sort key, sort direction and the checked genres
 * joined by commas. Every select adds its parameter, the empty "ALL" value included, as upstream does.
 */
export function searchParameters(settings: IkenFilterSettings, input: Readonly<Record<string, JsonValue>> = {}): Array<[string, string]> {
  const { [GENRES_FILTER]: genres = [], ...rest } = input;
  const definitions = staticFilters(settings);
  const resolved = resolveFilters(definitions, rest);
  const parameters: Array<[string, string]> = [];

  if (!Array.isArray(genres) || !genres.every((genre) => typeof genre === 'string' && /^\d+$/.test(genre))) {
    throw new SourceError('INVALID_FILTER', `Invalid setting: ${GENRES_FILTER}`, { key: GENRES_FILTER });
  }

  if ('status' in resolved) parameters.push([settings.statusFilterKey, String(resolved.status)]);
  if ('type' in resolved) parameters.push([settings.typeFilterKey, String(resolved.type)]);

  if ('sort' in resolved) {
    const sort = resolved.sort as { key: string; direction: string };

    parameters.push([settings.sortFilterKey, sort.key], [settings.sortDirectionFilterKey, sort.direction]);
  }

  if (genres.length) parameters.push([settings.genreFilterKey, genres.join(',')]);

  return parameters;
}
