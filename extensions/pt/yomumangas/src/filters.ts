// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/yomumangas/.../Filters.kt and YomuMangas.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: SDK filter definitions; genres and tags are dynamic multi-selects of API term IDs.
import { resolveFilters, SourceError } from '@manga-happiness/extractor-sdk';
import type { FilterDefinition, JsonValue } from '@manga-happiness/extractor-sdk';

const select = (id: string, label: string, choices: Array<[label: string, value: string]>): FilterDefinition => ({
  id,
  label,
  type: 'select',
  defaultValue: '',
  choices: choices.map(([choice, value]) => ({ value, label: choice })),
});

/** Fixed filters, in the upstream order: type, status and NSFW. */
export const staticFilters: FilterDefinition[] = [
  select('type', 'Tipo', [
    ['Qualquer', ''],
    ['Mangá', 'MANGA'],
    ['Manhwa', 'MANHWA'],
    ['Manhua', 'MANHUA'],
    ['Novel', 'NOVEL'],
  ]),
  select('status', 'Status', [
    ['Qualquer', ''],
    ['Em andamento', 'ONGOING'],
    ['Completo', 'COMPLETE'],
    ['Hiato', 'HIATUS'],
    ['Cancelado', 'CANCELLED'],
  ]),
  select('nsfw', 'NSFW', [
    ['Qualquer', ''],
    ['Ocultar', 'false'],
    ['Mostrar', 'true'],
  ]),
];

/** Dynamic term filters and the upstream labels. */
export const termFilters = { genres: 'Gêneros', tags: 'Tags' } as const;

export interface SearchFilters {
  type: string;
  status: string;
  nsfw: string;
  genres: string[];
  tags: string[];
}

const termIds = (key: string, value: JsonValue | undefined): string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string' || !/^\d+$/.test(entry))) {
    throw new SourceError('INVALID_FILTER', `Invalid setting: ${key}`, { key });
  }

  return value as string[];
};

/** Validates fixed filters against their choices and term filters as lists of numeric IDs. */
export function searchFilters(input: Readonly<Record<string, JsonValue>> = {}): SearchFilters {
  const { genres, tags, ...fixed } = input;
  const resolved = resolveFilters(staticFilters, fixed);

  return {
    type: String(resolved.type),
    status: String(resolved.status),
    nsfw: String(resolved.nsfw),
    genres: termIds('genres', genres),
    tags: termIds('tags', tags),
  };
}
