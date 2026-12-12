// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/lycantoons/.../Filters.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: SDK filter definitions with the same values and labels.
import type { FilterDefinition } from '@manga-happiness/extractor-sdk';

/** API tag value and its Portuguese label; labels also name the genres of a work. */
export const tagMapping: ReadonlyArray<readonly [value: string, label: string]> = [
  ['action', 'Ação'],
  ['adventure', 'Aventura'],
  ['comedy', 'Comédia'],
  ['drama', 'Drama'],
  ['fantasy', 'Fantasia'],
  ['horror', 'Terror'],
  ['mystery', 'Mistério'],
  ['romance', 'Romance'],
  ['school_life', 'Vida escolar'],
  ['sci_fi', 'Sci-fi'],
  ['slice_of_life', 'Slice of life'],
  ['sports', 'Esportes'],
  ['supernatural', 'Sobrenatural'],
  ['thriller', 'Thriller'],
  ['tragedy', 'Tragédia'],
];

const choices = (entries: Array<[value: string, label: string]>) => entries.map(([value, label]) => ({ value, label }));

export const filters: FilterDefinition[] = [
  {
    id: 'seriesType',
    label: 'Tipo',
    type: 'select',
    defaultValue: '',
    choices: choices([
      ['', 'Todos'],
      ['MANGA', 'Mangá'],
      ['MANHWA', 'Manhwa'],
      ['MANHUA', 'Manhua'],
      ['COMIC', 'Comic'],
      ['WEBTOON', 'Webtoon'],
    ]),
  },
  {
    id: 'status',
    label: 'Status',
    type: 'select',
    defaultValue: '',
    choices: choices([
      ['', 'Todos'],
      ['ONGOING', 'Em andamento'],
      ['COMPLETED', 'Completo'],
      ['HIATUS', 'Hiato'],
      ['CANCELLED', 'Cancelado'],
    ]),
  },
  {
    id: 'tags',
    label: 'Tags',
    type: 'multi-select',
    defaultValue: [],
    choices: tagMapping.map(([value, label]) => ({ value, label })),
  },
];
