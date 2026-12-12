// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi extensions-source, src/pt/lycantoons/.../Dto.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream URLs and the port's textual references.
import type { LocalChapterMatch, UpstreamIdentity } from '@manga-happiness/extractor-sdk';

export const SITE = 'https://lycantoons.com';
const HOSTS = new Set(['lycantoons.com', 'www.lycantoons.com']);
const SEGMENT = /^[^/?#\s]+$/;

/** Path segments of a Lycan Toons URL (relative or on its host), or undefined for another host. */
function segments(url: string): string[] | undefined {
  try {
    const parsed = new URL(url, `${SITE}/`);

    if (!['http:', 'https:'].includes(parsed.protocol) || !HOSTS.has(parsed.hostname) || parsed.username || parsed.password) {
      return undefined;
    }

    return parsed.pathname
      .split('/')
      .filter(Boolean)
      .map((part) => decodeURIComponent(part));
  } catch {
    return undefined;
  }
}

/** Work slug of `/series/<slug>`. */
export function seriesSlug(url: string): string | undefined {
  const parts = segments(url);

  return parts?.length === 2 && parts[0] === 'series' && SEGMENT.test(parts[1]!) ? parts[1] : undefined;
}

/** Slug and chapter number of `/series/<slug>/<number>[?pages=<count>]`. */
export function chapterLocation(url: string): { slug: string; number: string } | undefined {
  const parts = segments(url);

  return parts?.length === 3 && parts[0] === 'series' && SEGMENT.test(parts[1]!) && SEGMENT.test(parts[2]!)
    ? { slug: parts[1]!, number: parts[2]! }
    : undefined;
}

export const seriesUrl = (slug: string) => `${SITE}/series/${encodeURIComponent(slug)}`;

/**
 * Offline identity of the Keiyoushi `Lycan Toons` source: works are `/series/<slug>` and chapters
 * `/series/<slug>/<number>`, optionally with `?pages=<count>`. The slug is the work ID and the chapter
 * number the chapter ID; exports add `?pages=` when the chapter recorded its page count.
 */
export function lycanToonsIdentity(): UpstreamIdentity {
  return {
    async toLocal({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map((work) => {
          const slug = seriesSlug(work.url);

          if (!slug) return { key: work.key, manga: null, chapters: work.chapters.map(({ url }) => ({ url, unmatched: true as const })) };

          return {
            key: work.key,
            manga: { id: slug, url: seriesUrl(slug), metadata: { slug }, ...(work.title ? { title: work.title } : {}) },
            chapters: work.chapters.map(({ url, number }): LocalChapterMatch => {
              const location = chapterLocation(url);

              if (location?.slug === slug) return { url, chapter: { id: location.number } };

              return number && segments(url) ? { url, number } : { url, unmatched: true };
            }),
          };
        }),
      };
    },
    async toUpstream({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map(({ key, manga, chapters }) => {
          const slug = SEGMENT.test(manga.id) ? encodeURIComponent(manga.id) : undefined;

          return {
            key,
            url: slug ? `/series/${slug}` : null,
            chapters: chapters.map((chapter) => {
              const pages = chapter.metadata.pageCount;
              const query = Number.isSafeInteger(pages) ? `?pages=${pages as number}` : '';

              return {
                id: chapter.id,
                url:
                  slug && chapter.mangaId === manga.id && SEGMENT.test(chapter.id)
                    ? `/series/${slug}/${encodeURIComponent(chapter.id)}${query}`
                    : null,
              };
            }),
          };
        }),
      };
    },
  };
}
