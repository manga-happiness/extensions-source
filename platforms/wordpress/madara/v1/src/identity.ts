// SPDX-License-Identifier: Apache-2.0
// Upstream URL formats of Keiyoushi lib-multisrc/madara (archive paths, chapter slugs and the older absolute chapter
// URLs) at ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: offline TypeScript conversion between upstream URLs and the platform's textual references.
import type { LocalChapterMatch, UpstreamIdentity } from '@manga-happiness/extractor-sdk';

export interface MadaraIdentityOptions {
  /** Site origin, e.g. `https://example.com`. */
  baseUrl: string;
  /** Archive path segment of works (upstream `mangaSubString`). */
  mangaSubString: string;
  /**
   * Chapter form exported to upstream: the bare chapter slug of the platform (`slug`, resolved by the upstream through
   * the work path) or a site-relative path (`path`, for sources whose upstream keeps `/<sub>/<work>/<chapter>/`).
   */
  chapterUrlForm: 'slug' | 'path';
}

const SEGMENT = /^[^/?#\s]+$/;

const decode = (value: string) => {
  try {
    const decoded = decodeURIComponent(value);

    return SEGMENT.test(decoded) ? decoded : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Offline identity of a madara source. Works convert from `/<sub>/<slug>/` (absolute on the site's host, relative or
 * without the leading slash); numeric post IDs, the form newer upstream versions store, need the network and stay
 * unrecognized. Chapters convert from bare slugs and from `/<sub>/<slug>/<chapter>/` paths of the same work, absolute
 * or relative, ignoring queries such as `?style=list`. Other chapters keep their upstream number or stay unmatched.
 */
export function madaraIdentity({ baseUrl, mangaSubString, chapterUrlForm }: MadaraIdentityOptions): UpstreamIdentity {
  const site = new URL(baseUrl);
  const hosts = new Set([site.hostname, site.hostname.startsWith('www.') ? site.hostname.slice(4) : `www.${site.hostname}`]);
  const sub = encodeURIComponent(mangaSubString);
  const work = new RegExp(`^/?${sub}/([^/]+)/?$`);
  const chapter = new RegExp(`^/?${sub}/([^/]+)/([^/]+)/?$`);
  /** Path of a URL on the site, without query or fragment; undefined for another host or scheme. */
  const path = (url: string): string | undefined => {
    const value = url.trim();

    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) {
      try {
        const parsed = new URL(value);

        return ['http:', 'https:'].includes(parsed.protocol) && hosts.has(parsed.hostname) ? parsed.pathname : undefined;
      } catch {
        return undefined;
      }
    }

    return value.replace(/[?#].*$/s, '');
  };
  const workUrl = (slug: string) => `${site.origin}/${sub}/${encodeURIComponent(slug)}/`;

  return {
    async toLocal({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map(({ key, url, title, chapters }) => {
          const match = work.exec(path(url) ?? '');
          const slug = match ? decode(match[1]!) : undefined;

          if (!slug) return { key, manga: null, chapters: chapters.map((value) => ({ url: value.url, unmatched: true as const })) };

          return {
            key,
            manga: { id: slug, url: workUrl(slug), metadata: { slug }, ...(title ? { title } : {}) },
            chapters: chapters.map(({ url: chapterUrl, number }): LocalChapterMatch => {
              const value = path(chapterUrl);
              const parts = value === undefined ? undefined : chapter.exec(value);
              const id = parts
                ? decode(parts[1]!) === slug
                  ? decode(parts[2]!)
                  : undefined
                : value !== undefined && SEGMENT.test(value) && !/^[a-z][a-z0-9+.-]*:/i.test(chapterUrl.trim())
                  ? decode(value)
                  : undefined;

              if (id) return { url: chapterUrl, chapter: { id } };

              return number ? { url: chapterUrl, number } : { url: chapterUrl, unmatched: true };
            }),
          };
        }),
      };
    },
    async toUpstream({ works }, options) {
      options?.signal?.throwIfAborted();

      return {
        works: works.map(({ key, manga, chapters }) => {
          const slug = SEGMENT.test(manga.id) ? encodeURIComponent(manga.id) : undefined;

          return {
            key,
            url: slug ? `/${sub}/${slug}/` : null,
            chapters: chapters.map(({ id }) => {
              const value = SEGMENT.test(id) ? encodeURIComponent(id) : undefined;

              return { id, url: slug && value ? (chapterUrlForm === 'slug' ? value : `/${sub}/${slug}/${value}/`) : null };
            }),
          };
        }),
      };
    },
  };
}
