// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/en/topmanhuanet and lib-multisrc/madara, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port on the public SDK through the madara platform; the upstream override is the AJAX chapter mode.
import { createMadaraSource } from '@manga-happiness-sources/platform-wordpress-madara-v1';
import type { SourceFactory, SourceManifest } from '@manga-happiness/extractor-sdk';

export const BASE_URL = 'https://topmanhua.net';

/** TopManhua.net: the madara platform with `ChapterMode.MangaAjax` (`/manga/<slug>/ajax/chapters/`). */
export const createTopManhuaNetSource = (manifest: SourceManifest): SourceFactory =>
  createMadaraSource(manifest, {
    baseUrl: BASE_URL,
    language: 'en',
    chapterMode: 'manga-ajax',
  });
