// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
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
