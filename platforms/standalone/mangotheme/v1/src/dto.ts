// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/mangotheme (MangoThemeDTO.kt), ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: structural JSON readers with the upstream alternative field names, typed SourceError failures,
// textual IDs, UTC ISO dates (only with an explicit timezone) and SDK status values.
import { SourceError } from '@manga-happiness/extractor-sdk';
import type { Manga } from '@manga-happiness/extractor-sdk';

type Json = Record<string, unknown>;

/** Upstream `MangoThemeResponse.payload` and its `@JsonNames`, in lookup order. */
const PAYLOAD_KEYS = ['payload', 'dados', 'obras', 'obra', 'data', 'capitulos', 'capitulo', 'formatos', 'status', 'tags'];

export interface MangoMangaDto {
  id: string;
  title: string;
  slug?: string;
  coverImage?: string;
  bannerImage?: string;
  description?: string;
  statusId?: number;
  statusName?: string;
  tags: string[];
  chapters: MangoChapterDto[];
}

export interface MangoChapterDto {
  mangaId: string;
  number: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface MangoPageDto {
  number: number;
  url?: string;
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

const invalid = (message: string, url: string): SourceError => new SourceError('INVALID_RESPONSE', message, { url });

function pick(object: Json, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (object[key] !== undefined && object[key] !== null) return object[key];
  }

  return undefined;
}

function optionalText(object: Json, keys: readonly string[]): string | undefined {
  const value = pick(object, keys);

  return typeof value === 'string' ? value : undefined;
}

function integerText(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return value.trim();

  return undefined;
}

/** Upstream `StringOrNumberSerializer`: the JSON primitive content. */
function primitiveText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);

  return undefined;
}

/** The payload of a `MangoThemeResponse`, which must be a list. */
export function payloadList(body: unknown, url: string): unknown[] {
  if (!isObject(body)) throw invalid('MangoTheme response is not an object', url);
  const value = PAYLOAD_KEYS.map((key) => body[key]).find(Array.isArray);

  if (!value) throw invalid('MangoTheme response payload not found', url);

  return value;
}

/** The payload of a `MangoThemeResponse`, which must be an object. */
export function payloadObject(body: unknown, url: string): Json {
  if (!isObject(body)) throw invalid('MangoTheme response is not an object', url);
  const value = PAYLOAD_KEYS.map((key) => body[key]).find(isObject);

  if (!value) throw invalid('MangoTheme response payload not found', url);

  return value;
}

/** `pagination.hasNextPage` of a `MangoThemeResponse`. */
export function hasNextPage(body: unknown): boolean {
  return isObject(body) && isObject(body.pagination) && body.pagination.hasNextPage === true;
}

export function readChapter(value: unknown, url: string): MangoChapterDto {
  if (!isObject(value)) throw invalid('MangoTheme chapter is not an object', url);
  const mangaId = integerText(pick(value, ['mangaId', 'obra_id']));
  const number = primitiveText(pick(value, ['number', 'numero']));

  if (!mangaId || number === undefined) throw invalid('MangoTheme chapter lacks its work or number', url);
  const createdAt = optionalText(value, ['createdAt', 'criado_em']);
  const updatedAt = optionalText(value, ['updatedAt', 'atualizado_em']);

  return { mangaId, number, ...(createdAt ? { createdAt } : {}), ...(updatedAt ? { updatedAt } : {}) };
}

export function readManga(value: unknown, url: string): MangoMangaDto {
  if (!isObject(value)) throw invalid('MangoTheme work is not an object', url);
  const id = integerText(value.id);
  const title = optionalText(value, ['title', 'nome']);

  if (!id) throw invalid('MangoTheme work lacks its id', url);
  if (title === undefined) throw invalid('MangoTheme work lacks its title', url);
  const tags = value.tags ?? [];
  const chapters = pick(value, ['chapters', 'capitulos']) ?? [];

  if (!Array.isArray(tags) || !Array.isArray(chapters)) throw invalid('MangoTheme work lists changed', url);
  const statusId = pick(value, ['statusId', 'status_id']);
  const fields = {
    slug: optionalText(value, ['slug', 'nome_url', 'permalink', 'url']),
    coverImage: optionalText(value, ['coverImage', 'imagem']),
    bannerImage: optionalText(value, ['bannerImage', 'banner_imagem']),
    description: optionalText(value, ['description', 'descricao']),
    statusName: optionalText(value, ['statusName', 'status_nome']),
  };

  return {
    id,
    title,
    ...Object.fromEntries(Object.entries(fields).filter(([, field]) => field !== undefined)),
    ...(typeof statusId === 'number' ? { statusId } : {}),
    tags: tags.map((tag) => {
      const name = isObject(tag) ? optionalText(tag, ['name', 'nome']) : undefined;

      if (name === undefined) throw invalid('MangoTheme tag lacks its name', url);

      return name;
    }),
    chapters: chapters.map((chapter) => readChapter(chapter, url)),
  };
}

