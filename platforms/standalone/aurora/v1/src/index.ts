// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/aurora, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port of the aurora platform on the public SDK, shared by the sources that use it.
export { createAuroraSource } from './source.js';
export type { AuroraOptions } from './source.js';
export { auroraIdentity, auroraWork, auroraWorkMatch } from './identity.js';
export { decrypt, payloadParams } from './decrypt.js';
export { extractNextJsHtml, extractNextJsRsc } from './next-js.js';
