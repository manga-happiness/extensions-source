// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/aurora, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: Vitest `?raw` imports load the controlled HTML/RSC fixtures as text in tests.
declare module '*?raw' {
  const content: string;

  export default content;
}
