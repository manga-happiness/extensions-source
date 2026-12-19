// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire, 8f3b1eaca08074f3f7d10cc036d6a4339461ee6f; Keiyoushi/Tachiyomi contributors.
// Changes: one SDK manifest per upstream language with textual identities, provenance and truthful
// capabilities; `nsfw` follows the upstream `ContentWarning.MIXED` (published as NSFW).
import type { SourceManifest } from '@manga-happiness/extractor-sdk';

export interface MangaFireLanguage {
  id: string;
  language: string;
  sourceId: string;
}

export const mangaFireLanguages: readonly MangaFireLanguage[] = [
  { id: 'en.mangafire', language: 'en', sourceId: '6084907896154116083' },
  { id: 'es.mangafire', language: 'es', sourceId: '8098539940032331958' },
  { id: 'es-419.mangafire', language: 'es-419', sourceId: '3849324770075062403' },
  { id: 'fr.mangafire', language: 'fr', sourceId: '6228021941803932286' },
  { id: 'ja.mangafire', language: 'ja', sourceId: '524110931382140732' },
  { id: 'pt.mangafire', language: 'pt', sourceId: '758400875161895515' },
  { id: 'pt-br.mangafire', language: 'pt-BR', sourceId: '7842137233968841729' },
];

export function manifestFor(language: MangaFireLanguage): SourceManifest {
  return {
    id: language.id,
    name: 'MangaFire',
    language: language.language,
    version: '1.1.1',
    manifestVersion: 1,
    nsfw: true,
    entrypoint: 'index.mjs',
    capabilities: {
      popular: true,
      latestUpdates: true,
      filters: true,
      dynamicFilters: false,
      preferences: true,
      browserVerification: true,
      imageUrlResolution: false,
      upstreamIdentity: 'offline',
    },
    upstream: {
      repository: 'https://github.com/keiyoushi/extensions-source',
      revision: '8f3b1eaca08074f3f7d10cc036d6a4339461ee6f',
      path: 'src/all/mangafire',
      sourceId: language.sourceId,
      license: 'Apache-2.0',
    },
  };
}
