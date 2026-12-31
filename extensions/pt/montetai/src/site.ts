// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/montetai (MonteTai.kt), 8ca05b73ada878e8619bd9ed342171bffda107f4;
// Keiyoushi/Tachiyomi contributors.
// Changes: the site's address forms as TypeScript helpers: decoded slugs, links read on the site's hosts only, and
// the `/media/<post id>/` cover path of the upstream `POST_ID_REGEX`.

export const SITE = 'https://montetaiscanlator.xyz';

const HOSTS = new Set(['montetaiscanlator.xyz', 'www.montetaiscanlator.xyz']);
const SEGMENT = /^[^/?#\s]+$/;
/** Covers live under the work's post ID (upstream `POST_ID_REGEX`). */
const POST_ID = /\/media\/(\d+)\//;
/** Work paths before (`/manga/`, the madara theme) and after (`/obra/`) the site's redesign (upstream `SERIES_PATHS`). */
const SERIES_PATHS = new Set(['obra', 'manga']);

/** A decoded path segment usable as an ID, or undefined. */
export function segment(value: string | undefined): string | undefined {
  if (!value) return undefined;

  try {
    const decoded = decodeURIComponent(value);

    return SEGMENT.test(decoded) ? decoded : undefined;
  } catch {
    return undefined;
  }
}

/** Absolute http(s) URL of `href` on the site's hosts, resolved against `base`, or undefined. */
export function siteUrl(href: string | undefined, base = `${SITE}/`): URL | undefined {
  if (!href) return undefined;

  try {
    const url = new URL(href, base);

    return ['http:', 'https:'].includes(url.protocol) && HOSTS.has(url.hostname) && !url.username && !url.password ? url : undefined;
  } catch {
    return undefined;
  }
}

/** Absolute http(s) URL without credentials, on any host (covers and pages live on the CDN), or undefined. */
export function httpUrl(value: string | undefined, base: string): string | undefined {
  if (!value?.trim()) return undefined;

  try {
    const url = new URL(value.trim(), base);

    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Slugs of a `/obra/<slug>/[<chapter>/]` or `/manga/<slug>/[<chapter>/]` path on the site, or undefined. */
export function seriesPath(href: string | undefined): { slug: string; chapter?: string } | undefined {
  const url = siteUrl(href);
  const parts = url?.pathname.split('/').filter(Boolean) ?? [];

  if (parts.length < 2 || parts.length > 3 || !SERIES_PATHS.has(parts[0]!)) return undefined;
  const slug = segment(parts[1]);
  const chapter = parts[2] === undefined ? undefined : segment(parts[2]);

  if (!slug || (parts.length === 3 && !chapter)) return undefined;

  return chapter ? { slug, chapter } : { slug };
}

/** Post ID in a cover address (`/media/<post id>/`), or undefined. */
export const postIdOf = (cover: string | undefined) => (cover ? POST_ID.exec(cover)?.[1] : undefined);

export const workUrl = (slug: string) => `${SITE}/obra/${encodeURIComponent(slug)}/`;
export const chapterUrl = (slug: string, chapter: string) => `${SITE}/obra/${encodeURIComponent(slug)}/${encodeURIComponent(chapter)}/`;

/**
 * Upstream library paths: a series without a cover, so without a post ID, keeps its `/obra/` path (upstream `storedUrl`),
 * and chapters the paths from before the site moved them to `/obra/`.
 */
export const upstreamWorkPath = (slug: string) => `/obra/${encodeURIComponent(slug)}/`;
export const upstreamChapterPath = (slug: string, chapter: string) => `/manga/${encodeURIComponent(slug)}/${encodeURIComponent(chapter)}/`;
