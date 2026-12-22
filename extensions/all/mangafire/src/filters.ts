// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire/.../Filters.kt,
// 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: SDK filter definitions; each tri-state genre group becomes include/exclude multi-selects,
// the content rating default comes from the source preferences, the genre, theme and demographic options
// are a static copy of the site's `/api/v2/filter-options` instead of fetched filter data, and the
// `Filter.Sort` arrow becomes one choice per field and direction.
import type { Choice, FilterDefinition, JsonValue } from '@manga-happiness/extractor-sdk';

export const CONTENT_RATINGS = ['safe', 'suggestive', 'erotica', 'pornographic'] as const;

const capitalized = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const choices = (pairs: ReadonlyArray<readonly [string, string]>): Choice[] => pairs.map(([label, value]) => ({ value, label }));

const TYPES = [
  ['Manga', 'manga'],
  ['Manhwa', 'manhwa'],
  ['Manhua', 'manhua'],
  ['Other', 'other'],
] as const;

const GENRES = [
  ['Action', '1'],
  ['Adult', '268929'],
  ['Adventure', '78'],
  ['Boys Love', '4'],
  ['Comedy', '5'],
  ['Crime', '268921'],
  ['Drama', '6'],
  ['Ecchi', '7'],
  ['Fantasy', '79'],
  ['Girls Love', '9'],
  ['Hentai', '268930'],
  ['Historical', '268922'],
  ['Horror', '530'],
  ['Isekai', '13'],
  ['Magical Girls', '268923'],
  ['Mature', '268931'],
  ['Mecha', '19'],
  ['Medical', '268924'],
  ['Mystery', '22'],
  ['Philosophical', '268925'],
  ['Psychological', '536'],
  ['Romance', '26'],
  ['Sci-Fi', '28'],
  ['Slice of Life', '538'],
  ['Smut', '268932'],
  ['Sports', '34'],
  ['Superhero', '268926'],
  ['Thriller', '38'],
  ['Tragedy', '268927'],
  ['Wuxia', '268928'],
] as const;

const THEMES = [
  ['Aliens', '268933'],
  ['Animals', '268934'],
  ['Cooking', '268935'],
  ['Crossdressing', '268936'],
  ['Delinquents', '268937'],
  ['Demons', '268938'],
  ['Genderswap', '268939'],
  ['Ghosts', '268940'],
  ['Gyaru', '268941'],
  ['Harem', '268942'],
  ['Incest', '268943'],
  ['Loli', '268944'],
  ['Mafia', '268945'],
  ['Magic', '268946'],
  ['Martial Arts', '268947'],
  ['Military', '268948'],
  ['Monster Girls', '268949'],
  ['Monsters', '268950'],
  ['Music', '268951'],
  ['Ninja', '268952'],
  ['Office Workers', '268953'],
  ['Police', '268954'],
  ['Post-Apocalyptic', '268955'],
  ['Reincarnation', '268956'],
  ['Reverse Harem', '268957'],
  ['Samurai', '268958'],
  ['School Life', '268959'],
  ['Shota', '268960'],
  ['Supernatural', '268961'],
  ['Survival', '268962'],
  ['Time Travel', '268963'],
  ['Traditional Games', '268964'],
  ['Vampires', '268965'],
  ['Video Games', '268966'],
  ['Villainess', '268967'],
  ['Virtual Reality', '268968'],
  ['Zombies', '268969'],
] as const;

const DEMOGRAPHICS = [
  ['Josei', '268919'],
  ['Kodomo', '340652'],
  ['Seinen', '268920'],
  ['Shoujo', '268917'],
  ['Shounen', '268918'],
] as const;

const STATUSES = [
  ['Releasing', 'releasing'],
  ['Finished', 'finished'],
  ['On Hiatus', 'on_hiatus'],
  ['Discontinued', 'discontinued'],
  ['Not Yet Released', 'not_yet_released'],
] as const;

/** Upstream `SortFilter` fields, each offered in both directions as the `Filter.Sort` arrow. */
const SORT_FIELDS = [
  ['Latest update', 'chapter_updated_at'],
  ['Best match', 'relevance'],
  ['Recently added', 'created_at'],
  ['Title', 'title'],
  ['Year', 'year'],
  ['Rating', 'score'],
  ['Views 7 days', 'views_7d'],
  ['Views 30 days', 'views_30d'],
  ['Views all time', 'views_total'],
  ['Follows', 'follows_total'],
  ['Trending', 'trending'],
  ['Rank', 'rank'],
] as const;

const SORTS = SORT_FIELDS.flatMap(([label, field]) => [
  [`${label} (descending)`, `${field}:desc`],
  [`${label} (ascending)`, `${field}:asc`],
]) as ReadonlyArray<readonly [string, string]>;

