// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/sssscanlator, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: public TypeScript SDK manifest with textual identities, provenance and the offline upstream identity.
import type { SourceManifest } from '@manga-happiness/extractor-sdk';

export const manifest: SourceManifest = {
  id: 'pt.yomucomics',
  name: 'Yomu Comics',
  language: 'pt-BR',
  version: '1.0.0',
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
    upstreamIdentity: 'offline',
  },
  upstream: {
    repository: 'https://github.com/keiyoushi/extensions-source',
    revision: 'ef952a64df831c33c29c276d9c283b4cd7633ce1',
    path: 'src/pt/sssscanlator',
    sourceId: '1497838059713668619',
    license: 'Apache-2.0',
  },
};
