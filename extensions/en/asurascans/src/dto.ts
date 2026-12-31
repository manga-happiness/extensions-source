// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/en/asurascans (Dto.kt and the Astro helpers of AsuraScans.kt),
// 8ca05b73ada878e8619bd9ed342171bffda107f4; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript DTO shapes, typed SourceError failures, SDK HTML helpers instead of Jsoup, UTC ISO dates,
// an injected clock for early-access locks and public SDK catalog models instead of SManga/SChapter.
import { htmlAttribute, htmlText, parseHtml, selectAll, SourceError } from '@manga-happiness/extractor-sdk';
import type { HtmlNode, JsonValue, Manga } from '@manga-happiness/extractor-sdk';

export interface DataDto<T> {
  data?: T | null;
  meta?: { has_more?: boolean } | null;
}

export interface MangaDto {
  public_url: string;
  slug: string;
  title: string;
  cover?: string | null;
  coverUrl?: string | null;
}

export interface GenreDto {
  name: string;
  slug: string;
}

export interface CreatorsDto {
  artists: string[];
  authors: string[];
}

export interface MangaDetailsDto {
  title: string;
  coverUrl?: string | null;
  author?: string | null;
  artist?: string | null;
  description?: string | null;
  rating?: number | null;
  bookmarkCount?: number | null;
  type?: string | null;
  popularityRank?: number | null;
  alternativeTitles?: string | null;
  genres?: GenreDto[] | null;
  status?: string | null;
}

export interface MangaUrlDto {
  publicUrl: string;
  seriesSlug: string;
}

export interface ChapterDto {
  number: number;
  title?: string | null;
  created_at?: string | null;
  is_premium?: boolean | null;
  is_locked?: boolean | null;
  early_access_until?: string | null;
  series_slug?: string | null;
}

export interface PageDto {
  url: string;
  tiles?: number[] | null;
  tile_cols?: number | null;
  tile_rows?: number | null;
}

/** A path segment as it appears in the site's URLs (already percent-encoded, never a separator). */
const SEGMENT = /^[A-Za-z0-9._~%-]+$/;

export function slugText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !SEGMENT.test(value) || value === '.' || value === '..') {
    throw new SourceError('INVALID_RESPONSE', `Asura Scans ${field} is not a URL segment`, { field });
  }

  return value;
}

/** Last path segment of a public URL such as `/comics/<slug>-<random>`: the site's current random slug. */
export function randomSlug(publicUrl: unknown, site: string): string {
  if (typeof publicUrl !== 'string') throw new SourceError('INVALID_RESPONSE', 'Asura Scans public URL is missing');
  let segments: string[];

  try {
    segments = new URL(publicUrl, site).pathname.split('/').filter(Boolean);
  } catch {
    throw new SourceError('INVALID_RESPONSE', 'Asura Scans public URL is invalid');
  }

  return slugText(segments.at(-1), 'public URL');
}

/** Upstream `unwrapAstro`: Astro serializes each prop value as `[type, value]`. */
export function unwrapAstro(value: JsonValue): JsonValue {
  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    if (value.length === 1 && Number.isInteger(value[0])) return null;
    if (value.length === 2 && Number.isInteger(value[0])) return unwrapAstro(value[1]!);

    return value.map(unwrapAstro);
  }

  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, unwrapAstro(entry)]));
  }

  return value;
}

/** Upstream `extractAstroProp`: the first element whose `props` attribute mentions every key, unwrapped. */
export function astroProp<T>(root: HtmlNode, url: string, ...keys: string[]): T {
  const props = selectAll(root, '[props]')
    .map((element) => htmlAttribute(element, 'props') ?? '')
    .find((value) => keys.every((key) => value.includes(key)));

  if (props === undefined) {
    throw new SourceError('INVALID_RESPONSE', `Asura Scans page has no prop with ${keys.join(', ')}`, { url });
  }

  let parsed: JsonValue;

  try {
    parsed = JSON.parse(props) as JsonValue;
  } catch {
    throw new SourceError('INVALID_RESPONSE', 'Asura Scans page props are not JSON', { url });
  }

  const unwrapped = unwrapAstro(parsed);

  if (unwrapped === null || typeof unwrapped !== 'object' || Array.isArray(unwrapped)) {
    throw new SourceError('INVALID_RESPONSE', 'Asura Scans page props changed', { url });
  }

  return unwrapped as T;
}

function compact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;

  return String(value);
}

/**
 * Upstream `Jsoup.parseBodyFragment(description).toMarkdown()` as plain text: one paragraph per `<p>`. The site also
 * sends a last paragraph closed without having been opened, so the text is cut at the tags and each piece is parsed
 * inside an element, never as a fragment that may start with a closing tag.
 */
function descriptionText(html: string): string {
  return html
    .split(/<\/?p(?:\s[^>]*)?>/i)
    .map((piece) => htmlText(parseHtml(`<div>${piece}</div>`)))
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Rank, rating and bookmarks, which upstream keeps in fields the SDK does not have, then the description text.
 * Alternative titles go to `alternateTitles` instead.
 */
export function detailsDescription(dto: MangaDetailsDto): string {
  const parts: string[] = [];
  const metadata = [
    dto.popularityRank != null ? `Rank: #${dto.popularityRank}` : undefined,
    dto.rating != null ? `Rating: ${dto.rating.toFixed(2)}` : undefined,
    dto.bookmarkCount != null ? `Bookmarks: ${compact(dto.bookmarkCount)}` : undefined,
  ].filter((entry): entry is string => entry !== undefined);

  if (metadata.length) parts.push(metadata.join(' • '));
  const text = dto.description ? descriptionText(dto.description) : '';

  if (text) parts.push(text);

  return parts.join('\n\n');
}

export function alternativeTitles(dto: MangaDetailsDto): string[] {
  const value = dto.alternativeTitles;

  if (!value) return [];

  return (value.includes('•') ? value.split('•') : value.split(',')).map((title) => title.trim()).filter(Boolean);
}

export function detailsStatus(value: string | null | undefined): NonNullable<Manga['status']> {
  switch (value?.toLowerCase()) {
    case 'ongoing':
      return 'ongoing';
    case 'completed':
      return 'completed';
    case 'hiatus':
      return 'hiatus';
    case 'dropped':
    case 'axed':
      return 'cancelled';
    default:
      return 'unknown';
  }
}

export function detailsGenres(dto: MangaDetailsDto): string[] {
  return [...(dto.type ? [dto.type.charAt(0).toUpperCase() + dto.type.slice(1)] : []), ...(dto.genres ?? []).map((genre) => genre.name)];
}

/** Upstream `ChapterDto.isLocked`: premium, or early access that has not ended yet. */
export function chapterLocked(dto: ChapterDto, now: number): boolean {
  if (dto.is_premium === true || dto.is_locked === true) return true;
  if (!dto.early_access_until) return false;
  const until = Date.parse(dto.early_access_until);

  return Number.isFinite(until) && until > now;
}

/** Upstream `number.toString().removeSuffix(".0")`. */
export function chapterNumber(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new SourceError('INVALID_RESPONSE', 'Asura Scans chapter number is invalid');
  }

  return String(value);
}

export function chapterDate(value: string | null | undefined): string | undefined {
  // Kotlin `Instant.parse` needs an explicit offset; anything else has no upload date upstream either.
  if (!value || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return undefined;
  const time = Date.parse(value);

  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}
