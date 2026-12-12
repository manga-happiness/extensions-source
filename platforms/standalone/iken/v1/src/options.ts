// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/iken (Iken.kt, Filters.kt), ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: the Kotlin `open` members as one options object of a TypeScript factory, with the English labels of messages_en.
import type { Choice, SourceManifest } from '@manga-happiness/extractor-sdk';

/** Options of an Iken source; each field mirrors an `open` member of the upstream `Iken` class. */
export interface IkenOptions {
  manifest: SourceManifest;
  /** Site origin without a trailing slash, e.g. `https://example.test`. */
  baseUrl: string;
  /** API origin; upstream defaults to `baseUrl` with `https://` replaced by `https://api.`. */
  apiUrl?: string;
  /** Items per page of `api/query` (upstream `perPage`, default 18). */
  perPage?: number;
  /** Order images by the first number of their file name instead of `order` (upstream `sortPagesByFilename`). */
  sortPagesByFilename?: boolean;
  /** Hide novels that `api/query` lists as comics, using the ids of `api/posts` (upstream `hideNovelsListedAsComics`). */
  hideNovelsListedAsComics?: boolean;
  statusFilterKey?: string;
  statusFilterOptions?: Choice[];
  typeFilterKey?: string;
  typeFilterOptions?: Choice[];
  /** Sort keys; the first is the latest order and the second the popular order, as upstream. */
  sortOptions?: Choice[];
  sortFilterKey?: string;
  sortDirectionFilterKey?: string;
  genreFilterKey?: string;
}

export const defaultStatusOptions: Choice[] = [
  { label: 'ALL', value: '' },
  { label: 'Ongoing', value: 'ONGOING' },
  { label: 'Completed', value: 'COMPLETED' },
  { label: 'Canceled', value: 'CANCELLED' },
  { label: 'Dropped', value: 'DROPPED' },
  { label: 'Coming Soon', value: 'COMING_SOON' },
  { label: 'Mass Released', value: 'MASS_RELEASED' },
];

export const defaultTypeOptions: Choice[] = [
  { label: 'ALL', value: '' },
  { label: 'Manga', value: 'MANGA' },
  { label: 'Manhua', value: 'MANHUA' },
  { label: 'Manhwa', value: 'MANHWA' },
  { label: 'Russian', value: 'RUSSIAN' },
  { label: 'Spanish', value: 'SPANISH' },
];

export const defaultSortOptions: Choice[] = [
  { label: 'Latest Update', value: 'lastChapterAddedAt' },
  { label: 'Popularity', value: 'totalViews' },
  { label: 'Date Added', value: 'createdAt' },
  { label: 'Chapter Count', value: 'chaptersCount' },
  { label: 'A-Z', value: 'postTitle' },
];
