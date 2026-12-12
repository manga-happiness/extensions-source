// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/madara, 755aba3059995425eeab7353ea83990c944e5032; Keiyoushi/Tachiyomi contributors.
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
export { chapterDateParser, monthDayDateParser, placeDatesInYears } from './dates.js';
export type { MadaraDateLocale } from './dates.js';
export type { MadaraGenre, MadaraLanguage } from './filters.js';
export { mangaStatus } from './status.js';
export { withoutWordPressSize } from './thumbnails.js';
