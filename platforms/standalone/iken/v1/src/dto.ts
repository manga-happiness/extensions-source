// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/iken (Dto.kt), 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript DTOs with explicit shape checks, textual IDs, ISO-8601 UTC dates, the SDK HTML text helper and the
// chapter `featuredImage` as the SDK `thumbnailUrl` (without upstream's aspect ratio, which the SDK does not carry).
import { htmlText, parseHtml, SourceError, sourceIdText } from '@manga-happiness/extractor-sdk';
import type { Chapter, Manga } from '@manga-happiness/extractor-sdk';

export interface GenreDto {
  id: number;
  name: string;
}

export interface ChapterDto {
  id: number;
  slug: string;
  number: number | string;
  title?: string | null;
  createdAt: string;
  isLocked?: boolean | null;
  isTimeLocked?: boolean | null;
  mangaPost?: { slug?: string | null } | null;
  price?: number | null;
  chapterPurchased?: boolean | null;
  featuredImage?: string | null;
}

export interface MangaDto {
  id: number;
  slug: string;
  postTitle: string;
  postContent?: string | null;
  isNovel?: boolean | null;
  featuredImage?: string | null;
  alternativeTitles?: string | null;
  author?: string | null;
  artist?: string | null;
  seriesType?: string | null;
  seriesStatus?: string | null;
  genres?: GenreDto[] | null;
  chapters?: ChapterDto[] | null;
}

export interface SearchResponse {
  posts: MangaDto[];
  totalCount: number;
}

export interface PostsResponse {
  novelPosts: Array<{ id: number }>;
  novelTotalCount: number;
}

export interface DetailsResponse {
  totalChapterCount?: number | null;
  post: MangaDto;
}

export interface ChaptersResponse {
  post: { chapters: ChapterDto[] };
}

export interface PageResponse {
  chapter: {
    images: Array<{ url: string; order?: number | null }>;
    isPermanentlyLocked?: boolean;
    isLockedByCoins?: boolean;
    isShortLinkLocked?: boolean;
  };
}

/** Upstream integer ID as text; a missing or fractional ID is a changed response, never coerced. */
export function integerId(value: unknown, field = 'id'): string {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new SourceError('INVALID_RESPONSE', `${field} must be a non-negative integer`);
  }

  return String(value);
}

export function isNovel(dto: MangaDto): boolean {
  return dto.isNovel === true || dto.seriesType?.toLowerCase() === 'novel';
}

/** Upstream `Chapter.isLocked()`: `price` defaults to 0 and `chapterPurchased` to false, a null price counts as paid. */
export function isLockedChapter(dto: ChapterDto): boolean {
  const price = dto.price === undefined ? 0 : dto.price;
  const purchased = dto.chapterPurchased === undefined ? false : dto.chapterPurchased;

  return dto.isLocked === true || dto.isTimeLocked === true || (purchased === false && price !== 0);
}

function description(dto: MangaDto): string {
  const parts: string[] = [];

  if (dto.postContent) parts.push(htmlText(parseHtml(dto.postContent.replaceAll('\n', '<br>'))));
  if (dto.alternativeTitles) parts.push(`\n\nAlternative Names: ${dto.alternativeTitles}`);

  return parts.join('').trim();
}

function status(value: string | null | undefined): NonNullable<Manga['status']> {
  switch (value) {
    case 'ONGOING':
    case 'COMING_SOON':
    case 'MASS_RELEASED':
      return 'ongoing';
    case 'COMPLETED':
      return 'completed';
    case 'CANCELLED':
    case 'DROPPED':
      return 'cancelled';
    default:
      return 'unknown';
  }
}

const typeGenres: Record<string, string> = { MANGA: 'Manga', MANHUA: 'Manhua', MANHWA: 'Manhwa' };

export function toManga(sourceId: string, baseUrl: string, dto: MangaDto): Manga {
  const id = integerId(dto.id, 'post id');
  const slug = sourceIdText(dto.slug, 'post slug');
  const genres = [
    ...new Set([
      ...(dto.seriesType && typeGenres[dto.seriesType] ? [typeGenres[dto.seriesType]!] : []),
      ...(dto.genres ?? []).map((genre) => sourceIdText(genre.name, 'genre name')),
    ]),
  ];
  const text = description(dto);

  return {
    sourceId,
    id,
    title: sourceIdText(dto.postTitle, 'post title'),
    url: `${baseUrl}/series/${slug}`,
    metadata: { id, slug },
    genres,
    status: status(dto.seriesStatus),
    ...(dto.featuredImage ? { coverUrl: dto.featuredImage } : {}),
    ...(dto.author ? { authors: [dto.author] } : {}),
    ...(dto.artist ? { artists: [dto.artist] } : {}),
    ...(text ? { description: text } : {}),
  };
}

const ZONED_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

export function toChapter(sourceId: string, baseUrl: string, manga: Pick<Manga, 'id'>, seriesSlug: string, dto: ChapterDto): Chapter {
  const id = integerId(dto.id, 'chapter id');
  const slug = sourceIdText(dto.slug, 'chapter slug');
  const locked = isLockedChapter(dto);

  if (typeof dto.number !== 'number' && (typeof dto.number !== 'string' || !dto.number)) {
    throw new SourceError('INVALID_RESPONSE', 'chapter number must be a number or text');
  }

  const number = String(dto.number);
  const chapter: Chapter = {
    sourceId,
    id,
    mangaId: manga.id,
    name: `${locked ? '🔒 ' : ''}Chapter ${number}${dto.title?.trim() ? ` - ${dto.title}` : ''}`,
    number,
    url: `${baseUrl}/series/${seriesSlug}/${slug}`,
    metadata: { id, seriesSlug, slug, ...(locked ? { locked: true } : {}) },
  };

  // Upstream `featuredImage?.takeUnless { it.isEmpty() }`; the host drops an address that is not public HTTP(S).
  if (typeof dto.featuredImage === 'string' && dto.featuredImage) {
    chapter.thumbnailUrl = dto.featuredImage;
  }

  // Upstream `Instant.parseOrNull`: a date without an offset or an invalid one is left out.
  if (typeof dto.createdAt === 'string' && ZONED_INSTANT.test(dto.createdAt) && Number.isFinite(Date.parse(dto.createdAt))) {
    chapter.uploadedAt = new Date(dto.createdAt).toISOString();
  }

  return chapter;
}
