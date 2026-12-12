// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/sssscanlator (YomuComics.kt, Dto.kt),
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port on the public SDK: 5 requests/second on the API host, typed errors instead
// of empty results, chapter numbers as chapter IDs, selective update flags, cached genres, UTC ISO dates
// and cancellable transport and image streams.
import {
  createDefaultContext,
  defineSource,
  fetchImage,
  inspectChallenge,
  positivePage,
  readSourceJson,
  resolveFilters,
  sourceIdText,
  SourceError,
} from '@manga-happiness/extractor-sdk';
import type {
  Chapter,
  JsonValue,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  SourceContext,
  SourceFactory,
  SourceManifest,
} from '@manga-happiness/extractor-sdk';
import { genreFilter, searchFilters, staticFilters } from './filters.js';
import { CHAPTER_LABEL, SITE, workUrl, yomuComicsIdentity } from './identity.js';

const API = 'https://yomu.tauruus.com';
const API_HOST = new URL(API).hostname;
const SEGMENT = /^[^/?#\s]+$/;
const OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;
const GENRES_TTL_MS = 300_000;

interface SeriesDto {
  slug?: unknown;
  title?: unknown;
  cover?: unknown;
}

interface MangaDto extends SeriesDto {
  description?: unknown;
  author?: unknown;
  artist?: unknown;
  status?: unknown;
  genres?: unknown;
  chapters?: unknown;
}

interface ChapterDto {
  id?: unknown;
  number?: unknown;
  title?: unknown;
  releaseDate?: unknown;
  releaseAt?: unknown;
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

function segmentText(value: unknown, field: string): string {
  const result = sourceIdText(value, field);

  if (!SEGMENT.test(result)) throw new SourceError('INVALID_RESPONSE', `${field} is not a URL path segment`);

  return result;
}

function httpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;

  try {
    const url = new URL(value.trim(), `${SITE}/`);

    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function status(value: unknown): NonNullable<Manga['status']> {
  switch (typeof value === 'string' ? value.toUpperCase() : '') {
    case 'ONGOING':
      return 'ongoing';
    case 'COMPLETED':
      return 'completed';
    case 'HIATUS':
      return 'hiatus';
    case 'CANCELED':
    case 'CANCELLED':
      return 'cancelled';
    default:
      return 'unknown';
  }
}

/** `dd/MM/yyyy` as midnight in Brasília (UTC-03:00), the site's local calendar date. */
function localDate(value: string): string | undefined {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());

  if (!match) return undefined;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day, 3));

  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString() : undefined;
}

function uploadedAt(dto: ChapterDto): string | undefined {
  const instant = text(dto.releaseAt);

  if (instant && OFFSET.test(instant) && Number.isFinite(Date.parse(instant)) && Date.parse(instant) !== 0) {
    return new Date(instant).toISOString();
  }

  const date = text(dto.releaseDate);

  return date ? localDate(date) : undefined;
}

/** Upstream `number.toString().removeSuffix(".0")`. */
function chapterLabel(value: unknown): string {
  const label = typeof value === 'number' && Number.isFinite(value) && value >= 0 ? String(value) : '';

  if (!CHAPTER_LABEL.test(label)) throw new SourceError('INVALID_RESPONSE', 'Yomu Comics chapter number changed');

  return label;
}

