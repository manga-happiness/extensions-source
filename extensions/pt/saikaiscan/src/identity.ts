// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi extensions-source, src/pt/saikaiscan/.../Dto.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream URLs and the port's textual references.
import type { LocalChapterMatch, LocalWork, UpstreamIdentity } from '@manga-happiness/extractor-sdk';

export const SITE = 'https://housesaikai.net';

/** Current and earlier (`saikaiscans.net`) site origins; backups keep paths without them. */
const ORIGIN = '(?:https?://(?:www\\.)?(?:housesaikai\\.net|saikaiscans\\.net))?';
const segment = '([^/?#\\s]+)';
const work = new RegExp(`^${ORIGIN}/comics/${segment}/?$`);
/** Chapter URL: `/ler/comics/<story slug>/<release ID>/<release slug>`. */
const chapterPath = new RegExp(`^${ORIGIN}/ler/comics/${segment}/(\\d+)/${segment}/?$`);
const safe = /^[^/?#\s]+$/;

const decode = (value: string | undefined) => {
  if (value === undefined) return undefined;

  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
};

export const mangaUrl = (slug: string) => `${SITE}/comics/${encodeURIComponent(slug)}`;

export const chapterUrl = (story: string, release: string, slug: string) =>
  `${SITE}/ler/comics/${encodeURIComponent(story)}/${release}/${encodeURIComponent(slug)}`;

/** Story slug, release ID and release slug of a chapter URL, or undefined. */
export function parseChapterUrl(url: string): { story: string; release: string; slug: string } | undefined {
  const match = chapterPath.exec(url);
  const story = decode(match?.[1]);
  const slug = decode(match?.[3]);

  return match && story && slug ? { story, release: match[2]!, slug } : undefined;
}

/** Release slug of a local chapter: its metadata, or the slug of its site URL. */
function releaseSlug(chapter: LocalWork['chapters'][number]): string | undefined {
  const value = chapter.metadata?.releaseSlug;

  if (typeof value === 'string' && safe.test(value)) return value;
  const parsed = parseChapterUrl(chapter.url ?? '');

  return parsed && parsed.release === chapter.id && safe.test(parsed.slug) ? parsed.slug : undefined;
}

/**
 * Offline identity of Saikai Scan (`273341846992513187`). Works are `/comics/<slug>` and chapters
 * `/ler/comics/<slug>/<release ID>/<release slug>`; the story slug and the numeric release ID are the local IDs.
 */
export function saikaiScanIdentity(): UpstreamIdentity {
  return {
    async toLocal({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map(({ key, url, title, chapters }) => {
          const slug = decode(work.exec(url)?.[1]);

          if (!slug) return { key, manga: null, chapters: chapters.map((chapter) => ({ url: chapter.url, unmatched: true as const })) };

          return {
            key,
            manga: { id: slug, url: mangaUrl(slug), metadata: { slug }, ...(title ? { title } : {}) },
            chapters: chapters.map(({ url, number }): LocalChapterMatch => {
              if (chapterPath.test(url)) {
                const parsed = parseChapterUrl(url);

                return parsed?.story === slug ? { url, chapter: { id: parsed.release } } : { url, unmatched: true };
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
          const slug = safe.test(manga.id) ? manga.id : undefined;

          return {
            key,
            url: slug ? `/comics/${slug}` : null,
            chapters: chapters.map((chapter) => {
              const release = slug && chapter.mangaId === manga.id && /^\d+$/.test(chapter.id) ? releaseSlug(chapter) : undefined;

              return { id: chapter.id, url: release ? `/ler/comics/${slug}/${chapter.id}/${release}` : null };
            }),
          };
        }),
      };
    },
  };
}