export function readPages(value: Json, url: string): MangoPageDto[] {
  const pages = pick(value, ['pages', 'paginas']) ?? [];

  if (!Array.isArray(pages)) throw invalid('MangoTheme page list changed', url);

  return pages.map((page) => {
    if (!isObject(page)) throw invalid('MangoTheme page is not an object', url);
    const number = pick(page, ['number', 'numero']);
    const image = optionalText(page, ['url', 'cdn_id', 'imagem', 'image', 'src', 'link', 'path', 'arquivo']);

    if (typeof number !== 'number' || !Number.isInteger(number)) throw invalid('MangoTheme page lacks its number', url);

    return { number, ...(image !== undefined ? { url: image } : {}) };
  });
}

/** Upstream `formatChapterNumber`: numeric values without a trailing `.0`, anything else unchanged. */
export function formatChapterNumber(value: string): string {
  const parsed = chapterNumberValue(value);

  return parsed === undefined ? value : String(parsed);
}

/** Upstream `toFloatOrNull()` of a chapter number. */
export function chapterNumberValue(value: string): number | undefined {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) return undefined;
  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Upstream `toStoredSlug`: the last path segment of a slug or permalink. */
export function toStoredSlug(value: string | undefined): string | undefined {
  const trimmed = value?.trim();

  if (!trimmed) return undefined;
  const slug = trimmed.split('?')[0]!.replace(/\/+$/, '').split('/').at(-1);

  return slug ? slug : undefined;
}

/** Upstream `toAbsoluteUrl`: http(s) URLs unchanged, anything else below `base`. */
export function absoluteUrl(value: string | undefined, base: string): string | undefined {
  if (!value?.trim()) return undefined;

  try {
    const url = new URL(value);

    if (url.protocol === 'http:' || url.protocol === 'https:') return value;
  } catch {
    // Relative path below the CDN.
  }

  return `${base}/${value.replace(/^\/+/, '')}`;
}

const MIDNIGHT_OVERFLOW = /^(\d{4}-\d{2}-\d{2})T24:(\d{2}:\d{2}(?:\.\d{1,3})?)(.*)$/;

/** Upstream `parseApiDate`: ISO instants (with `T24:` moved to the next day); undefined when unparseable. */
export function parseApiDate(value: string | undefined): string | undefined {
  let text = value?.trim();

  if (!text) return undefined;
  const overflow = MIDNIGHT_OVERFLOW.exec(text);

  if (overflow) {
    const day = new Date(`${overflow[1]}T00:00:00Z`);

    if (Number.isFinite(day.getTime())) {
      day.setUTCDate(day.getUTCDate() + 1);
      text = `${day.toISOString().slice(0, 10)}T00:${overflow[2]}${overflow[3]}`;
    }
  }

  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) return undefined;
  const time = Date.parse(text);

  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

/** Upstream `parseStatus`. */
export function parseStatus(statusName: string | undefined, statusId: number | undefined): NonNullable<Manga['status']> {
  switch (statusName?.trim()) {
    case 'Ativo':
    case 'Em Andamento':
      return 'ongoing';
    case 'Concluído':
      return 'completed';
    case 'Hiato':
    case 'Pausado':
      return 'hiatus';
    case 'Cancelado':
      return 'cancelled';
  }

  switch (statusId) {
    case 1:
    case 6:
      return 'ongoing';
    case 2:
    case 5:
      return 'hiatus';
    case 3:
      return 'completed';
    case 4:
      return 'cancelled';
    default:
      return 'unknown';
  }
}
