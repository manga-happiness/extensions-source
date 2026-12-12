// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire/.../Dto.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript response types with explicit validation, SDK models with textual IDs and opaque
// metadata, ISO UTC dates, and plain-text synopsis paragraphs read with the SDK HTML helpers.
import { htmlText, parseHtml, selectAll, sourceIdText, SourceError } from '@manga-happiness/extractor-sdk';
import type { Chapter, Manga } from '@manga-happiness/extractor-sdk';

export interface ApiMeta {
  lastPage?: number;
  hasNext?: boolean;
}

export interface ApiResponse<T> {
  items: T[];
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
  hid: string;
  slug?: string | null;
  title: string;
  poster?: PosterDto | null;
}

export interface EntityDto {
  title: string;
}

export interface MangaDetailsDto extends MangaDto {
  type?: string | null;
  status?: string | null;
  synopsisHtml?: string | null;
  authors?: EntityDto[] | null;
  artists?: EntityDto[] | null;
  genres?: EntityDto[] | null;
  themes?: EntityDto[] | null;
}

export interface VolumeDto {
  id: number;
  number: number;
  name?: string | null;
  chapterCount: number;
  language: string;
}

export interface ChapterDto {
  id: number;
  number: number;
  name?: string | null;
  createdAt?: number | null;
  type?: string | null;
}

export interface PagesResponse {
  data: { pages: Array<{ url: string }> };
}

const CHAPTER_NUMBER = /(?<=\b(?:ch(?:\.|apter)?|ep(?:\.|isode)?)\s?)\d+(?:\.\d+)?/i;

export function invalid(message: string): SourceError {
  return new SourceError('INVALID_RESPONSE', message);
}

/** `ApiResponse<T>`: a list of items, or the response shape changed. */
export function itemsOf<T>(value: unknown, what: string): ApiResponse<T> {
  const response = value as Partial<ApiResponse<T>> | null;

  if (typeof response !== 'object' || response === null || !Array.isArray(response.items)) {
    throw invalid(`MangaFire ${what} response has no item list`);
  }

  return response as ApiResponse<T>;
}

function integer(value: unknown, field: string): string {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw invalid(`MangaFire ${field} must be an integer`);

  return String(value);
}

function finite(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw invalid(`MangaFire ${field} must be a number`);

  return value;
}

/** Kotlin `Float.toString().removeSuffix(".0")` for the decimal values the API sends. */
export function chapterNumberText(value: number): string {
  return String(value);
}

/** The canonical work path upstream stores: `/title/{hid}-{slug}`. */
export function titlePath(hid: string, slug?: string | null): string {
  return `/title/${hid}${slug ? `-${slug}` : ''}`;
}

const cover = (poster: PosterDto | null | undefined) => poster?.large ?? poster?.medium ?? poster?.small ?? undefined;

export function toManga(dto: MangaDto, sourceId: string, site: string): Manga {
  const hid = sourceIdText(dto.hid, 'hid');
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

export function toMangaDetails(dto: MangaDetailsDto, sourceId: string, site: string): Manga {
  const titles = (entities: EntityDto[] | null | undefined) => (entities ?? []).map((entity) => sourceIdText(entity.title, 'entity title'));
  const authors = titles(dto.authors);
  const artists = titles(dto.artists);
  const genres = [
    ...(dto.type ? [dto.type.charAt(0).toUpperCase() + dto.type.slice(1)] : []),
    ...titles(dto.genres),
    ...titles(dto.themes),
  ];
  const description = dto.synopsisHtml ? synopsis(dto.synopsisHtml) : '';

  return {
    ...toManga(dto, sourceId, site),
    status: STATUS[dto.status?.toLowerCase() ?? ''] ?? 'unknown',
    ...(authors.length ? { authors } : {}),
    ...(artists.length ? { artists } : {}),
    ...(genres.length ? { genres } : {}),
    ...(description ? { description } : {}),
  };
}

export function toVolumeChapter(dto: VolumeDto, manga: Manga, mangaUrl: string): Chapter {
  const volumeId = integer(dto.id, 'volume id');
  const number = chapterNumberText(finite(dto.number, 'volume number'));

  return {
    sourceId: manga.sourceId,
    id: `volume-${volumeId}`,
    mangaId: manga.id,
    name: `Vol. ${number}${dto.name?.trim() ? ` - ${dto.name}` : ''}`,
    number,
    scanlator: `${finite(dto.chapterCount, 'chapter count')} chapters`,
    url: `${mangaUrl}/volume/${volumeId}`,
    metadata: { kind: 'volume', volumeId },
  };
}

export function toChapter(dto: ChapterDto, manga: Manga, mangaUrl: string, langCode: string): Chapter {
  const chapterId = integer(dto.id, 'chapter id');
  const urlNumber = chapterNumberText(finite(dto.number, 'chapter number'));
  const name = dto.name?.trim() ? dto.name : undefined;
  const extracted = name ? CHAPTER_NUMBER.exec(name)?.[0] : undefined;
  const chapter: Chapter = {
    sourceId: manga.sourceId,
    id: chapterId,
    mangaId: manga.id,
    name: !name ? `Ch. ${urlNumber}` : extracted ? name : `Ch. ${urlNumber} - ${name}`,
    number: extracted ?? urlNumber,
    scanlator: dto.type ?? 'Unknown',
    url: `${mangaUrl}/${chapterId}-chapter-${urlNumber}-${langCode}`,
    metadata: { kind: 'chapter', chapterId, urlNumber },
  };

  if (dto.createdAt !== undefined && dto.createdAt !== null) {
    const date = new Date(finite(dto.createdAt, 'chapter date') * 1000);

    if (Number.isNaN(date.getTime())) throw invalid('MangaFire chapter date is out of range');
    chapter.uploadedAt = date.toISOString();
  }

  return chapter;
}

/** `mergeChapters`: one chapter per number, official or unofficial first as preferred, newest number first. */
export function mergeChapters(chapters: Chapter[], preferOfficial: boolean): Chapter[] {
  const official = (chapter: Chapter) => chapter.scanlator?.toLowerCase() === 'official';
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
