// SPDX-License-Identifier: Apache-2.0
// Upstream URL forms from Keiyoushi extensions-source, src/pt/montetai (MonteTai.kt `getMangaUrl`,
// `chapterFromElement`), 8ca05b73ada878e8619bd9ed342171bffda107f4; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript conversion between the upstream library forms and the source's slug references; a numeric post
// ID resolves through the site's `?p=<id>` redirect, the only form that needs the network.
import type { LocalChapterMatch, OperationOptions, UpstreamIdentity } from '@manga-happiness/extractor-sdk';
import { segment, seriesPath, upstreamChapterPath, upstreamWorkPath, workUrl } from './site.js';

const POST_ID = /^\d+$/;

/** Slug of the work a post ID belongs to, or undefined when the site does not know the post. */
export type PostResolver = (postId: string, options?: OperationOptions) => Promise<string | undefined>;

/** Work slug of an upstream work URL: `/manga/<slug>/` (or `/obra/<slug>/`), absolute, relative or without a slash. */
function workSlug(url: string): string | undefined {
  const path = seriesPath(url);

  return path && !path.chapter ? path.slug : undefined;
}

/**
 * Upstream identity of Monte Tai. Upstream stores a work as its numeric post ID (read from the cover since the site's
 * redesign), as `/obra/<slug>/` when it has no cover or, for entries from the madara theme, as `/manga/<slug>/`;
 * chapters keep `/manga/<slug>/<chapter>/` paths. Local works are the slug and local chapters the chapter slug, so a
 * path converts without a request, while a post ID asks the site for `?p=<id>` and reads the slug from its redirect.
 * Exports use the post ID when it is known, else `/obra/<slug>/`.
 */
export function monteTaiIdentity(resolvePost: PostResolver): UpstreamIdentity {
  return {
    async toLocal({ works }, options) {
      const matches = [];

      for (const work of works) {
        options?.signal?.throwIfAborted();
        const postId = POST_ID.test(work.url) ? work.url : undefined;
        const slug = postId ? await resolvePost(postId, options) : workSlug(work.url);

        if (!slug) {
          matches.push({ key: work.key, manga: null, chapters: work.chapters.map(({ url }) => ({ url, unmatched: true as const })) });
          continue;
        }

        matches.push({
          key: work.key,
          manga: {
            id: slug,
            url: workUrl(slug),
            metadata: { slug, ...(postId ? { postId } : {}) },
            ...(work.title ? { title: work.title } : {}),
          },
          chapters: work.chapters.map(({ url, number }): LocalChapterMatch => {
            const path = seriesPath(url);

            if (path?.chapter && path.slug === slug) return { url, chapter: { id: path.chapter } };

            return number ? { url, number } : { url, unmatched: true };
          }),
        });
      }

      return { works: matches };
    },
    async toUpstream({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map(({ key, manga, chapters }) => {
          const slug = segment(typeof manga.metadata.slug === 'string' ? manga.metadata.slug : manga.id);
          const postId =
            typeof manga.metadata.postId === 'string' && POST_ID.test(manga.metadata.postId) ? manga.metadata.postId : undefined;
          const url = slug ? (postId ?? upstreamWorkPath(slug)) : null;

          return {
            key,
            url,
            chapters: chapters.map((chapter) => {
              const chapterSlug = segment(chapter.id);

              return {
                id: chapter.id,
                url: slug && url && chapterSlug && chapter.mangaId === manga.id ? upstreamChapterPath(slug, chapterSlug) : null,
              };
            }),
          };
        }),
      };
    },
  };
}
