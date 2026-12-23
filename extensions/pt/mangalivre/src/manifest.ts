// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, pt/mangalivre, 755aba3059995425eeab7353ea83990c944e5032.
// Changes: ToonLivre public TypeScript identity; preserve upstream 64-bit ID as text; offline upstream identity;
// dynamic filters (fetched genres).
import type { SourceManifest } from '@manga-happiness/extractor-sdk';

export const manifest: SourceManifest & { nsfw: boolean } = {
  id: 'pt.toonlivre',
  name: 'ToonLivre',
  language: 'pt-BR',
  version: '1.0.4',
  manifestVersion: 1,
  nsfw: false,
  entrypoint: 'index.mjs',
  capabilities: {
    popular: true,
    latestUpdates: true,
    filters: true,
    dynamicFilters: true,
    preferences: true,
    browserVerification: true,
    imageUrlResolution: true,
    upstreamIdentity: 'offline',
  },
  upstream: {
    repository: 'https://github.com/keiyoushi/extensions-source',
    revision: '755aba3059995425eeab7353ea83990c944e5032',
    path: 'src/pt/mangalivre',
    sourceId: '2834885536325274328',
    license: 'Apache-2.0',
  },
};
