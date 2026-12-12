// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi extensions-source, src/pt/sssscanlator (YomuComics.kt, Dto.kt and
// the history of that path), ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream URLs and the port's textual references.
import type { LocalChapterMatch, UpstreamIdentity } from '@manga-happiness/extractor-sdk';

export const SITE = 'https://yomu.com.br';
/** Current and earlier domains of the source (SSSScanlator, SSSToons, Yomu Comics). */
const HOSTS = new Set(['yomu.com.br', 'yomucomics.com', 'ssstoons.com', 'sssscanlator.com.br'].flatMap((host) => [host, `www.${host}`]));
const SEGMENT = /^[^/?#\s]+$/;

/** Chapter labels as the port writes them: `1`, `10.5`. */
export const CHAPTER_LABEL = /^\d+(?:\.\d+)?$/;

/** Path segments of a URL on a known host (or relative), or undefined for another host. */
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

/** Work slug of the current `/obra/<slug>` or the earlier MangaThemesia `/manga/<slug>/`. */
function workSlug(url: string): string | undefined {
  const parts = segments(url);

  return parts?.length === 2 && ['obra', 'manga'].includes(parts[0]!) && SEGMENT.test(parts[1]!) ? parts[1] : undefined;
}

/** `1`, `01` and `10-5` as the port's chapter label (`1`, `1`, `10.5`). */
function label(integer: string, fraction: string | undefined): string {
  return `${integer.replace(/^0+(?=\d)/, '')}${fraction ? `.${fraction}` : ''}`;
}

/** Chapter label of `/ler/<slug>/<number>` or the earlier `/<slug>-capitulo-<number>/` of the given work. */
function chapterLabel(url: string, slug: string): string | undefined {
  const parts = segments(url);

  if (parts?.length === 3 && parts[0] === 'ler' && parts[1] === slug && CHAPTER_LABEL.test(parts[2]!)) {
    return label(...(parts[2]!.split('.') as [string, string | undefined]));
  }

  if (parts?.length !== 1 || !parts[0]!.startsWith(`${slug}-capitulo-`)) return undefined;
  const match = /^(\d+)(?:-(\d+))?$/.exec(parts[0]!.slice(`${slug}-capitulo-`.length));

  return match ? label(match[1]!, match[2]) : undefined;
}

export const workUrl = (slug: string) => `${SITE}/obra/${encodeURIComponent(slug)}`;

/**
 * Offline identity of the Keiyoushi `Yomu Comics` source (explicit ID 1497838059713668619). Works are
 * `/obra/<slug>` now and were `/manga/<slug>/` under the MangaThemesia platform; both give the slug, the work
 * ID. Chapters were `/<slug>-capitulo-<number>/` and their number is the chapter ID; the current upstream
 * chapter URL is an opaque API id, which converts by number only (or not at all without one). Exports use
 * `/obra/<slug>` and the API id the chapter list recorded.
 */
export function yomuComicsIdentity(): UpstreamIdentity {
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
              const id = chapterLabel(url, slug);

              if (id) return { url, chapter: { id } };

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
            url: valid ? `/obra/${encodeURIComponent(manga.id)}` : null,
            chapters: chapters.map((chapter) => {
              const apiId = chapter.metadata.apiId;

              return {
                id: chapter.id,
                url: valid && chapter.mangaId === manga.id && typeof apiId === 'string' && SEGMENT.test(apiId) ? apiId : null,
              };
            }),
          };
        }),
      };
    },
  };
}
