// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire/.../Dto.kt,
// 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript response types with explicit validation, SDK models with textual IDs and opaque
// metadata, ISO UTC dates, a plain-text description instead of `MarkdownDescription` (rating and year,
// synopsis paragraphs read with the SDK HTML helpers, site links) and alternative titles as
// `alternateTitles`; malformed optional extras are ignored instead of failing the details. The SDK has no
// content rating or tracker fields, so those are not mapped. Formats as genres and volume covers as chapter
// thumbnails (without the aspect ratio, which the SDK does not carry) follow a8f1fea0d8e43c73ad87c4cd2bb986a464fd162c.
import { htmlText, parseHtml, selectAll, sourceIdText, SourceError } from '@manga-happiness/extractor-sdk';
import type { Chapter, Manga } from '@manga-happiness/extractor-sdk';

/** The API generation that issued a chapter reference; earlier references carry numeric IDs the site no longer knows. */
export const REFERENCE_API = 'v2';

export interface ApiMeta {
  last_page?: number;
  has_more?: boolean;
}

export interface ApiResponse<T> {
  data: T[];
  meta?: ApiMeta | null;
}

export interface TagDto {
  id: number | string;
  type: string;
}

export interface PosterDto {
  small?: string | null;
  medium?: string | null;
  large?: string | null;
}

export interface MangaDto {
  id: string;
  slug?: string | null;
  title: string;
  poster?: PosterDto | null;
}

export interface EntityDto {
  name: string;
}

export interface MangaDetailsDto extends MangaDto {
  type?: string | null;
  status?: string | null;
  synopsis_html?: string | null;
  authors?: EntityDto[] | null;
  artists?: EntityDto[] | null;
  genres?: EntityDto[] | null;
  themes?: EntityDto[] | null;
  demographics?: EntityDto[] | null;
  formats?: EntityDto[] | null;
  year?: unknown;
  /** `{ average, count }`. */
  rating?: unknown;
  alt_titles?: unknown;
  /** A list of `{ site, name, url }`. */
  links?: unknown;
}

export interface VolumeDto {
  id: string;
  number: number;
  name?: string | null;
  poster_url?: string | null;
}

export interface ChapterDto {
  id: string;
  number: number;
  name?: string | null;
  created_at?: number | null;
  type?: string | null;
}

export interface PagesResponse {
  data: { pages: { items: Array<{ url: string }> } };
}

/** A work, chapter or volume ID of the API: letters and digits only, so it is one path segment. */
export const API_ID = /^[A-Za-z0-9]+$/;

export function invalid(message: string): SourceError {
  return new SourceError('INVALID_RESPONSE', message);
}

/** `ApiResponse<T>`: a `data` list, or the response shape changed. */
export function itemsOf<T>(value: unknown, what: string): ApiResponse<T> {
  const response = value as Partial<ApiResponse<T>> | null;

  if (typeof response !== 'object' || response === null || !Array.isArray(response.data)) {
    throw invalid(`MangaFire ${what} response has no item list`);
  }

  return response as ApiResponse<T>;
}

function apiId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !API_ID.test(value)) throw invalid(`MangaFire ${field} is invalid`);

  return value;
}

function finite(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw invalid(`MangaFire ${field} must be a number`);

  return value;
}

/** Kotlin `Float.toString().removeSuffix(".0")` for the decimal values the API sends. */
export function chapterNumberText(value: number): string {
  return String(value);
}

/** The canonical work path upstream stores: `/title/{id}-{slug}`. */
export function titlePath(hid: string, slug?: string | null): string {
  return `/title/${hid}${slug ? `-${slug}` : ''}`;
}

const cover = (poster: PosterDto | null | undefined) => poster?.large ?? poster?.medium ?? poster?.small ?? undefined;

export function toManga(dto: MangaDto, sourceId: string, site: string): Manga {
  const hid = apiId(dto.id, 'title id');
  const coverUrl = cover(dto.poster);

  return {
    sourceId,
    id: hid,
    title: sourceIdText(dto.title, 'title'),
    url: `${site}${titlePath(hid, dto.slug)}`,
    metadata: { hid, ...(dto.slug ? { slug: dto.slug } : {}) },
    ...(coverUrl ? { coverUrl } : {}),
  };
}

function synopsis(html: string): string {
  const document = parseHtml(html);
  const paragraphs = selectAll(document, 'p').map(htmlText).filter(Boolean);

  return paragraphs.length ? paragraphs.join('\n\n') : htmlText(document);
}

const STATUS: Record<string, NonNullable<Manga['status']>> = {
  releasing: 'ongoing',
  finished: 'completed',
  on_hiatus: 'hiatus',
  discontinued: 'cancelled',
};

/** `BigDecimal(value).setScale(2, HALF_UP).stripTrailingZeros()` for the positive scores the API sends. */
function ratingText(value: number): string {
  return String(Number(`${Math.round(Number(`${value}e2`))}e-2`));
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The average with its votes, only when someone voted, as upstream `rating(rating.takeIf { it.count > 0 }?.average)`. */
function ratingLine(rating: unknown): string | undefined {
  if (!isRecord(rating)) return undefined;
  const { average, count } = rating;

  if (typeof average !== 'number' || !Number.isFinite(average)) return undefined;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count <= 0) return undefined;

  return `Rating: ${ratingText(average)}/10 (${count} ${count === 1 ? 'vote' : 'votes'})`;
}

