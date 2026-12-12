// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/sssscanlator/.../Filters.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: SDK filter definitions with the same query parameters, values and labels.
import type { FilterDefinition } from '@manga-happiness/extractor-sdk';

const choices = (entries: Array<[label: string, value: string]>) => entries.map(([label, value]) => ({ value, label }));

/** Static filters; the first choice of each is the upstream default state. */
export const staticFilters: FilterDefinition[] = [
  {
    id: 'sort',
    label: 'Ordenar por',
    type: 'select',
    defaultValue: 'newest',
    choices: choices([
      ['Mais recentes', 'newest'],
      ['Mais populares', 'popular'],
      ['Melhor nota', 'rating'],
      ['A-Z', 'az'],
    ]),
  },
  {
    id: 'type',
    label: 'Tipo',
    type: 'select',
    defaultValue: '',
    choices: choices([
      ['Todos', ''],
      ['Mangá', 'MANGA'],
      ['Manhwa', 'MANHWA'],
      ['Manhua', 'MANHUA'],
      ['Novel', 'NOVEL'],
      ['Yaoi', 'YAOI'],
      ['Yuri', 'YURI'],
      ['Shoujo', 'SHOUJO'],
      ['English', 'ENGLISH'],
      ['Webtoon', 'WEBTOON'],
      ['Doujinshi', 'DOUJINSHI'],
      ['Hentai', 'HENTAI'],
      ['Pornhwa', 'PORNHWA'],
    ]),
  },
  {
    id: 'status',
    label: 'Status',
    type: 'select',
    defaultValue: '',
    choices: choices([
      ['Todos', ''],
      ['Em lançamento', 'ONGOING'],
      ['Completo', 'COMPLETED'],
      ['Hiato', 'HIATUS'],
      ['Cancelado', 'CANCELED'],
    ]),
  },
];

/** The genre filter, whose choices come from the API (`/genres`). */
export const genreFilter = (genres: string[]): FilterDefinition => ({
  id: 'genre',
  label: 'Gênero',
  type: 'select',
  dynamic: true,
  defaultValue: '',
  choices: [{ value: '', label: 'Todos' }, ...genres.map((genre) => ({ value: genre, label: genre }))],
});

/** Validation of search input: any genre text is accepted, since its choices are loaded lazily. */
export const searchFilters: FilterDefinition[] = [...staticFilters, { id: 'genre', label: 'Gênero', type: 'text', defaultValue: '' }];
