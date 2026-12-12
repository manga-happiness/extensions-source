// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi extensions-source, src/pt/remangas (NoxManga.kt, Dto.kt and the
// history of that path), ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream URLs and the port's textual references.
import type { LocalChapterMatch, UpstreamIdentity } from '@manga-happiness/extractor-sdk';

export const SITE = 'https://noxmangas.org';
/** Current and earlier domains of the source (Remangas, NoxToons, NoxManga). */
const HOSTS = new Set(
  ['noxmangas.org', 'noxmanga.co', 'noxtoons.com', 'xodneo.site', 'remangas.net'].flatMap((host) => [host, `www.${host}`]),
);
const SEGMENT = /^[^/?#\s]+$/;
/** An API chapter id, the current upstream chapter URL: one bare token without a path. */
const API_ID = /^[A-Za-z0-9_-]+$/;
const CHAPTER_SLUG = /^cap(?:itulo)?-0*(\d+)(?:[-.](\d+))?$/i;
/** Path segments upstream `getMangaByUrl` takes as a work URL. */
const WORK_SEGMENTS = ['manga', 'read', 'ler'];

/** Path segments of a URL on a known host (or relative with a leading slash), or undefined otherwise. */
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

/** Work slug of `/manga/<slug>` (current) or `/manga/<slug>/` (earlier Madara site). */
function workSlug(url: string): string | undefined {
  const parts = segments(url);

  return parts?.length === 2 && parts[0] === 'manga' && SEGMENT.test(parts[1]!) ? parts[1] : undefined;
}

/** Number of an earlier `/manga/<slug>/capitulo-<n>/` or `/read/<slug>/capitulo-<n>` chapter of the work. */
function chapterNumber(url: string, slug: string): string | undefined {
  const parts = segments(url);

  if (parts?.length !== 3 || !WORK_SEGMENTS.includes(parts[0]!) || parts[1] !== slug) return undefined;
  const match = CHAPTER_SLUG.exec(parts[2]!);

  return match ? `${match[1]}${match[2] ? `.${match[2]}` : ''}` : undefined;
}

export const workUrl = (slug: string) => `${SITE}/manga/${encodeURIComponent(slug)}`;

/**
 * Offline identity of the Keiyoushi `NoxManga` source (explicit ID 7462657023971681136). Works are
 * `/manga/<slug>` and were `/manga/<slug>/` on the earlier Madara site; the current site keys works by that
 * slug (`/comics/slug/<slug>`), as upstream `getMangaByUrl` does. Current chapter URLs are the API chapter
 * id, this port's chapter ID. Earlier chapter URLs (`/manga/<slug>/capitulo-<n>/`) carry only a number,
 * which is returned as such for confirmation against the chapter list, never as a guessed ID.
 */
export function noxMangaIdentity(): UpstreamIdentity {
  return {
    async toLocal({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map((work) => {
          const slug = workSlug(work.url);

          if (!slug) return { key: work.key, manga: null, chapters: work.chapters.map(({ url }) => ({ url, unmatched: true as const })) };

          return {
            key: work.key,
            manga: { id: slug, url: workUrl(slug), metadata: { slug }, ...(work.title ? { title: work.title } : {}) },
            chapters: work.chapters.map(({ url, number }): LocalChapterMatch => {
              if (API_ID.test(url) && !CHAPTER_SLUG.test(url)) return { url, chapter: { id: url } };
              const parsed = chapterNumber(url, slug);

              if (parsed) return { url, number: parsed };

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
          const valid = SEGMENT.test(manga.id);

          return {
            key,
            url: valid ? `/manga/${encodeURIComponent(manga.id)}` : null,
            chapters: chapters.map((chapter) => ({
              id: chapter.id,
              url: valid && chapter.mangaId === manga.id && API_ID.test(chapter.id) ? chapter.id : null,
            })),
          };
        }),
      };
    },
  };
}
