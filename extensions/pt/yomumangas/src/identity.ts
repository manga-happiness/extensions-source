// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi extensions-source, src/pt/yomumangas/.../Dto.kt and YomuMangas.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream URLs and the port's textual references.
import type { LocalChapterMatch, LocalWork, UpstreamIdentity } from '@manga-happiness/extractor-sdk';

export const SITE = 'https://yomumangas.com';

const ORIGIN = '(?:https?://(?:www\\.)?yomumangas\\.com)?';
const segment = '([^/?#\\s]+)';
/** Current work URL: `<id>#<slug>`. */
const hashWork = /^(\d+)#([^/?#\s]*)$/;
/** Site path of a work, kept by backups of earlier releases: `/mangas/<id>[/<slug>]`. */
const pathWork = new RegExp(`^${ORIGIN}/mangas/(\\d+)(?:/${segment})?/?$`);
/** Chapter URL: `/mangas/<id>/<slug>/<chapter number as sent by the API>`. */
const chapterPath = new RegExp(`^${ORIGIN}/mangas/(\\d+)/${segment}/${segment}/?$`);
const safe = /^[^/?#\s]+$/;

const decode = (value: string | undefined) => {
  if (value === undefined) return undefined;

  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
};

export const mangaUrl = (id: string, slug: string | undefined) =>
  slug ? `${SITE}/mangas/${id}/${encodeURIComponent(slug)}` : `${SITE}/mangas/${id}`;

export const chapterUrl = (id: string, slug: string, chapter: string) =>
  `${SITE}/mangas/${id}/${encodeURIComponent(slug)}/${encodeURIComponent(chapter)}`;

/** Work ID and slug of an upstream work URL, in either form. */
function parseWork(url: string): { id: string; slug: string | undefined } | undefined {
  const hash = hashWork.exec(url);

  if (hash) return { id: hash[1]!, slug: hash[2] ? decode(hash[2]) : undefined };
  const path = pathWork.exec(url);

  return path ? { id: path[1]!, slug: decode(path[2]) } : undefined;
}

/** Slug of a local work: its metadata, or the slug of its site URL. */
export function workSlug(manga: LocalWork['manga']): string | undefined {
  const value = manga.metadata?.slug;

  if (typeof value === 'string' && safe.test(value)) return value;
  const path = pathWork.exec(manga.url ?? '');
  const slug = path && path[1] === manga.id ? decode(path[2]) : undefined;

  return slug && safe.test(slug) ? slug : undefined;
}

/**
 * Offline identity of Yomu Mangás (`1636954121036022614`). Works are `<id>#<slug>` (or the site path
 * `/mangas/<id>/<slug>` of earlier backups) and chapters `/mangas/<id>/<slug>/<number>`; the numeric work ID
 * and the chapter number text are the local IDs. Exports use the current upstream form.
 */
export function yomuMangasIdentity(): UpstreamIdentity {
  return {
    async toLocal({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map((work) => {
          const parsed = parseWork(work.url);

          if (!parsed) return { key: work.key, manga: null, chapters: work.chapters.map(({ url }) => ({ url, unmatched: true as const })) };
          const { id, slug } = parsed;

          return {
            key: work.key,
            manga: {
              id,
              url: mangaUrl(id, slug),
              metadata: slug ? { slug } : {},
              ...(work.title ? { title: work.title } : {}),
            },
            chapters: work.chapters.map(({ url, number }): LocalChapterMatch => {
              const chapter = chapterPath.exec(url);

              if (chapter) {
                const value = decode(chapter[3]);

                return chapter[1] === id && value ? { url, chapter: { id: value } } : { url, unmatched: true };
              }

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
          const slug = /^\d+$/.test(manga.id) ? workSlug(manga) : undefined;

          return {
            key,
            url: slug ? `${manga.id}#${slug}` : null,
            chapters: chapters.map((chapter) => ({
              id: chapter.id,
              url: slug && chapter.mangaId === manga.id && safe.test(chapter.id) ? `/mangas/${manga.id}/${slug}/${chapter.id}` : null,
            })),
          };
        }),
      };
    },
  };
}
