// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats from Keiyoushi extensions-source, lib-multisrc/mangotheme (MangoThemeDTO.kt
// buildInternalMangaUrl/buildInternalChapterUrl), ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between the upstream internal URLs and the port's textual references.
import type { JsonObject, LocalChapterMatch, UpstreamIdentity } from '@manga-happiness/extractor-sdk';
import { formatChapterNumber, toStoredSlug } from './dto.js';

const WORK = /^\/obra\/(\d+)(?:\?([^#]*))?$/;
const CHAPTER = /^\/obra\/(\d+)\/capitulo\/([^\s/?#]+)(?:\?([^#]*))?$/;
const CHAPTER_ID = /^[^\s/?#]+$/;

export interface MangoThemeIdentityOptions {
  /** Public web URL of a work, as the port's `Manga.url`. */
  mangaUrl(mangaId: string, slug: string | undefined): string;
}

const slugOf = (query: string | undefined): string | undefined => toStoredSlug(new URLSearchParams(query ?? '').get('slug') ?? undefined);

/** Port metadata of a work: its stored slug, when it has one. */
export const mangoThemeMetadata = (slug: string | undefined): JsonObject => (slug ? { slug } : {});

/** Upstream internal URL of a work: `/obra/{id}` with the stored slug as `?slug=`. */
export function mangoThemeUpstreamMangaUrl(mangaId: string, slug: string | undefined): string {
  return `/obra/${mangaId}${slug ? `?slug=${encodeURIComponent(slug)}` : ''}`;
}

/** Upstream internal URL of a chapter: `/obra/{id}/capitulo/{number}` with the stored slug as `?slug=`. */
export function mangoThemeUpstreamChapterUrl(mangaId: string, chapterId: string, slug: string | undefined): string {
  return `/obra/${mangaId}/capitulo/${chapterId}${slug ? `?slug=${encodeURIComponent(slug)}` : ''}`;
}

/**
 * Offline identity of MangoTheme sources. Works are `/obra/{id}?slug={slug}` and chapters
 * `/obra/{id}/capitulo/{number}?slug={slug}`; the port's work ID is the numeric `id`, its chapter ID the
 * formatted number, and the slug travels in the work metadata. Anything else is unmatched.
 */
export function mangoThemeIdentity(options: MangoThemeIdentityOptions): UpstreamIdentity {
  return {
    async toLocal({ works }, operation) {
      operation?.signal?.throwIfAborted();

      return {
        works: works.map((work) => {
          const match = WORK.exec(work.url);

          if (!match) {
            return {
              key: work.key,
              manga: null,
              chapters: work.chapters.map(({ url }): LocalChapterMatch => ({ url, unmatched: true })),
            };
          }

          const mangaId = match[1]!;
          const slug = slugOf(match[2]);

          return {
            key: work.key,
            manga: {
              id: mangaId,
              url: options.mangaUrl(mangaId, slug),
              metadata: mangoThemeMetadata(slug),
              ...(work.title ? { title: work.title } : {}),
            },
            chapters: work.chapters.map(({ url }): LocalChapterMatch => {
              const chapter = CHAPTER.exec(url);

              return chapter && chapter[1] === mangaId
                ? { url, chapter: { id: formatChapterNumber(chapter[2]!) } }
                : { url, unmatched: true };
            }),
          };
        }),
      };
    },
    async toUpstream({ works }, operation) {
      operation?.signal?.throwIfAborted();

      return {
        works: works.map(({ key, manga, chapters }) => {
          const valid = /^\d+$/.test(manga.id);
          const slug = typeof manga.metadata.slug === 'string' ? toStoredSlug(manga.metadata.slug) : undefined;

          return {
            key,
            url: valid ? mangoThemeUpstreamMangaUrl(manga.id, slug) : null,
            chapters: chapters.map((chapter) => ({
              id: chapter.id,
              url:
                valid && chapter.mangaId === manga.id && CHAPTER_ID.test(chapter.id)
                  ? mangoThemeUpstreamChapterUrl(manga.id, chapter.id, slug)
                  : null,
            })),
          };
        }),
      };
    },
  };
}
