// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, pt/mangalivre, 8ca05b73ada878e8619bd9ed342171bffda107f4.
// Changes: ToonLivre public TypeScript identity; preserve upstream 64-bit ID as text; offline upstream identity;
// dynamic filters (fetched genres); `nsfw` follows the upstream `ContentWarning.MIXED`.
import type { SourceManifest } from '@manga-happiness/extractor-sdk';

export const manifest: SourceManifest & { nsfw: boolean } = {
  id: 'pt.toonlivre',
  name: 'ToonLivre',
  language: 'pt-BR',
  version: '1.0.6',
  manifestVersion: 1,
  nsfw: true,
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
    revision: '8ca05b73ada878e8619bd9ed342171bffda107f4',
    path: 'src/pt/mangalivre',
    sourceId: '2834885536325274328',
    license: 'Apache-2.0',
  },
};
