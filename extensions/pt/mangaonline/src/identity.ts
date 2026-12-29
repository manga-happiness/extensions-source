// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi extensions-source, src/pt/mangaonline/.../MangaOnline.kt at
// 8ca05b73ada878e8619bd9ed342171bffda107f4 (versionId 3) and at the earlier revisions 117034e316 and
// 4027be0653 (versionId 1); Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream URLs and the port's textual references.
import type { LocalChapterMatch, UpstreamIdentity } from '@manga-happiness/extractor-sdk';

export const SITE = 'https://mangabr.blog';

/** The WordPress site of versionId 3, on its current domain and on the ones it left, with the same paths. */
const CURRENT = '(?:https?://(?:www\\.)?(?:mangabr\\.blog|mangaonline\\.(?:love|dog)))?';
/**
 * Every site whose work paths are `/manga/<slug>/`: versionId 3 and the two sites of versionId 1, the 2024
 * `mangaonline.biz` and the Madara `mangaonline.app`, `mangasonline.blog`, `mangaonline.red` and `mangaonline.blue`.
 * `mangaonline.green` (versionId 2) is left out: its URL layout is not in the upstream code.
 */
const KNOWN = '(?:https?://(?:www\\.)?(?:mangabr\\.blog|mangaonline\\.(?:love|dog|biz|app|red|blue)|mangasonline\\.blog))?';
const segment = '([^/?#\\s]+)';
const work = new RegExp(`^${KNOWN}/manga/${segment}/?$`);
/** Current chapter path, `/capitulo/<slug>/`. */
const chapterPath = new RegExp(`^${CURRENT}/capitulo/${segment}/?$`);
/** Madara chapter path of versionId 1, `/manga/<work>/<chapter slug>/`, kept absolute by backups. */
const madaraChapter = new RegExp(`^${KNOWN}/manga/${segment}/${segment}/?$`);
/** Madara chapter slugs that carry their number unambiguously. */
const madaraNumber = /^cap[ií]tulo-(\d+)(?:-pt-br)?$/i;
const safe = /^[^/?#\s]+$/;

const decode = (value: string | undefined) => {
  if (value === undefined) return undefined;

  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
};

export const mangaUrl = (slug: string) => `${SITE}/manga/${encodeURIComponent(slug)}/`;

export const chapterUrl = (slug: string) => `${SITE}/capitulo/${encodeURIComponent(slug)}/`;

/** Slug of a current chapter URL, or undefined. */
export const chapterSlug = (url: string) => decode(chapterPath.exec(url)?.[1]);

/** Slug of a work URL on the current site or on an earlier one, or undefined. */
export const workSlug = (url: string) => decode(work.exec(url)?.[1]);

function chapterMatch(url: string, number: string | undefined, slug: string): LocalChapterMatch {
  const current = chapterSlug(url);

  if (current) return { url, chapter: { id: current } };
  const madara = madaraChapter.exec(url);

  if (madara) {
    if (decode(madara[1]) !== slug) return { url, unmatched: true };
    // A Madara chapter has no counterpart ID on the current site: match it by number.
    const derived = madaraNumber.exec(decode(madara[2]) ?? '')?.[1]?.replace(/^0+(?=\d)/, '');
    const value = number ?? derived;

    return value ? { url, number: value } : { url, unmatched: true };
  }

  return number ? { url, number } : { url, unmatched: true };
}

/**
 * Offline identity of Manga Online (`2253598980094211710`, versionId 3) that also reads backups of
 * versionId 1 (`3930085636692943299`). Works are `/manga/<slug>/` on every known site, so the slug is the
 * local ID; current chapters `/capitulo/<slug>/` keep their slug and Madara chapters fall back to their number.
 * Exports use the current form.
 */
export function mangaOnlineIdentity(): UpstreamIdentity {
  return {
    async toLocal({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map(({ key, url, title, chapters }) => {
          const slug = workSlug(url);

          if (!slug) return { key, manga: null, chapters: chapters.map((chapter) => ({ url: chapter.url, unmatched: true as const })) };

          return {
            key,
            manga: { id: slug, url: mangaUrl(slug), metadata: { slug }, ...(title ? { title } : {}) },
            chapters: chapters.map((chapter) => chapterMatch(chapter.url, chapter.number, slug)),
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
            url: slug ? `/manga/${slug}/` : null,
            chapters: chapters.map((chapter) => ({
              id: chapter.id,
              url: slug && chapter.mangaId === manga.id && safe.test(chapter.id) ? `/capitulo/${chapter.id}/` : null,
            })),
          };
        }),
      };
    },
  };
}
