// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, pt/mangalivre, ef952a64df831c33c29c276d9c283b4cd7633ce1.
// Changes: ToonLivre public TypeScript identity; preserve upstream 64-bit ID as text; offline upstream identity.
import type { SourceManifest } from '@manga-happiness/extractor-sdk';

export const manifest: SourceManifest & { nsfw: boolean } = {
  id: 'pt.toonlivre',
  name: 'ToonLivre',
  language: 'pt-BR',
  version: '1.0.0',
  manifestVersion: 1,
  nsfw: false,
  entrypoint: 'index.mjs',
  capabilities: {
    popular: true,
    latestUpdates: true,
    filters: true,
    dynamicFilters: false,
    preferences: true,
    browserVerification: true,
    imageUrlResolution: true,
    upstreamIdentity: 'offline',
  },
  upstream: {
    repository: 'https://github.com/keiyoushi/extensions-source',
    revision: 'ef952a64df831c33c29c276d9c283b4cd7633ce1',
    path: 'src/pt/mangalivre',
    sourceId: '2834885536325274328',
    license: 'Apache-2.0',
  },
};
