// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/remangas/.../Filters.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: SDK filter definitions with the same query parameters, values and labels.
import type { FilterDefinition } from '@manga-happiness/extractor-sdk';

const select = (id: string, label: string, entries: Array<[label: string, value: string]>): FilterDefinition => ({
  id,
  label,
  type: 'select',
  defaultValue: entries[0]![1],
  choices: entries.map(([text, value]) => ({ value, label: text })),
});

/** Static filters in upstream order; each id is its query parameter and the first choice its default. */
export const staticFilters: FilterDefinition[] = [
  select('sort', 'Ordenar por', [
    ['Populares', 'popular'],
    ['Atualizados recentemente', 'latest'],
    ['Adicionados recentemente', 'newest'],
    ['Melhor avaliados', 'rating'],
    ['Mais seguidos', 'followers'],
    ['Mais vistos', 'views'],
  ]),
  select('type', 'Tipo', [
    ['Todos', ''],
    ['Mangá', 'manga'],
    ['Manhwa', 'manhwa'],
    ['Manhua', 'manhua'],
    ['Webtoon', 'webtoon'],
    ['Pornhwa', 'pornhwa'],
    ['Novel', 'novel'],
  ]),
  select('status', 'Status', [
    ['Todos', ''],
    ['Em andamento', 'ongoing'],
    ['Completo', 'completed'],
    ['Hiato', 'hiatus'],
    ['Cancelado', 'cancelled'],
  ]),
  select('demographic', 'Demografia', [
    ['Todas', ''],
    ['Shounen', 'shounen'],
    ['Seinen', 'seinen'],
    ['Shoujo', 'shoujo'],
    ['Josei', 'josei'],
  ]),
  select('adult', 'Conteúdo', [
    ['Todos', ''],
    ['Sem conteúdo adulto', 'false'],
    ['Apenas conteúdo adulto', 'true'],
  ]),
];

/** The genre filter, whose choices come from the API (`/genres`). */
export const genreFilter = (genres: Array<{ name: string; slug: string }>): FilterDefinition => ({
  ...select('genre', 'Gênero', [['Todos', ''], ...genres.map((genre): [string, string] => [genre.name, genre.slug])]),
  dynamic: true,
});

/** Validation of search input: any genre text is accepted, since its choices are loaded lazily. */
export const searchFilters: FilterDefinition[] = [...staticFilters, { id: 'genre', label: 'Gênero', type: 'text', defaultValue: '' }];
