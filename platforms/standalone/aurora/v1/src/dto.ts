// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/aurora/Dto.kt, ef952a64df831c33c29c276d9c283b4cd7633ce1;
// Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript readers that validate the flight/JSON-LD values, SDK models with alternate titles as a field
// instead of Markdown, and dates resolved to UTC midnight.
import { SourceError } from '@manga-happiness/extractor-sdk';
import type { Chapter, Manga } from '@manga-happiness/extractor-sdk';
import { hasKeys } from './next-js.js';

/** `SeriesDto`: `series` (catalogue) or `updates` (latest). */
export const seriesPredicate = hasKeys(['series', 'updates']);
/** `MangaDto`: `title`/`name` and `slug`/`url`. */
export const mangaPredicate = hasKeys(['title', 'name'], ['slug', 'url']);
/** `ChapterListDto`: `serieSlug`/`slug` and `chapters`. */
export const chapterListPredicate = hasKeys(['serieSlug', 'slug'], ['chapters']);
/** `PagesDto`: `pages`. */
export const pagesPredicate = hasKeys(['pages']);

export interface AuroraManga {
  title: string;
  coverUrl?: string;
  /** Last path segment of the work URL. */
  slug: string;
  /** Lower-case first path segment of the work URL (`manga`, `manhwa`...), when known. */
  type?: string;
  alternateName?: string;
  description?: string;
  author?: string;
  genres: string[];
}

export interface AuroraChapter {
  id: string;
  number: string;
  releaseDate?: string;
}

type JsonRecord = Record<string, unknown>;

const invalid = (message: string) => new SourceError('INVALID_RESPONSE', message);
const isRecord = (value: unknown): value is JsonRecord => typeof value === 'object' && value !== null && !Array.isArray(value);
const pick = (record: JsonRecord, ...names: string[]) =>
  names.map((name) => record[name]).find((value) => value !== undefined && value !== null);
const decode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};
const text = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : undefined);

