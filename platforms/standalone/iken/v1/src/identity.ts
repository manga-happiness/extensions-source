// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi extensions-source, lib-multisrc/iken (Dto.kt `toSManga`/`toSChapter`),
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between the upstream `slug#id` URLs and the platform's textual references.
import type { LocalChapterMatch, UpstreamIdentity } from '@manga-happiness/extractor-sdk';

const SEGMENT = '[^\\s/?#]+';
const WORK = new RegExp(`^(${SEGMENT})#(\\d+)$`);
const CHAPTER = new RegExp(`^/series/(${SEGMENT})/(${SEGMENT})#(\\d+)$`);
const SEGMENT_ONLY = new RegExp(`^${SEGMENT}$`);
const DIGITS = /^\d+$/;

const text = (value: unknown) => (typeof value === 'string' && SEGMENT_ONLY.test(value) ? value : undefined);

/** Last path segments of an address on `baseUrl`, or undefined for another origin. */
function seriesPath(baseUrl: string, url: string): string[] | undefined {
  const prefix = `${baseUrl}/series/`;

  return url.startsWith(prefix) ? url.slice(prefix.length).split('/') : undefined;
}

/**
 * Offline identity of an Iken source. Upstream stores a work as `<slug>#<post id>` and a chapter as
 * `/series/<series slug>/<chapter slug>#<chapter id>`; the platform uses the numeric post and chapter IDs as local IDs
 * and keeps the slugs in metadata. Chapter IDs are global, so a chapter matches by its ID even when the series slug
 * changed; anything else is unmatched.
 */
export function ikenIdentity(baseUrl: string): UpstreamIdentity {
  return {
    async toLocal({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map((work) => {
          const match = WORK.exec(work.url);

          if (!match) return { key: work.key, manga: null, chapters: work.chapters.map(({ url }) => ({ url, unmatched: true as const })) };

          const [, slug, id] = match as unknown as [string, string, string];

          return {
            key: work.key,
            manga: {
              id,
              url: `${baseUrl}/series/${slug}`,
              metadata: { id, slug },
              ...(work.title ? { title: work.title } : {}),
            },
            chapters: work.chapters.map(({ url }): LocalChapterMatch => {
              const chapter = CHAPTER.exec(url);

              return chapter ? { url, chapter: { id: chapter[3]! } } : { url, unmatched: true };
            }),
          };
        }),
      };
    },
    async toUpstream({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map(({ key, manga, chapters }) => {
          const slug = text(manga.metadata.slug) ?? text(seriesPath(baseUrl, manga.url)?.[0]);
          const url = slug && DIGITS.test(manga.id) ? `${slug}#${manga.id}` : null;

          return {
            key,
            url,
            chapters: chapters.map((chapter) => {
              const chapterSlug = text(chapter.metadata.slug) ?? text(seriesPath(baseUrl, chapter.url)?.[1]);

              return {
                id: chapter.id,
                url:
                  url && chapterSlug && chapter.mangaId === manga.id && DIGITS.test(chapter.id)
                    ? `/series/${slug}/${chapterSlug}#${chapter.id}`
                    : null,
              };
            }),
          };
        }),
      };
    },
  };
}
