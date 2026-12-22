// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire, 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: one SDK manifest per upstream language with textual identities, provenance and truthful
// capabilities; `nsfw` follows the upstream `ContentWarning.MIXED` (published as NSFW); `browserAutomation` stands
// for the upstream WebView that reads the site's keys.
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
    version: '1.2.0',
    manifestVersion: 1,
    // Automatic browser tasks, which read the site's current signing keys, exist from SDK 1.2.0.
    minimumSdk: '1.2.0',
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
      browserAutomation: true,
    },
    upstream: {
      repository: 'https://github.com/keiyoushi/extensions-source',
      revision: '3b0a5e269ddf1284eaf99422f3100951f0aeb9fa',
      path: 'src/all/mangafire',
      sourceId: language.sourceId,
      license: 'Apache-2.0',
    },
  };
}
