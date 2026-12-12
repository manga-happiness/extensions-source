// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/mugiwarasoficial and lib-multisrc/aurora,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: offline identity for the backups of both upstream versions of this source.
import type { UpstreamIdentity } from '@manga-happiness/extractor-sdk';
import { auroraIdentity, auroraWorkMatch } from '@manga-happiness-sources/platform-standalone-aurora-v1';

/**
 * Version 1 (`2079534153507614534`) was a Madara source on `mugiwarasoficial.com`: works `/manga/<slug>/` and chapters
 * `/manga/<slug>/capitulo-<n>/?style=list`, relative or absolute.
 */
const VERSION_1 = /^(?:https?:\/\/(?:www\.)?mugiwarasoficial\.com)?\/manga\/[^/?#\s]+\/(?:[^/?#\s]+\/?)?(?:\?[^#]*)?$/i;

/** Whether a stored URL has the version 1 (Madara) form. */
export const isVersion1Url = (url: string) => VERSION_1.test(url);

/**
 * Offline identity of Mugiwaras Oficial. The current upstream version (`5560103996308474844`, Aurora) stores the work
 * slug and the chapter ID, converted by the platform. Version 1 works are returned unrecognized: upstream bumped
 * `versionId` when it moved to a new site whose chapter IDs are unrelated to the Madara chapter slugs, and nothing
 * at the pinned revision proves that a Madara work slug is the slug of the same work on the new site.
 */
export function mugiwarasOficialIdentity(baseUrl: string): UpstreamIdentity {
  const current = auroraIdentity(baseUrl);

  return {
    async toLocal({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map((work) =>
          isVersion1Url(work.url)
            ? { key: work.key, manga: null, chapters: work.chapters.map(({ url }) => ({ url, unmatched: true as const })) }
            : auroraWorkMatch(work, baseUrl),
        ),
      };
    },
    toUpstream: (input, options) => current.toUpstream(input, options),
  };
}