export const createYomuComicsSource =
  (manifest: SourceManifest): SourceFactory =>
  (provided = createDefaultContext()) => {
    provided = createDefaultContext(provided);
    const limited: SourceContext = {
      ...provided,
      http: provided.httpPolicies!.limit(provided.http, provided.clock, { requestsPerSecond: 5, hosts: [API_HOST] }),
    };

    return defineSource(manifest, (context) => {
      let genres: string[] | undefined;
      let loadedAt = 0;
      let loading: Promise<string[]> | undefined;
      const json = async <T>(path: string, options: OperationOptions = {}): Promise<T> => {
        const url = `${API}${path}`;
        const response = await inspectChallenge(
          await context.http.request({
            url,
            headers: { Accept: 'application/json, text/plain, */*', Origin: SITE, Referer: `${SITE}/` },
            ...(options.signal ? { signal: options.signal } : {}),
          }),
          url,
        );

        if (!response.ok) {
          await response.body?.cancel();

          throw new SourceError('HTTP_ERROR', 'Yomu Comics API request failed', { url, status: response.status });
        }

        return readSourceJson<T>(response, url);
      };
      const manga = (dto: SeriesDto): Manga => {
        const slug = segmentText(dto.slug, 'series slug');
        const coverUrl = httpUrl(dto.cover);

        return {
          sourceId: manifest.id,
          id: slug,
          title: sourceIdText(dto.title, 'series title'),
          url: workUrl(slug),
          metadata: { slug },
          ...(coverUrl ? { coverUrl } : {}),
        };
      };
      const details = (dto: MangaDto): Manga => {
        const description = text(dto.description);
        const author = text(dto.author);
        const artist = text(dto.artist);
        const tags = Array.isArray(dto.genres)
          ? dto.genres.filter((genre): genre is string => typeof genre === 'string' && Boolean(genre))
          : [];

        return {
          ...manga(dto),
          status: status(dto.status),
          ...(description ? { description } : {}),
          ...(author ? { authors: [author] } : {}),
          ...(artist ? { artists: [artist] } : {}),
          ...(tags.length ? { genres: tags } : {}),
        };
      };
      const chapters = (dto: MangaDto, slug: string): Chapter[] => {
        if (!Array.isArray(dto.chapters)) throw new SourceError('INVALID_RESPONSE', 'Yomu Comics chapter list changed');
        const seen = new Set<string>();

        // Reading goes by work and number, so a repeated number is the same chapter; the first one stays.
        return dto.chapters.flatMap((value: ChapterDto): Chapter[] => {
          const label = chapterLabel(value.number);

          if (seen.has(label)) return [];
          seen.add(label);
          const apiId = segmentText(value.id, 'chapter id');
          const date = uploadedAt(value);

          return [
            {
              sourceId: manifest.id,
              id: label,
              mangaId: slug,
              name: text(value.title) ?? `Capítulo ${label}`,
              number: label,
              url: `${SITE}/ler/${encodeURIComponent(slug)}/${label}`,
              metadata: { slug, number: label, apiId },
              ...(date ? { uploadedAt: date } : {}),
            },
          ];
        });
      };
      const list = async (page: number, params: Array<[string, string]>, options?: OperationOptions): Promise<MangasPage> => {
        positivePage(page);
        const query = new URLSearchParams([['page', String(page)], ...params.filter(([, value]) => value !== '')]);
        const result = await json<{ series?: unknown; hasNextPage?: unknown }>(`/list?${query}`, options);

        if (!Array.isArray(result.series)) throw new SourceError('INVALID_RESPONSE', 'Yomu Comics listing changed');

        return {
          items: result.series.map((item: SeriesDto) => manga(item)),
          page,
          hasNextPage: result.hasNextPage === true,
        };
      };
      const loadGenres = async (options?: OperationOptions): Promise<string[]> => {
        if (genres && context.clock.now() - loadedAt < GENRES_TTL_MS) return genres;

        loading ??= json<unknown>('/genres', options)
          .then((result) => {
            if (!Array.isArray(result) || !result.every((genre) => typeof genre === 'string')) {
              throw new SourceError('INVALID_RESPONSE', 'Yomu Comics genres changed');
            }

            genres = result.filter(Boolean);
            loadedAt = context.clock.now();

            return genres;
          })
          .finally(() => {
            loading = undefined;
          });

        return loading;
      };
      const check = (reference: { sourceId: string }) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };
      const referenceText = (value: JsonValue | undefined, fallback: string) => {
        const result = typeof value === 'string' ? value : fallback;

        if (!SEGMENT.test(result)) throw new SourceError('INVALID_ARGUMENT', 'Yomu Comics reference is invalid');

        return result;
      };

      return {
        upstreamIdentity: yomuComicsIdentity(),
        getPopularManga: (page, options) => list(page, [['sort', 'popular']], options),
        getLatestUpdates: (page, options) => list(page, [['sort', 'newest']], options),
        async getSearchManga(input, options) {
          const selected = resolveFilters(searchFilters, input.filters);
          const query = input.query?.trim() ?? '';

          return list(
            input.page,
            [
              ['q', query],
              ['sort', selected.sort as string],
              ['type', selected.type as string],
              ['status', selected.status as string],
              ['genre', selected.genre as string],
            ],
            options,
          );
        },
        async getFilters(options) {
          return [...structuredClone(staticFilters), genreFilter(await loadGenres(options))];
        },
        async getMangaUpdate(input, options) {
          check(input.manga);

          if (!input.fetchDetails && !input.fetchChapters) {
            return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          }

          const slug = referenceText(input.manga.metadata.slug, input.manga.id);
          const dto = await json<MangaDto>(`/manga/${encodeURIComponent(slug)}`, options);

          return {
            manga: input.fetchDetails ? details(dto) : input.manga,
            ...(input.fetchChapters ? { chapters: chapters(dto, slug) } : {}),
          };
        },
        async getPageList(reference, options): Promise<Page[]> {
          check(reference);
          const slug = referenceText(reference.metadata.slug, reference.mangaId);
          const number = referenceText(reference.metadata.number, reference.id);

          if (number !== reference.id || !CHAPTER_LABEL.test(number)) {
            throw new SourceError('INVALID_ARGUMENT', 'Yomu Comics chapter reference is inconsistent');
          }

          const result = await json<{ pages?: unknown }>(`/chapter/${encodeURIComponent(slug)}/${number}`, options);

          if (!Array.isArray(result.pages) || !result.pages.length) {
            throw new SourceError('INVALID_RESPONSE', 'Yomu Comics returned no chapter images', { url: reference.url });
          }

          return result.pages.map((value, index) => {
            const imageUrl = httpUrl(value);

            if (!imageUrl) throw new SourceError('INVALID_RESPONSE', 'Yomu Comics image URL is invalid');

            return {
              sourceId: manifest.id,
              id: `${reference.id}:${index}`,
              chapterId: reference.id,
              index,
              url: reference.url,
              imageUrl,
              metadata: {},
            };
          });
        },
        async getImageUrl(page) {
          check(page);

          return sourceIdText(page.imageUrl, 'image URL');
        },
        async getImage(page, options) {
          check(page);
          const url = httpUrl(page.imageUrl);

          if (!url) throw new SourceError('INVALID_ARGUMENT', 'Yomu Comics image URL is invalid');

          return fetchImage(context, page, options, async () => ({
            url,
            headers: { Accept: 'image/avif,image/webp,image/*,*/*;q=0.8', Referer: `${SITE}/` },
          }));
        },
      };
    })(limited);
  };
