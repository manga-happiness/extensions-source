// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/madara, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port of the madara platform on the public SDK, shared by the sources that use it.
export { createMadaraSource, defaultSelectors } from './source.js';
export type {
  MadaraChapterInput,
  MadaraChapterLoader,
  MadaraChapterMode,
  MadaraChapterRequest,
  MadaraOptions,
  MadaraSelectors,
} from './source.js';
export { madaraIdentity } from './identity.js';
export type { MadaraIdentityOptions } from './identity.js';
export { chapterDateParser } from './dates.js';
export type { MadaraDateLocale } from './dates.js';
export type { MadaraGenre, MadaraLanguage } from './filters.js';
export { mangaStatus } from './status.js';
