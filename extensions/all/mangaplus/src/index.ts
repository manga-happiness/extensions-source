// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangaplus, ef952a64df831c33c29c276d9c283b4cd7633ce1.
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
