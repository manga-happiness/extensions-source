// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/mangotheme (MangoThemeFilters.kt and MangoTheme.getFilterList),
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: static SDK filter definitions with textual values and query parameters built from resolved filter state.
import type { FilterDefinition, JsonValue } from '@manga-happiness/extractor-sdk';

/** A labelled option of a select filter: `[label, value]`, an empty value meaning "any". */
export type MangoThemeSelectOption = readonly [label: string, value: string];

export interface MangoThemeTagFilterOption {
  name: string;
  id: string;
}

export interface MangoThemeFilterOptions {
  statusOptions: readonly MangoThemeSelectOption[];
  formatOptions: readonly MangoThemeSelectOption[];
  tagOptions: readonly MangoThemeTagFilterOption[];
}

const choices = (options: readonly MangoThemeSelectOption[]) => options.map(([label, value]) => ({ value, label }));

/** Upstream filter list: status, format, minimum chapters and, when the source has any, tags. */
export function mangoThemeFilters(options: MangoThemeFilterOptions): FilterDefinition[] {
  const filters: FilterDefinition[] = [
    { id: 'status', label: 'Status', type: 'select', defaultValue: '', choices: choices(options.statusOptions) },
    { id: 'format', label: 'Formato', type: 'select', defaultValue: '', choices: choices(options.formatOptions) },
    { id: 'minChapters', label: 'Capítulos mínimos', type: 'text', defaultValue: '' },
  ];

  if (options.tagOptions.length) {
    filters.push({
      id: 'tags',
      label: 'Tags',
      type: 'multi-select',
      defaultValue: [],
      choices: options.tagOptions.map((tag) => ({ value: tag.id, label: tag.name })),
    });
  }

  return filters;
}

const INT_MIN = -2147483648;
const INT_MAX = 2147483647;

/** Upstream `MangoThemeUrlQueryFilter.addQueryParameter` of each filter, over resolved filter state. */
export function addMangoThemeFilterQuery(url: URL, state: Readonly<Record<string, JsonValue>>): void {
  const status = state.status;
  const format = state.format;
  const minChapters = typeof state.minChapters === 'string' ? state.minChapters.trim() : '';
  const tags = Array.isArray(state.tags) ? state.tags.filter((tag): tag is string => typeof tag === 'string') : [];

  if (typeof status === 'string' && status) url.searchParams.append('status_id', status);
  if (typeof format === 'string' && format) url.searchParams.append('formato_id', format);

  if (/^[+-]?\d+$/.test(minChapters) && Number(minChapters) >= INT_MIN && Number(minChapters) <= INT_MAX) {
    url.searchParams.append('min_capitulos', minChapters);
  }

  if (tags.length) url.searchParams.append('tag_ids', tags.join(','));
}
