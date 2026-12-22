// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi MangaFire.kt and Dto.kt (src/all/mangafire) at
// 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa, plus the older `/manga/{slug}.{hid}` work form that backups
// keep and whose hid the pinned `getHid` still reads; Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream work/chapter URLs and the port's textual references.
// Chapter URLs of earlier revisions (`{work}/{numeric id}-chapter-…`, `{work}/volume/{numeric id}`) name IDs
// the site's current API no longer serves, so they stay unmatched instead of becoming guessed references.
import type { Chapter, LocalChapterMatch, Manga, UpstreamIdentity } from '@manga-happiness/extractor-sdk';
import { API_ID, REFERENCE_API, titlePath } from './dto.js';

const OLD_WORK = /^\/manga\/[^/?#]+\.([A-Za-z0-9]+)$/;
const TITLE_WORK = /^\/title\/([A-Za-z0-9]+)(?:-[^/?#]*)?$/;
/** Upstream `VOLUME_PREFIX + id`; a chapter URL is its bare ID. */
const VOLUME = /^volume\/([A-Za-z0-9]+)$/;
const VOLUME_REFERENCE = /^volume-([A-Za-z0-9]+)$/;

/** The path of an upstream URL on the source host, or undefined for another host or a malformed URL. */
function upstreamPath(url: string, site: string): string | undefined {
  if (url.startsWith('/')) return url.replace(/\/+$/, '');

  try {
    const parsed = new URL(url);

    return parsed.origin === site && !parsed.search && !parsed.hash ? parsed.pathname.replace(/\/+$/, '') : undefined;
  } catch {
    return undefined;
  }
}

/** The hid of a work path: `/manga/{slug}.{hid}` (older site) or `/title/{hid}[-{slug}]` (pinned revision). */
function workHid(path: string): string | undefined {
  return OLD_WORK.exec(path)?.[1] ?? TITLE_WORK.exec(path)?.[1];
}

/** A chapter stored as its API ID, or a volume stored as `volume/{id}`; no other form names a current chapter. */
function chapterId(url: string): string | undefined {
  const volume = VOLUME.exec(url)?.[1];

  if (volume) return `volume-${volume}`;

  return API_ID.test(url) ? url : undefined;
}

/** The upstream work path: the stored `/title/{hid}-{slug}` when the reference knows it, else `/title/{hid}`. */
function workPath(manga: Manga, site: string): string | null {
  if (!API_ID.test(manga.id)) return null;
  const slug = typeof manga.metadata?.slug === 'string' ? manga.metadata.slug : undefined;

  if (slug && manga.url === `${site}${titlePath(manga.id, slug)}`) return titlePath(manga.id, slug);

  return titlePath(manga.id);
}

/** The chapter URL upstream stores, or null for a reference of an earlier API generation. */
function chapterUrl(chapter: Chapter): string | null {
  if (chapter.metadata?.api !== REFERENCE_API) return null;
  const volume = VOLUME_REFERENCE.exec(chapter.id)?.[1];

  if (volume) return `volume/${volume}`;

  return API_ID.test(chapter.id) ? chapter.id : null;
}

/** Offline identity: works by hid, chapters by API chapter ID (or `volume-{id}`). */
export function mangaFireIdentity(site: string): UpstreamIdentity {
  return {
    async toLocal({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map((work) => {
          const path = upstreamPath(work.url, site);
          const hid = path === undefined ? undefined : workHid(path);

          if (!hid) {
            return { key: work.key, manga: null, chapters: work.chapters.map(({ url }) => ({ url, unmatched: true as const })) };
          }

          return {
            key: work.key,
            manga: { id: hid, url: `${site}${titlePath(hid)}`, metadata: { hid }, ...(work.title ? { title: work.title } : {}) },
            chapters: work.chapters.map(({ url }): LocalChapterMatch => {
              const id = chapterId(url);

              return id ? { url, chapter: { id } } : { url, unmatched: true };
            }),
          };
        }),
      };
    },
    async toUpstream({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map(({ key, manga, chapters }) => {
          const path = workPath(manga, site);

          return {
            key,
            url: path,
            chapters: chapters.map((chapter) => ({
              id: chapter.id,
              url: path && chapter.mangaId === manga.id ? chapterUrl(chapter) : null,
            })),
          };
        }),
      };
    },
  };
}
