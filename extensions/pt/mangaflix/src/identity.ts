// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi MangaFlix.kt at ef952a64df831c33c29c276d9c283b4cd7633ce1;
// Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream URLs and the port's textual references.
import { urlTemplateIdentity } from '@manga-happiness/extractor-sdk';
import type { UpstreamIdentity } from '@manga-happiness/extractor-sdk';

/** Builds the offline identity of the port; works and chapters share the upstream `/br/manga/{_id}` form. */
export function mangaFlixIdentity(site: string): UpstreamIdentity {
  const template = urlTemplateIdentity({ manga: '/br/manga/{mangaId}', chapter: '/br/manga/{chapterId}' });

  return {
    async toLocal(input, options) {
      const result = await template.toLocal(input, options);
      const titles = new Map(input.works.map((work) => [work.key, work.title]));

      return {
        works: result.works.map((work) => {
          if (!work.manga) return work;

          const { id } = work.manga;
          const title = titles.get(work.key);

          return {
            ...work,
            manga: {
              id,
              url: `${site}/br/manga/${encodeURIComponent(id)}`,
              metadata: { upstreamId: id },
              ...(title ? { title } : {}),
            },
          };
        }),
      };
    },
    toUpstream: (input, options) => template.toUpstream(input, options),
  };
}
