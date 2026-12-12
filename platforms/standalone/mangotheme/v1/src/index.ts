// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/mangotheme, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port of the mangotheme platform on the public SDK, shared by the sources that use it.
export { createMangoThemeSource, mangoThemeTimedHash } from './mango-theme.js';
export type { MangoThemeHeaders, MangoThemeOptions } from './mango-theme.js';
export { addMangoThemeFilterQuery, mangoThemeFilters } from './filters.js';
export type { MangoThemeFilterOptions, MangoThemeSelectOption, MangoThemeTagFilterOption } from './filters.js';
export { mangoThemeIdentity, mangoThemeMetadata, mangoThemeUpstreamChapterUrl, mangoThemeUpstreamMangaUrl } from './identity.js';
export type { MangoThemeIdentityOptions } from './identity.js';
export { decryptMangoPayload } from './decrypt.js';
export { formatChapterNumber, parseApiDate, parseStatus, toStoredSlug } from './dto.js';
