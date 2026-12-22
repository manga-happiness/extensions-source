// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangaplus/build.gradle.kts,
// 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa.
// Changes: one public TypeScript SDK manifest per upstream language with textual identities and provenance.
import type { SourceManifest } from '@manga-happiness/extractor-sdk';
import type { MangaPlusLanguage } from './languages.js';

export type MangaPlusManifest = SourceManifest & { nsfw: boolean };

export function manifestFor(language: MangaPlusLanguage): MangaPlusManifest {
  return {
    id: language.id,
    name: 'MANGA Plus by SHUEISHA',
    language: language.language,
    version: '1.0.2',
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
      revision: '3b0a5e269ddf1284eaf99422f3100951f0aeb9fa',
      path: 'src/all/mangaplus',
      sourceId: language.upstreamSourceId,
      license: 'Apache-2.0',
    },
  };
}
