// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/mangaonline, 8ca05b73ada878e8619bd9ed342171bffda107f4; Keiyoushi/Tachiyomi contributors.
// Changes: public TypeScript SDK manifest with textual identities, provenance and the offline upstream identity.
import type { SourceManifest } from '@manga-happiness/extractor-sdk';

export const manifest: SourceManifest & { acceptedUpstreamSourceIds: string[] } = {
  id: 'pt.mangaonline',
  name: 'Manga Online',
  language: 'pt-BR',
  version: '1.1.0',
  manifestVersion: 1,
  entrypoint: 'index.mjs',
  capabilities: {
    popular: true,
    latestUpdates: false,
    filters: false,
    dynamicFilters: false,
    preferences: false,
    browserVerification: false,
    imageUrlResolution: true,
    upstreamIdentity: 'offline',
  },
  upstream: {
    repository: 'https://github.com/keiyoushi/extensions-source',
    revision: '8ca05b73ada878e8619bd9ed342171bffda107f4',
    path: 'src/pt/mangaonline',
    sourceId: '2253598980094211710',
    license: 'Apache-2.0',
  },
  acceptedUpstreamSourceIds: ['3930085636692943299', '7203957529449460928'],
};
