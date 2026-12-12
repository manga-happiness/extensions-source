// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/mugiwarasoficial and lib-multisrc/aurora, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port on the public SDK: the platform with this source's base URL and the identity of both upstream versions.
import type { SourceFactory, SourceManifest } from '@manga-happiness/extractor-sdk';
import { createAuroraSource } from '@manga-happiness-sources/platform-standalone-aurora-v1';
import { mugiwarasOficialIdentity } from './identity.js';

/** `baseUrl` of `build.gradle.kts`. */
export const BASE_URL = 'https://mugiwarasoficial.org';

/** `MugiwarasOficial : Aurora()` overrides nothing; the platform defaults (3 requests per second, gate timings) apply. */
export const createMugiwarasOficialSource = (manifest: SourceManifest): SourceFactory =>
  createAuroraSource({ manifest, baseUrl: BASE_URL, upstreamIdentity: mugiwarasOficialIdentity(BASE_URL) });
