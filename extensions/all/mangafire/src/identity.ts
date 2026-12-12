// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi MangaFire.kt and Dto.kt (src/all/mangafire) at
// 755aba3059995425eeab7353ea83990c944e5032, plus the older `/manga/{slug}.{hid}` form that backups
// keep and whose hid the pinned `getHid` still reads; Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream work/chapter URLs and the port's textual references.
import type { Chapter, LocalChapterMatch, Manga, UpstreamIdentity } from '@manga-happiness/extractor-sdk';
import { titlePath } from './dto.js';

const HID = /^[A-Za-z0-9]+$/;
const OLD_WORK = /^\/manga\/[^/?#]+\.([A-Za-z0-9]+)$/;
const TITLE_WORK = /^\/title\/([A-Za-z0-9]+)(?:-[^/?#]*)?$/;
const CHAPTER = /^(\d+)-chapter-[^/?#]+$/;
const VOLUME = /^volume\/(\d+)$/;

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

/** A chapter `{work}/{id}-chapter-{number}-{lang}` or volume `{work}/volume/{id}` of the same work and language. */
function chapterId(url: string, site: string, hid: string, langCode: string): string | undefined {
  const path = upstreamPath(url, site);
  const separator = path?.match(/^\/(?:manga|title)\/[^/]+\//)?.[0];

  if (!path || !separator || workHid(separator.slice(0, -1)) !== hid) return undefined;
  const rest = path.slice(separator.length);
  const volume = VOLUME.exec(rest)?.[1];

  if (volume) return `volume-${volume}`;

  return rest.endsWith(`-${langCode}`) ? CHAPTER.exec(rest)?.[1] : undefined;
}

/** The upstream work path: the stored `/title/{hid}-{slug}` when the reference knows it, else `/title/{hid}`. */
function workPath(manga: Manga, site: string): string | null {
  if (!HID.test(manga.id)) return null;
  const slug = typeof manga.metadata?.slug === 'string' ? manga.metadata.slug : undefined;

  if (slug && manga.url === `${site}${titlePath(manga.id, slug)}`) return titlePath(manga.id, slug);

  return titlePath(manga.id);
}

/** Exact upstream chapter URL, or null when the reference lacks the number upstream writes in it. */
function chapterPath(chapter: Chapter, path: string, langCode: string): string | null {
  const volume = /^volume-(\d+)$/.exec(chapter.id)?.[1];

  if (volume) return `${path}/volume/${volume}`;
  if (!/^\d+$/.test(chapter.id)) return null;
  const urlNumber = chapter.metadata?.urlNumber;

  return typeof urlNumber === 'string' && /^[0-9.]+$/.test(urlNumber) ? `${path}/${chapter.id}-chapter-${urlNumber}-${langCode}` : null;
}

/** Offline identity: works by hid, chapters by API chapter ID (or `volume-{id}`) in this source's language. */
export function mangaFireIdentity(site: string, langCode: string): UpstreamIdentity {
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
              const id = chapterId(url, site, hid, langCode);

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
              url: path && chapter.mangaId === manga.id ? chapterPath(chapter, path, langCode) : null,
            })),
          };
        }),
      };
    },
  };
}
