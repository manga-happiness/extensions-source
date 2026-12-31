// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/montetai, 8ca05b73ada878e8619bd9ed342171bffda107f4; Keiyoushi/Tachiyomi contributors.
// Changes: public TypeScript SDK manifest with textual identities, provenance and the online upstream identity.
import type { SourceManifest } from '@manga-happiness/extractor-sdk';

export const manifest: SourceManifest = {
  id: 'pt.montetai',
  name: 'Monte Tai',
  language: 'pt-BR',
  version: '1.1.4',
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
    revision: '8ca05b73ada878e8619bd9ed342171bffda107f4',
    path: 'src/pt/montetai',
    sourceId: '7427054289018024291',
    license: 'Apache-2.0',
  },
};
