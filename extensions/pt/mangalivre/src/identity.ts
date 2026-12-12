// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi MangaLivre.kt and Dto.kt (configured as ToonLivre) at
// 755aba3059995425eeab7353ea83990c944e5032; Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream URLs and the port's textual references;
// the site URLs upstream `getMangaByUrl` accepts are not backup URLs and are not converted here.
import type { LocalChapterMatch, UpstreamIdentity } from '@manga-happiness/extractor-sdk';

const workUrl = /^\/?([^/\s?#]+)$/;
/** `/{slug}/{number}`, optionally with the JSON fragment older extension versions appended. */
const chapterUrl = /^\/[^/\s?#]+\/([^/\s?#]+)(?:#.*)?$/;
const plainNumber = /^[0-9A-Za-z._-]+$/;

const decoded = (value: string): string | undefined => {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
};

/**
 * Offline identity of the port. Upstream works are `{id}`; chapters are `/{slug(title)}/{number}`
 * and carry no usable chapter ID (older versions appended a JSON fragment, ignored here), so they convert\n * back to their number only. Legacy Manga Livre entries (`/manga/{slug}/`) are not recognized.
 */
export function toonLivreIdentity(site: string, slug: (title: string) => string): UpstreamIdentity {
  return {
    async toLocal({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map((work) => {
          const id = decoded(workUrl.exec(work.url)?.[1] ?? '');

          return {
            key: work.key,
            manga: id
              ? {
                  id,
                  url: `${site}/${encodeURIComponent(id)}`,
                  metadata: { mangaId: id, slug: id, ...(work.title ? { canonicalTitle: work.title } : {}) },
                  ...(work.title ? { title: work.title } : {}),
                }
              : null,
            chapters: work.chapters.map(({ url }): LocalChapterMatch => {
              const number = id ? decoded(chapterUrl.exec(url)?.[1] ?? '') : undefined;

              return number ? { url, number } : { url, unmatched: true };
            }),
          };
        }),
      };
    },
    async toUpstream({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map(({ key, manga, chapters }) => {
          const title = typeof manga.metadata.canonicalTitle === 'string' ? manga.metadata.canonicalTitle : manga.title;
          const prefix = slug(title);
          const url = workUrl.test(manga.id) ? manga.id : null;

          return {
            key,
            url,
            chapters: chapters.map((chapter) => {
              const number = typeof chapter.metadata.chapterNumber === 'string' ? chapter.metadata.chapterNumber : chapter.number;

              return {
                id: chapter.id,
                url: url && prefix && number && plainNumber.test(number) && chapter.mangaId === manga.id ? `/${prefix}/${number}` : null,
              };
            }),
          };
        }),
      };
    },
  };
}
