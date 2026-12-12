// SPDX-License-Identifier: MIT
import type { LocalChapterMatch, UpstreamIdentity } from '@manga-happiness/extractor-sdk';

const SITE = 'https://taosect.com';
const ORIGIN = /^(?:https?:\/\/(?:www\.)?taosect\.com)?\/?/;
const component = '([^/?#\\s]+)';
const project = new RegExp(`^projeto/${component}/?$`);
const reader = new RegExp(`^leitor-online/projeto/${component}/${component}/?$`);

/** Path of a Tao Sect URL without origin or leading slash, or undefined for another host. */
function path(url: string): string | undefined {
  if (/^https?:\/\//.test(url) && !ORIGIN.test(url)) return undefined;

  return url.replace(ORIGIN, '');
}

const decode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
};

/**
 * Offline identity for backups of the Keiyoushi extensions that read this site: `Tao Sect` (`784276282691018699`,
 * `/projeto/<slug>/` and `/leitor-online/projeto/<slug>/<chapter>/`) and the older `TaoSect` (`2254206691424219256`,
 * `projeto/<slug>/` without the slash and absolute chapter URLs). Both forms resolve to the project and chapter slugs
 * this source uses as IDs; exports use the current form.
 */
export function taoSectIdentity(): UpstreamIdentity {
  return {
    async toLocal({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map((work) => {
          const match = project.exec(path(work.url) ?? '');
          const slug = match ? decode(match[1]!) : undefined;

          if (!slug) return { key: work.key, manga: null, chapters: work.chapters.map(({ url }) => ({ url, unmatched: true as const })) };

          return {
            key: work.key,
            manga: {
              id: slug,
              url: `${SITE}/projeto/${encodeURIComponent(slug)}/`,
              metadata: { slug },
              ...(work.title ? { title: work.title } : {}),
            },
            chapters: work.chapters.map(({ url, number }): LocalChapterMatch => {
              const chapter = reader.exec(path(url) ?? '');
              const id = chapter && decode(chapter[1]!) === slug ? decode(chapter[2]!) : undefined;

              if (id) return { url, chapter: { id } };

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
          const slug = /^[^/?#\s]+$/.test(manga.id) ? encodeURIComponent(manga.id) : undefined;

          return {
            key,
            url: slug ? `/projeto/${slug}/` : null,
            chapters: chapters.map((chapter) => ({
              id: chapter.id,
              url: slug && /^[^/?#\s]+$/.test(chapter.id) ? `/leitor-online/projeto/${slug}/${encodeURIComponent(chapter.id)}/` : null,
            })),
          };
        }),
      };
    },
  };
}
