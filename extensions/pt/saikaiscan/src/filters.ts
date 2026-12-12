// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/saikaiscan/.../Filters.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: SDK filter definitions; genres are a dynamic multi-select of API genre IDs.
import { resolveFilters, SourceError } from '@manga-happiness/extractor-sdk';
import type { FilterDefinition, JsonValue } from '@manga-happiness/extractor-sdk';

const choices = (values: Array<[label: string, value: string]>) => values.map(([label, value]) => ({ value, label }));

/** Fixed filters in the upstream order; "Todas"/"Todos" (ID 0) sends nothing. */
export const staticFilters: FilterDefinition[] = [
  {
    id: 'country',
    label: 'Nacionalidade',
    type: 'select',
    defaultValue: '',
    choices: choices([
      ['Todas', ''],
      ['Brasil', '32'],
      ['China', '45'],
      ['Coréia do Sul', '115'],
      ['Espanha', '199'],
      ['Estados Unidos da América', '1'],
      ['Japão', '109'],
      ['Portugal', '173'],
    ]),
  },
  {
    id: 'status',
    label: 'Status',
    type: 'select',
    defaultValue: '',
    choices: choices([
      ['Todos', ''],
      ['Cancelado', '5'],
      ['Concluído', '1'],
      ['Dropado', '6'],
      ['Em Andamento', '2'],
      ['Hiato', '4'],
      ['Pausado', '3'],
    ]),
  },
  {
    id: 'sort',
    label: 'Ordenar por',
    type: 'sort',
    // Upstream default: "Visualizações", descending.
    defaultValue: { key: 'pageviews', direction: 'desc' },
    choices: choices([
      ['Título', 'title'],
      ['Quantidade de capítulos', 'releases_count'],
      ['Visualizações', 'pageviews'],
      ['Data de criação', 'created_at'],
    ]),
  },
];

export const GENRE_LABEL = 'Gêneros';

export interface SearchFilters {
  country: string;
  status: string;
  sort: { key: string; direction: string };
  genres: string[];
}

/** Validates fixed filters against their choices and genres as a list of numeric IDs. */
export function searchFilters(input: Readonly<Record<string, JsonValue>> = {}): SearchFilters {
  const { genres, ...fixed } = input;
  const resolved = resolveFilters(staticFilters, fixed);

  if (genres !== undefined && (!Array.isArray(genres) || genres.some((entry) => typeof entry !== 'string' || !/^\d+$/.test(entry)))) {
    throw new SourceError('INVALID_FILTER', 'Invalid setting: genres', { key: 'genres' });
  }

  const sort = resolved.sort as { key: string; direction: string };

  return {
    country: String(resolved.country),
    status: String(resolved.status),
    sort: { key: sort.key, direction: sort.direction },
    genres: (genres as string[] | undefined) ?? [],
  };
}
