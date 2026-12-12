// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/iken, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port of the iken platform on the public SDK, shared by the sources that use it.
export { createIkenSource, SHOW_LOCKED_CHAPTERS } from './source.js';
export { ikenIdentity } from './identity.js';
export { defaultSortOptions, defaultStatusOptions, defaultTypeOptions } from './options.js';
export type { IkenOptions } from './options.js';
