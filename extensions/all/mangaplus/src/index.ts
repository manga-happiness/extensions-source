// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangaplus, 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa.
// Changes: one source per upstream language, keyed by textual source ID, published together in one package.
import type { SourceFactory } from '@manga-happiness/extractor-sdk';
import { mangaPlusLanguages } from './languages.js';
import { manifestFor } from './manifest.js';
import type { MangaPlusManifest } from './manifest.js';
import { createMangaPlusSource } from './source.js';

export { mangaPlusLanguages } from './languages.js';
export { createMangaPlusSource } from './source.js';

/** Every language is published in one shared package, which exports this record: `{ manifest, createSource }` per source ID. */
export const sources: Readonly<Record<string, { manifest: MangaPlusManifest; createSource: SourceFactory }>> = Object.fromEntries(
  mangaPlusLanguages.map((language) => [language.id, { manifest: manifestFor(language), createSource: createMangaPlusSource(language) }]),
);
