// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/en/vortexscans and lib-multisrc/iken, 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port on the public SDK through the iken platform factory, with the upstream base URL and overrides
// (novels listed as comics hidden, chapter pages read from the HTML).
import type { SourceFactory, SourceManifest } from '@manga-happiness/extractor-sdk';
import { createIkenSource } from '@manga-happiness-sources/platform-standalone-iken-v1';

export const VORTEX_SCANS_URL = 'https://vortexscans.org';

/**
 * Vortex Scans is an Iken site whose `api/query` lists novels as comics (upstream `hideNovelsListedAsComics = true`)
 * and whose `api/chapter` answers 401, so pages come from the chapter HTML (upstream `chapterPagesFromHtml = true`).
 */
export const createVortexScansSource = (manifest: SourceManifest): SourceFactory =>
  createIkenSource({ manifest, baseUrl: VORTEX_SCANS_URL, hideNovelsListedAsComics: true, chapterPagesFromHtml: true });
