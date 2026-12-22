// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire, 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: one source per upstream language, keyed by textual source ID, published together in one package.
import type { SourceFactory, SourceManifest } from '@manga-happiness/extractor-sdk';
import { mangaFireLanguages, manifestFor } from './manifest.js';
import { createMangaFireSource } from './source.js';

export const sources: Readonly<Record<string, { manifest: SourceManifest; createSource: SourceFactory }>> = Object.fromEntries(
  mangaFireLanguages.map((language) => {
    const manifest = manifestFor(language);

    return [language.id, { manifest, createSource: createMangaFireSource(manifest) }];
  }),
);
