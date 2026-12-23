// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/madara (Madara.getFilterList/addFilters, Filters.kt and
// assets/i18n), f8f1cfa97451f0920ede37d9c9e092fc859abe65, with the status and adult content queries of
// e251d16956bc8dd6bedddec7ed1e9dace6411509; Keiyoushi/Tachiyomi contributors.
// Changes: SDK filter definitions with stable values, labels for the platform's languages and the WP Manga form fields.
import { resolveFilters, SourceError } from '@manga-happiness/extractor-sdk';
import type { FilterDefinition, JsonValue } from '@manga-happiness/extractor-sdk';

export type MadaraLanguage = 'en' | 'pt-BR';

/** A genre route of the platform's archive (`/<genreDirectory>/<slug>/`). */
export interface MadaraGenre {
  name: string;
  slug: string;
}

const LABELS = {
  en: {
    author: 'Author',
    artist: 'Artist',
    year: 'Year of Released',
    status: 'Status',
    completed: 'Completed',
    ongoing: 'Ongoing',
    canceled: 'Canceled',
    onHold: 'On Hold',
    upcoming: 'Upcoming',
    orderBy: 'Order By',
    relevance: 'Relevance',
    latest: 'Latest',
    az: 'A-Z',
    rating: 'Rating',
    trending: 'Trending',
    views: 'Most Views',
    new: 'New',
    adult: 'Adult Content',
    all: 'All',
    none: 'None',
    only: 'Only',
    condition: 'Genre condition',
    or: 'OR',
    and: 'AND',
    genres: 'Genres',
  },
  'pt-BR': {
    author: 'Autor',
    artist: 'Artista',
    year: 'Ano de lançamento',
    status: 'Estado',
    completed: 'Completo',
    ongoing: 'Em andamento',
    canceled: 'Cancelado',
    onHold: 'Pausado',
    upcoming: 'Em breve',
    orderBy: 'Ordenar por',
    relevance: 'Relevância',
    latest: 'Recentes',
    // The upstream pt-BR catalogue has no A-Z label and falls back to English.
    az: 'A-Z',
    rating: 'Avaliação',
    trending: 'Tendência',
    views: 'Visualizações',
    new: 'Novos',
    adult: 'Conteúdo adulto',
    all: 'Indiferente',
    none: 'Nenhum',
    only: 'Somente',
    condition: 'Operador dos gêneros',
    or: 'OU',
    and: 'E',
    genres: 'Gêneros',
  },
} satisfies Record<MadaraLanguage, Record<string, string>>;

const TEXT_TAXONOMIES = [
  ['author', 'wp-manga-author'],
  ['artist', 'wp-manga-artist'],
  ['year', 'wp-manga-release'],
] as const;

/** Static filters of the platform, in the upstream order; the genre filters follow when the site lists genres. */
export function staticFilters(language: MadaraLanguage): FilterDefinition[] {
  const label = LABELS[language];

  return [
    { id: 'author', label: label.author, type: 'text', defaultValue: '' },
    { id: 'artist', label: label.artist, type: 'text', defaultValue: '' },
    { id: 'year', label: label.year, type: 'text', defaultValue: '' },
    {
      id: 'status',
      label: label.status,
      type: 'multi-select',
      defaultValue: [],
      choices: [
        { value: 'end', label: label.completed },
        { value: 'on-going', label: label.ongoing },
        { value: 'canceled', label: label.canceled },
        { value: 'on-hold', label: label.onHold },
        { value: 'upcoming', label: label.upcoming },
      ],
    },
    {
      id: 'orderBy',
      label: label.orderBy,
      type: 'select',
      defaultValue: '',
      choices: [
        { value: '', label: label.relevance },
        { value: 'latest', label: label.latest },
        { value: 'alphabet', label: label.az },
        { value: 'rating', label: label.rating },
        { value: 'trending', label: label.trending },
        { value: 'views', label: label.views },
        { value: 'new-manga', label: label.new },
      ],
    },
    {
      id: 'adult',
      label: label.adult,
      type: 'select',
      defaultValue: '',
      choices: [
        { value: '', label: label.all },
        { value: 'none', label: label.none },
        { value: 'only', label: label.only },
      ],
    },
  ];
}

export function genreFilters(language: MadaraLanguage, genres: MadaraGenre[]): FilterDefinition[] {
  if (!genres.length) return [];
  const label = LABELS[language];

  return [
    {
      id: 'genreCondition',
      label: label.condition,
      type: 'select',
      defaultValue: '',
      choices: [
        { value: '', label: label.or },
        { value: 'and', label: label.and },
      ],
    },
    {
      id: 'genres',
      label: label.genres,
      type: 'multi-select',
      dynamic: true,
      defaultValue: [],
      choices: genres.map((genre) => ({ value: genre.slug, label: genre.name })),
    },
  ];
}

