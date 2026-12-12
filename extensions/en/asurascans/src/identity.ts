// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi extensions-source, src/en/asurascans (MangaDto.toSManga, MangaUrlDto.apply
// and ChapterDto.toSChapter), ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream URLs and the port's textual references.
import { urlTemplateIdentity } from '@manga-happiness/extractor-sdk';
import type { UpstreamIdentity } from '@manga-happiness/extractor-sdk';

/**
 * Upstream stores works as `/series/<series slug>` and chapters as `/series/<series slug>/chapter/<number>`, the
 * stable slug without the site's random suffix. The port uses that slug as the work ID and the number as the chapter
 * ID; the random slug of the site is only known after the details are read again.
 */
export function asuraScansIdentity(site: string): UpstreamIdentity {
  const template = urlTemplateIdentity({ manga: '/series/{mangaId}', chapter: '/series/{mangaId}/chapter/{chapterId}' });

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
            manga: { id, url: `${site}/comics/${id}`, metadata: {}, ...(title ? { title } : {}) },
          };
        }),
      };
    },
    toUpstream: (input, options) => template.toUpstream(input, options),
  };
}
