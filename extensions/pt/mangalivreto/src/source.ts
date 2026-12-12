// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/mangalivreto and lib-multisrc/madara, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port on the public SDK through the madara platform with the upstream overrides (Portuguese
// chapter dates, chapter list and date selectors, two requests per second).
import { createMadaraSource } from '@manga-happiness-sources/platform-wordpress-madara-v1';
import type { SourceFactory, SourceManifest } from '@manga-happiness/extractor-sdk';

export const BASE_URL = 'https://mangalivre.to';

/** Manga Livre.to: the madara platform with chapters on the work page. */
export const createMangaLivreToSource = (manifest: SourceManifest): SourceFactory =>
  createMadaraSource(manifest, {
    baseUrl: BASE_URL,
    language: 'pt-BR',
    chapterDateFormat: "dd 'de' MMMM 'de' yyyy",
    chapterDateLocale: 'pt',
    requestsPerSecond: 2,
    selectors: {
      chapterList: '.listing-chapters-wrap .chapter-box',
      chapterDate: '.chapter-date',
    },
  });
