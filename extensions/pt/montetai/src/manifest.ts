// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/montetai, 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: public TypeScript SDK manifest with textual identities, provenance and the online upstream identity.
import type { SourceManifest } from '@manga-happiness/extractor-sdk';

export const manifest: SourceManifest = {
  id: 'pt.montetai',
  name: 'Monte Tai',
  language: 'pt-BR',
  version: '1.1.2',
  manifestVersion: 1,
  entrypoint: 'index.mjs',
  capabilities: {
    popular: true,
    latestUpdates: true,
    filters: true,
    dynamicFilters: true,
    preferences: false,
    browserVerification: false,
    imageUrlResolution: true,
    upstreamIdentity: 'online',
  },
  upstream: {
    repository: 'https://github.com/keiyoushi/extensions-source',
    revision: '3b0a5e269ddf1284eaf99422f3100951f0aeb9fa',
    path: 'src/pt/montetai',
    sourceId: '7427054289018024291',
    license: 'Apache-2.0',
  },
};