/** Absolute HTTP(S) URL, or undefined (`toHttpUrlOrNull`). */
function httpUrl(value: string): URL | undefined {
  if (!/^https?:\/\//i.test(value)) return undefined;

  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

/** Reads a `MangaDto` from the catalogue flight data or the `ComicSeries` JSON-LD of a work page. */
export function readManga(value: unknown): AuroraManga {
  if (!isRecord(value)) throw invalid('Aurora work entry is not an object');
  const title = text(pick(value, 'title', 'name'));
  const slug = text(pick(value, 'slug', 'url'));

  if (!title || !slug) throw invalid('Aurora work entry lacks a title or URL');
  const location = httpUrl(slug);
  const segments = location?.pathname.split('/').filter(Boolean) ?? [];
  const type = (segments[0] ?? text(value.type))?.toLowerCase();
  const author = isRecord(value.author) ? text(value.author.name) : undefined;
  const genre = Array.isArray(value.genre) ? value.genre.map(text).filter((name): name is string => !!name) : [];
  const coverUrl = text(pick(value, 'coverUrl', 'image'));
  const alternateName = text(value.alternateName);
  const description = text(value.description);
  const last = location ? segments.at(-1) : slug;

  if (!last) throw invalid('Aurora work URL has no slug');

  return {
    title,
    slug: location ? decode(last) : last,
    genres: genre,
    ...(type ? { type } : {}),
    ...(coverUrl ? { coverUrl } : {}),
    ...(alternateName ? { alternateName } : {}),
    ...(description ? { description } : {}),
    ...(author ? { author } : {}),
  };
}

/** Reads the `series`/`updates` list of a `SeriesDto`. */
export function readSeries(value: unknown): AuroraManga[] {
  const list = isRecord(value) ? pick(value, 'series', 'updates') : undefined;

  if (!Array.isArray(list)) throw invalid('Aurora catalogue list changed');

  return list.map(readManga);
}

/** Reads a `ChapterListDto`. */
export function readChapterList(value: unknown): { slug: string; chapters: AuroraChapter[] } {
  const record = isRecord(value) ? value : {};
  const slug = text(pick(record, 'serieSlug', 'slug'));

  if (!slug || !Array.isArray(record.chapters)) throw invalid('Aurora chapter list changed');

  return {
    slug,
    chapters: record.chapters.map((chapter) => {
      const id = isRecord(chapter) ? text(chapter.id) : undefined;
      const number = isRecord(chapter) ? text(chapter.number) : undefined;
      const releaseDate = isRecord(chapter) ? text(chapter.releaseDate) : undefined;

      if (!id || !number) throw invalid('Aurora chapter entry lacks an ID or number');

      return { id, number, ...(releaseDate ? { releaseDate } : {}) };
    }),
  };
}

/** Reads the encrypted image URLs of a `PagesDto`. */
export function readPages(value: unknown): string[] {
  const pages = isRecord(value) ? value.pages : undefined;

  if (!Array.isArray(pages)) throw invalid('Aurora page list changed');

  return pages.map((page) => {
    const url = isRecord(page) ? text(page.url) : undefined;

    if (!url) throw invalid('Aurora page entry lacks its URL');

    return url;
  });
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/**
 * Parses `d 'de' MMM 'de' yyyy` in pt-BR (`5 de jan. de 2026`) to an ISO instant at UTC midnight, or undefined
 * when the text does not match, like `tryParseDate` returning 0.
 */
export function parseReleaseDate(value: string | undefined): string | undefined {
  const match = /^\s*(\d{1,2}) de ([a-zç]{3})[a-zç]*\.? de (\d{4})\s*$/i.exec(value ?? '');
  const month = match ? MONTHS.indexOf(match[2]!.toLowerCase()) : -1;

  if (!match || month < 0) return undefined;
  const date = new Date(Date.UTC(Number(match[3]), month, Number(match[1])));

  return date.getUTCDate() === Number(match[1]) ? date.toISOString() : undefined;
}

/** Address of a work: `<baseUrl>/<type>/<slug>` (`entryURL`). */
export const entryUrl = (baseUrl: string, type: string, slug: string) =>
  `${baseUrl}/${encodeURIComponent(type)}/${encodeURIComponent(slug)}`;

/** `MangaDto.toSManga`: the slug is the work ID, the type stays in metadata to build its address. */
export function toManga(dto: AuroraManga, sourceId: string, baseUrl: string): Manga {
  return {
    sourceId,
    id: dto.slug,
    title: dto.title,
    url: dto.type ? entryUrl(baseUrl, dto.type, dto.slug) : `${baseUrl}/`,
    metadata: { slug: dto.slug, ...(dto.type ? { type: dto.type } : {}) },
    genres: dto.genres,
    ...(dto.coverUrl ? { coverUrl: dto.coverUrl } : {}),
    ...(dto.description?.trim() ? { description: dto.description.trim() } : {}),
    ...(dto.alternateName?.trim() ? { alternateTitles: [dto.alternateName.trim()] } : {}),
    ...(dto.author ? { authors: [dto.author] } : {}),
  };
}

/** `ChapterDto.toSChapter`: the chapter ID stays the ID; its number builds the reader address. */
export function toChapter(dto: AuroraChapter, manga: Manga, type: string, slug: string, baseUrl: string): Chapter {
  const uploadedAt = parseReleaseDate(dto.releaseDate);

  return {
    sourceId: manga.sourceId,
    id: dto.id,
    mangaId: manga.id,
    name: `Capítulo ${dto.number}`,
    number: dto.number,
    url: `${entryUrl(baseUrl, type, slug)}/${encodeURIComponent(dto.number)}`,
    metadata: { id: dto.id, number: dto.number, slug, type },
    ...(uploadedAt ? { uploadedAt } : {}),
  };
}
