// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangaplus/build.gradle.kts,
// ef952a64df831c33c29c276d9c283b4cd7633ce1.
// Changes: one public TypeScript SDK manifest per upstream language with textual identities and provenance.
import type { SourceManifest } from '@manga-happiness/extractor-sdk';
import type { MangaPlusLanguage } from './languages.js';

export type MangaPlusManifest = SourceManifest & { nsfw: boolean };

export function manifestFor(language: MangaPlusLanguage): MangaPlusManifest {
  return {
    id: language.id,
    name: 'MANGA Plus by SHUEISHA',
    language: language.language,
    version: '1.0.1',
    manifestVersion: 1,
    nsfw: false,
    entrypoint: 'index.mjs',
    capabilities: {
      popular: true,
      latestUpdates: true,
      filters: true,
      dynamicFilters: true,
      preferences: true,
      browserVerification: false,
      imageUrlResolution: false,
      upstreamIdentity: 'offline',
    },
    upstream: {
      repository: 'https://github.com/keiyoushi/extensions-source',
      revision: 'ef952a64df831c33c29c276d9c283b4cd7633ce1',
      path: 'src/all/mangaplus',
      sourceId: language.upstreamSourceId,
      license: 'Apache-2.0',
    },
  };
}
