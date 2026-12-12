// SPDX-License-Identifier: MIT
import type { SourceManifest } from '@manga-happiness/extractor-sdk';

export const manifest: SourceManifest & { nsfw: boolean; acceptedUpstreamSourceIds: string[] } = {
  id: 'pt.taosect',
  name: 'TaoSect',
  language: 'pt-BR',
  version: '1.0.0',
  manifestVersion: 1,
  nsfw: false,
  entrypoint: 'index.mjs',
  capabilities: {
    popular: true,
    latestUpdates: false,
    filters: true,
    dynamicFilters: false,
    preferences: false,
    browserVerification: false,
    imageUrlResolution: true,
    upstreamIdentity: 'offline',
  },
  // Original source: it accepts backups of the equivalent Keiyoushi extensions (see README.md), Tao Sect first.
  acceptedUpstreamSourceIds: ['784276282691018699', '2254206691424219256'],
};
