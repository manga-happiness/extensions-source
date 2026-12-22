// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi MangaPlus.kt at 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa;
// Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream `#/titles/{id}` and `#/viewer/{id}` URLs and the port's textual references.
import { urlTemplateIdentity } from '@manga-happiness/extractor-sdk';
import type { UpstreamIdentity } from '@manga-happiness/extractor-sdk';

const SITE = 'https://mangaplus.shueisha.co.jp';

/** Offline identity: upstream works are `#/titles/{titleId}` and chapters `#/viewer/{chapterId}`, both numeric. */
export function mangaPlusIdentity(): UpstreamIdentity {
  const template = urlTemplateIdentity({ manga: '#/titles/{mangaId}', chapter: '#/viewer/{chapterId}' });
  const numeric = (value: string | undefined) => value !== undefined && /^\d+$/.test(value);

  return {
    async toLocal(input, options) {
      const result = await template.toLocal(input, options);
      const titles = new Map(input.works.map((work) => [work.key, work.title]));

      return {
        works: result.works.map((work) => {
          if (!work.manga || !numeric(work.manga.id)) {
            return { ...work, manga: null, chapters: work.chapters.map(({ url }) => ({ url, unmatched: true as const })) };
          }

          const { id } = work.manga;
          const title = titles.get(work.key);

          return {
            ...work,
            chapters: work.chapters.map((chapter) =>
              'chapter' in chapter && !numeric(chapter.chapter.id) ? { url: chapter.url, unmatched: true as const } : chapter,
            ),
            manga: { id, url: `${SITE}/titles/${id}`, metadata: { titleId: id }, ...(title ? { title } : {}) },
          };
        }),
      };
    },
    toUpstream: (input, options) => template.toUpstream(input, options),
  };
}
