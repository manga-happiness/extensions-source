// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/en/asurascans (Filters.kt and getFilterList of AsuraScans.kt),
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: SDK filter definitions and validation; the creator choices list artists then authors (upstream listed
// the artists twice while sending authors for the second half) after an "All" choice (blank upstream), and the minimum
// chapter count must be a number.
import { resolveFilters, SourceError } from '@manga-happiness/extractor-sdk';
import type { FilterDefinition, JsonValue } from '@manga-happiness/extractor-sdk';
import type { CreatorsDto, GenreDto } from './dto.js';

export const GENRES = 'genres';
export const CREATOR = 'creator';

export const staticFilters: FilterDefinition[] = [
  {
    id: 'sort',
    label: 'Sort By',
    type: 'sort',
    defaultValue: { key: 'latest', direction: 'desc' },
    choices: [
      { value: 'latest', label: 'Latest Update' },
      { value: 'popular', label: 'Popular' },
      { value: 'rating', label: 'Rating' },
      { value: 'title', label: 'A-Z' },
      { value: 'update', label: 'Newest' },
    ],
  },
  {
    id: 'status',
    label: 'Status',
    type: 'select',
    defaultValue: '',
    choices: [
      { value: '', label: 'All' },
      { value: 'ongoing', label: 'Ongoing' },
      { value: 'completed', label: 'Completed' },
      { value: 'hiatus', label: 'Hiatus' },
      { value: 'dropped', label: 'Dropped' },
      { value: 'axed', label: 'Axed' },
    ],
  },
  {
    id: 'type',
    label: 'Type',
    type: 'select',
    defaultValue: '',
    choices: [
      { value: '', label: 'All' },
      { value: 'manhwa', label: 'Manhwa' },
      { value: 'manhua', label: 'Manhua' },
      { value: 'manga', label: 'Mangatoon' },
    ],
  },
  { id: 'minChapters', label: 'Min Chapters', type: 'text', defaultValue: '' },
];

/** Upstream order: sort, status, type, then the fetched genres and creators, then the minimum chapter count. */
export function filterDefinitions(genres: GenreDto[], creators: CreatorsDto): FilterDefinition[] {
  const [sort, status, type, minChapters] = structuredClone(staticFilters);

  return [
    sort!,
    status!,
    type!,
    {
      id: GENRES,
      label: 'Genres',
      type: 'multi-select',
      dynamic: true,
      defaultValue: [],
      choices: genres.map((genre) => ({ value: genre.slug, label: genre.name })),
    },
    {
      id: CREATOR,
      label: 'Creators',
      type: 'select',
      dynamic: true,
      defaultValue: '',
      choices: [
        { value: '', label: 'All' },
        ...creators.artists.map((name) => ({ value: `artist:${name}`, label: name })),
        ...creators.authors.map((name) => ({ value: `author:${name}`, label: name })),
      ],
    },
    minChapters!,
  ];
}

/** Validates the input and returns the upstream query parameters in the order upstream adds them. */
export function filterParameters(input: Readonly<Record<string, JsonValue>> = {}): [string, string][] {
  const { [GENRES]: genres = [], [CREATOR]: creator = '', ...rest } = input;
  const values = resolveFilters(staticFilters, rest);
  const sort = values.sort as { key: string; direction: string };
  const parameters: [string, string][] = [
    ['sort', sort.key],
    ['order', sort.direction],
  ];

  if (values.status) parameters.push(['status', String(values.status)]);
  if (values.type) parameters.push(['type', String(values.type)]);

  if (!Array.isArray(genres) || !genres.every((genre) => typeof genre === 'string' && genre !== '' && !genre.includes(','))) {
    throw new SourceError('INVALID_FILTER', `Invalid setting: ${GENRES}`, { key: GENRES });
  }

  if (genres.length) parameters.push(['genres', genres.join(',')]);
  const person = typeof creator === 'string' ? /^(artist|author):(.+)$/s.exec(creator) : null;

  if (typeof creator !== 'string' || (creator !== '' && !person)) {
    throw new SourceError('INVALID_FILTER', `Invalid setting: ${CREATOR}`, { key: CREATOR });
  }

  if (person) parameters.push([person[1]!, person[2]!]);
  const minimum = String(values.minChapters).trim();

  if (minimum && !/^\d+$/.test(minimum)) {
    throw new SourceError('INVALID_FILTER', 'Invalid setting: minChapters', { key: 'minChapters' });
  }

  if (minimum) parameters.push(['min_chapters', minimum]);

  return parameters;
}
