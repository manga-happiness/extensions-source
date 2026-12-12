// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/aurora (Dto.kt `toSManga`/`toSChapter` and Aurora.kt
// `getMangaByUrl`), ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: offline conversion of the stored upstream URLs to SDK identities and back.
import type { LocalChapterMatch, LocalWorkMatch, UpstreamIdentity, UpstreamWork } from '@manga-happiness/extractor-sdk';

const TOKEN = /^[^/?#\s]+$/;

const decode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
};

/**
 * Work slug and type of a stored Aurora work URL: the bare slug the platform stores (`SManga.url`), or an absolute
 * `<baseUrl>/<type>/<slug>` address of the site (`getMangaByUrl`, `www.` ignored). Anything else is undefined.
 */
export function auroraWork(url: string, baseUrl: string): { slug: string; type?: string } | undefined {
  if (TOKEN.test(url)) return { slug: url };
  if (!/^https?:\/\//i.test(url)) return undefined;
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }

  const host = (value: string) => value.toLowerCase().replace(/^www\./, '');
  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host(parsed.hostname) !== host(new URL(baseUrl).hostname) || segments.length !== 2) return undefined;
  const type = decode(segments[0]!)?.toLowerCase();
  const slug = decode(segments[1]!);

  return type && slug && TOKEN.test(slug) ? { slug, type } : undefined;
}

/** Converts one work of the current Aurora form, or returns it unrecognized. */
export function auroraWorkMatch(work: UpstreamWork, baseUrl: string): LocalWorkMatch {
  const found = auroraWork(work.url, baseUrl);

  if (!found) return { key: work.key, manga: null, chapters: work.chapters.map(({ url }) => ({ url, unmatched: true as const })) };

  return {
    key: work.key,
    manga: {
      id: found.slug,
      metadata: { slug: found.slug, ...(found.type ? { type: found.type } : {}) },
      ...(found.type ? { url: `${baseUrl}/${encodeURIComponent(found.type)}/${encodeURIComponent(found.slug)}` } : {}),
      ...(work.title ? { title: work.title } : {}),
    },
    // `SChapter.url` is the chapter ID; anything else falls back to the stored number.
    chapters: work.chapters.map(({ url, number }): LocalChapterMatch => {
      if (TOKEN.test(url)) return { url, chapter: { id: url } };

      return number ? { url, number } : { url, unmatched: true };
    }),
  };
}

/** Offline identity for the URLs the Aurora platform stores: the work slug and the chapter ID. */
export function auroraIdentity(baseUrl: string): UpstreamIdentity {
  return {
    async toLocal({ works }, options) {
      options?.signal?.throwIfAborted();

      return { works: works.map((work) => auroraWorkMatch(work, baseUrl)) };
    },
    async toUpstream({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map(({ key, manga, chapters }) => ({
          key,
          url: TOKEN.test(manga.id) ? manga.id : null,
          chapters: chapters.map((chapter) => ({ id: chapter.id, url: TOKEN.test(chapter.id) ? chapter.id : null })),
        })),
      };
    },
  };
}
