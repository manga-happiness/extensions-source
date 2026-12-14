// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/mugiwarasoficial, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: public TypeScript SDK manifest with textual identities, provenance and the offline upstream identity.
import type { SourceManifest } from '@manga-happiness/extractor-sdk';

export const manifest: SourceManifest & { acceptedUpstreamSourceIds: string[] } = {
  id: 'pt.mugiwarasoficial',
  name: 'Mugiwaras Oficial',
  language: 'pt-BR',
  version: '1.0.2',
  manifestVersion: 1,
  entrypoint: 'index.mjs',
  capabilities: {
    popular: true,
    latestUpdates: true,
    filters: false,
    dynamicFilters: false,
    preferences: false,
    browserVerification: false,
    imageUrlResolution: true,
    upstreamIdentity: 'offline',
  },
  upstream: {
    repository: 'https://github.com/keiyoushi/extensions-source',
    revision: 'ef952a64df831c33c29c276d9c283b4cd7633ce1',
    path: 'src/pt/mugiwarasoficial',
    sourceId: '5560103996308474844',
    license: 'Apache-2.0',
  },
  acceptedUpstreamSourceIds: ['2079534153507614534'],
};