/** Upstream `links(links.map { it.name to it.url })`: every link with a name and an address, in API order. */
function siteLinks(links: unknown): string[] {
  if (!Array.isArray(links)) return [];

  return links.flatMap((link) => {
    if (!isRecord(link)) return [];
    const { name, url } = link;

    return typeof name === 'string' && name.trim() && typeof url === 'string' && url.trim() ? [`- ${name.trim()}: ${url.trim()}`] : [];
  });
}

/** Upstream `altTitles`: trimmed, without blanks and repeats. */
export function alternateTitles(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return [...new Set(value.filter((title): title is string => typeof title === 'string').map((title) => title.trim()))].filter(Boolean);
}

/**
 * Upstream `MarkdownDescription.Builder()` as plain text, in its order: the rating and year (one line each), the
 * synopsis paragraphs, then the site links. Alternative titles go to `alternateTitles` instead.
 */
export function detailsDescription(dto: MangaDetailsDto): string {
  const header = [
    ratingLine(dto.rating),
    typeof dto.year === 'number' && Number.isSafeInteger(dto.year) ? `Year: ${dto.year}` : undefined,
  ].filter((line): line is string => line !== undefined);
  const links = siteLinks(dto.links);

  return [header.join('\n'), dto.synopsis_html ? synopsis(dto.synopsis_html) : '', links.length ? `Links:\n${links.join('\n')}` : '']
    .filter(Boolean)
    .join('\n\n');
}

export function toMangaDetails(dto: MangaDetailsDto, sourceId: string, site: string): Manga {
  const names = (entities: EntityDto[] | null | undefined) => (entities ?? []).map((entity) => sourceIdText(entity.name, 'entity name'));
  const authors = names(dto.authors);
  const artists = names(dto.artists);
  const genres = [
    ...(dto.type ? [dto.type.charAt(0).toUpperCase() + dto.type.slice(1)] : []),
    ...names(dto.genres),
    ...names(dto.demographics),
    ...names(dto.themes),
    ...names(dto.formats),
  ];
  const description = detailsDescription(dto);
  const alternates = alternateTitles(dto.alt_titles);

  return {
    ...toManga(dto, sourceId, site),
    status: STATUS[dto.status?.toLowerCase() ?? ''] ?? 'unknown',
    ...(alternates.length ? { alternateTitles: alternates } : {}),
    ...(authors.length ? { authors } : {}),
    ...(artists.length ? { artists } : {}),
    ...(genres.length ? { genres } : {}),
    ...(description ? { description } : {}),
  };
}

/** `VolumeDto.toSChapter`: `Vol. {number}` with the name after it and its cover as thumbnail; the reader page is `{work}/volume/{id}`. */
export function toVolumeChapter(dto: VolumeDto, manga: Manga, mangaUrl: string): Chapter {
  const volumeId = apiId(dto.id, 'volume id');
  const number = chapterNumberText(finite(dto.number, 'volume number'));

  return {
    sourceId: manga.sourceId,
    id: `volume-${volumeId}`,
    mangaId: manga.id,
    name: `Vol. ${number}${dto.name?.trim() ? ` - ${dto.name}` : ''}`,
    number,
    url: `${mangaUrl}/volume/${volumeId}`,
    ...(typeof dto.poster_url === 'string' && dto.poster_url.trim() ? { thumbnailUrl: dto.poster_url.trim() } : {}),
    metadata: { kind: 'volume', volumeId, api: REFERENCE_API },
  };
}

/** `ChapterDto.toSChapter`: the site's number, `Ch. {number}` with the name after it, the type as scanlator. */
export function toChapter(dto: ChapterDto, manga: Manga, mangaUrl: string): Chapter {
  const chapterId = apiId(dto.id, 'chapter id');
  const number = chapterNumberText(finite(dto.number, 'chapter number'));
  const chapter: Chapter = {
    sourceId: manga.sourceId,
    id: chapterId,
    mangaId: manga.id,
    name: `Ch. ${number}${dto.name?.trim() ? ` - ${dto.name}` : ''}`,
    number,
    ...(typeof dto.type === 'string' && dto.type.trim() ? { scanlator: dto.type } : {}),
    url: `${mangaUrl}/chapter/${chapterId}`,
    metadata: { kind: 'chapter', chapterId, api: REFERENCE_API },
  };

  if (dto.created_at !== undefined && dto.created_at !== null) {
    const date = new Date(finite(dto.created_at, 'chapter date') * 1000);

    if (Number.isNaN(date.getTime())) throw invalid('MangaFire chapter date is out of range');
    chapter.uploadedAt = date.toISOString();
  }

  return chapter;
}

/** `mergeChapters`: one chapter per number, official (`type` "official") or unofficial first as preferred, newest number first. */
export function mergeChapters(chapters: Chapter[], preferOfficial: boolean): Chapter[] {
  const official = (chapter: Chapter) => chapter.scanlator === 'official';
  const rank = (chapter: Chapter) => ((preferOfficial ? !official(chapter) : official(chapter)) ? 1 : 0);
  const seen = new Set<number>();

  return [...chapters]
    .sort((left, right) => rank(left) - rank(right))
    .filter((chapter) => {
      const number = Number(chapter.number);

      if (seen.has(number)) return false;
      seen.add(number);

      return true;
    })
    .sort((left, right) => Number(right.number) - Number(left.number));
}
