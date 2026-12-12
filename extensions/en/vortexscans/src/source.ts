// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/en/vortexscans and lib-multisrc/iken, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port on the public SDK through the iken platform factory, with the upstream base URL and overrides.
import type { SourceFactory, SourceManifest } from '@manga-happiness/extractor-sdk';
import { createIkenSource } from '@manga-happiness-sources/platform-standalone-iken-v1';

export const VORTEX_SCANS_URL = 'https://vortexscans.org';

/** Vortex Scans is an Iken site whose `api/query` lists novels as comics (upstream `hideNovelsListedAsComics = true`). */
export const createVortexScansSource = (manifest: SourceManifest): SourceFactory =>
  createIkenSource({ manifest, baseUrl: VORTEX_SCANS_URL, hideNovelsListedAsComics: true });