const GENRE_SLUG = /^[^\s/?#&=[\]]+$/;

/** Validated search filters. Genre slugs are checked by form; their list is only known after fetching the site. */
export function searchFilters(language: MadaraLanguage, input: Record<string, JsonValue> = {}) {
  const { genres = [], genreCondition = '', ...rest } = input;

  if (!Array.isArray(genres) || !genres.every((slug): slug is string => typeof slug === 'string' && GENRE_SLUG.test(slug))) {
    throw new SourceError('INVALID_FILTER', 'Invalid setting: genres', { key: 'genres' });
  }

  if (genreCondition !== '' && genreCondition !== 'and') {
    throw new SourceError('INVALID_FILTER', 'Invalid setting: genreCondition', { key: 'genreCondition' });
  }

  const resolved = resolveFilters(staticFilters(language), rest);

  return {
    texts: TEXT_TAXONOMIES.map(([id, taxonomy]) => [taxonomy, String(resolved[id] ?? '')] as const),
    status: resolved.status as string[],
    orderBy: String(resolved.orderBy ?? ''),
    adult: String(resolved.adult ?? ''),
    genreCondition,
    genres: [...new Set(genres)],
  };
}

export type MadaraSearchFilters = ReturnType<typeof searchFilters>;

const sort = (body: URLSearchParams, key: string) => {
  body.append('vars[orderby]', 'meta_value_num');
  body.append('vars[meta_key]', key);
  body.append('vars[order]', 'DESC');
};

/** Popular and latest sorts of the browse modes. */
export const browseSort = sort;

/** Appends the WP Manga query of the search filters, in the upstream filter order. */
export function appendFilters(body: URLSearchParams, filters: MadaraSearchFilters): void {
  let taxonomy = 0;

  for (const [name, value] of filters.texts) {
    if (!value.trim()) continue;
    body.append(`vars[tax_query][${taxonomy}][taxonomy]`, name);
    body.append(`vars[tax_query][${taxonomy}][field]`, 'name');
    body.append(`vars[tax_query][${taxonomy}][terms]`, value);
    taxonomy++;
  }

  if (filters.status.length) {
    body.append('vars[meta_query][status][key]', '_wp_manga_status');
    body.append('vars[meta_query][status][compare]', 'IN');
    filters.status.forEach((state, index) => body.append(`vars[meta_query][status][value][${index}]`, state));
  }

  switch (filters.orderBy) {
    case 'latest':
      sort(body, '_latest_update');
      break;
    case 'alphabet':
      body.append('vars[orderby]', 'post_title');
      body.append('vars[order]', 'ASC');
      break;
    case 'rating':
      body.append('vars[meta_query][query_average_reviews][key]', '_manga_avarage_reviews');
      body.append('vars[meta_query][query_average_reviews][compare]', 'EXISTS');
      body.append('vars[meta_query][query_total_reviews][key]', '_manga_total_votes');
      body.append('vars[meta_query][query_total_reviews][compare]', 'EXISTS');
      body.append('vars[orderby][query_average_reviews]', 'DESC');
      body.append('vars[orderby][query_total_reviews]', 'DESC');
      break;
    case 'trending':
      sort(body, '_wp_manga_week_views_value');
      break;
    case 'views':
      sort(body, '_wp_manga_views');
      break;
    case 'new-manga':
      body.append('vars[orderby]', 'date');
      body.append('vars[order]', 'DESC');
      break;
  }

  // `manga_adult_content` is a list holding "yes" on adult works, and empty or missing on the others.
  if (filters.adult === 'none') {
    body.append('vars[meta_query][adult][relation]', 'OR');
    body.append('vars[meta_query][adult][0][key]', 'manga_adult_content');
    body.append('vars[meta_query][adult][0][compare]', 'NOT EXISTS');
    body.append('vars[meta_query][adult][1][key]', 'manga_adult_content');
    body.append('vars[meta_query][adult][1][value]', 'yes');
    body.append('vars[meta_query][adult][1][compare]', 'NOT LIKE');
  } else if (filters.adult === 'only') {
    body.append('vars[meta_query][adult][key]', 'manga_adult_content');
    body.append('vars[meta_query][adult][value]', 'yes');
    body.append('vars[meta_query][adult][compare]', 'LIKE');
  }

  if (filters.genreCondition === 'and' && filters.genres.length) body.append(`vars[tax_query][${taxonomy}][operator]`, 'AND');

  if (filters.genres.length) {
    body.append(`vars[tax_query][${taxonomy}][taxonomy]`, 'wp-manga-genre');
    body.append(`vars[tax_query][${taxonomy}][field]`, 'slug');
    filters.genres.forEach((slug, index) => body.append(`vars[tax_query][${taxonomy}][terms][${index}]`, slug));
  }
}
