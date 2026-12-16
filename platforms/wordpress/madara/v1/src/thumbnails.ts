// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/madara (MadaraBase.withoutWordPressSize),
// f8f1cfa97451f0920ede37d9c9e092fc859abe65; Keiyoushi/Tachiyomi contributors.
// Changes: a plain function for the platform's `processThumbnail` option.

const WORDPRESS_SIZE = /-\d+x\d+(?=\.\w+$)/;

/** The original upload of a WordPress resize (`cover-175x238.jpg` becomes `cover.jpg`). */
export function withoutWordPressSize(url: string): string {
  return url.replace(WORDPRESS_SIZE, '');
}