/** `getFilterList`, in upstream order; the content rating starts from the preferred ratings. */
export function filterDefinitions(contentRating: readonly string[]): FilterDefinition[] {
  return [
    {
      id: 'contentRating',
      label: 'Content Rating',
      type: 'multi-select',
      defaultValue: [...contentRating],
      choices: CONTENT_RATINGS.map((value) => ({ value, label: capitalized(value) })),
    },
    { id: 'types', label: 'Type', type: 'multi-select', defaultValue: [], choices: choices(TYPES) },
    {
      id: 'genreMode',
      label: 'Genre and theme match mode',
      type: 'select',
      defaultValue: 'and',
      choices: [
        { value: 'and', label: 'AND' },
        { value: 'or', label: 'OR' },
      ],
    },
    { id: 'genresIncluded', label: 'Genres (include)', type: 'multi-select', defaultValue: [], choices: choices(GENRES) },
    { id: 'genresExcluded', label: 'Genres (exclude)', type: 'multi-select', defaultValue: [], choices: choices(GENRES) },
    { id: 'themes', label: 'Themes', type: 'multi-select', defaultValue: [], choices: choices(THEMES) },
    { id: 'demographics', label: 'Demographics', type: 'multi-select', defaultValue: [], choices: choices(DEMOGRAPHICS) },
    { id: 'statuses', label: 'Status', type: 'multi-select', defaultValue: [], choices: choices(STATUSES) },
    { id: 'author', label: 'Author / Artist', type: 'text', defaultValue: '' },
    { id: 'yearFrom', label: 'Release year (From)', type: 'text', defaultValue: '' },
    { id: 'yearTo', label: 'Release year (To)', type: 'text', defaultValue: '' },
    { id: 'minChapters', label: 'Minimum chapters', type: 'text', defaultValue: '' },
    { id: 'sort', label: 'Sort by', type: 'select', defaultValue: 'relevance:desc', choices: choices(SORTS) },
  ];
}

const strings = (value: JsonValue | undefined): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
/** Selected values in option order, as a checkbox group reports them. */
const selected = (value: JsonValue | undefined, options: ReadonlyArray<readonly [string, string]>): string[] => {
  const chosen = new Set(strings(value));

  return options.map(([, option]) => option).filter((option) => chosen.has(option));
};
const text = (value: JsonValue | undefined): string => (typeof value === 'string' ? value : '');

/** Kotlin `String.toIntOrNull()`: an optional sign and decimal digits within the 32-bit range. */
export function toIntOrNull(value: string): number | null {
  if (!/^[+-]?\d+$/.test(value)) return null;
  const number = Number(value);

  return Number.isSafeInteger(number) && number >= -2147483648 && number <= 2147483647 ? number : null;
}

/** The query parameters every `UriFilter` adds, in upstream order, from resolved filter values. */
export function filterParams(filters: Readonly<Record<string, JsonValue>>): Array<[string, string]> {
  const params: Array<[string, string]> = [];
  const add = (key: string, value: string) => params.push([key, value]);
  const mode = text(filters.genreMode) === 'or' ? 'or' : 'and';

  for (const value of selected(
    filters.contentRating,
    CONTENT_RATINGS.map((rating) => [rating, rating]),
  )) {
    add('content_ratings[]', value);
  }

  for (const value of selected(filters.types, TYPES)) add('types[]', value);

  add('genres_mode', mode);
  add('theme_mode', mode);

  const included = new Set(strings(filters.genresIncluded));
  const excluded = new Set(strings(filters.genresExcluded));

  // One tri-state per genre: a genre in both lists counts as included, as a tri-state cannot hold both.
  for (const [, value] of GENRES) {
    if (included.has(value)) add('genres_in[]', value);
    else if (excluded.has(value)) add('genres_ex[]', value);
  }

  for (const value of selected(filters.themes, THEMES)) add('theme_ids[]', value);

  for (const value of selected(filters.demographics, DEMOGRAPHICS)) add('demographics[]', value);

  for (const value of selected(filters.statuses, STATUSES)) add('statuses[]', value);

  const yearFrom = toIntOrNull(text(filters.yearFrom));
  const yearTo = toIntOrNull(text(filters.yearTo));
  const minChapters = toIntOrNull(text(filters.minChapters));

  if (yearFrom !== null) add('year_from', String(yearFrom));
  if (yearTo !== null) add('year_to', String(yearTo));
  if (minChapters !== null && minChapters > 0) add('min_chap', String(minChapters));

  const sort = SORTS.find(([, value]) => value === text(filters.sort))?.[1] ?? 'relevance:desc';
  const [field, direction] = sort.split(':') as [string, string];
  // Rank 1 is the best, so the descending choice lists it first.
  const ascending = (direction === 'asc') !== (field === 'rank');

  add(`order[${field}]`, ascending ? 'asc' : 'desc');

  return params;
}
