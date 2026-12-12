// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/yomumangas (YomuMangas.kt, Dto.kt, Filters.kt),
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: standalone TypeScript on the public SDK: textual IDs, UTC ISO dates, dynamic genre/tag
// filters cached in memory, selective update flags, typed errors and cancellable SDK images.
import {
  createDefaultContext,
  defineSource,
  fetchImage,
  inspectChallenge,
  positivePage,
  readSourceJson,
  sourceIdText,
  SourceError,
} from '@manga-happiness/extractor-sdk';
import type {
  Chapter,
  FilterDefinition,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  SourceFactory,
  SourceManifest,
} from '@manga-happiness/extractor-sdk';
import { searchFilters, staticFilters, termFilters } from './filters.js';
import { chapterUrl, mangaUrl, SITE, workSlug, yomuMangasIdentity } from './identity.js';

const API = 'https://api.yomumangas.com';
const STORAGE = 'https://b2.yomumangas.com/';
const PAGE_URI = /b2:\/\/chapters\/[^"\\]+/g;
const SAFE = /^[^/?#\s]+$/;
const FILTER_TTL = 300000;

interface TagDto {
  id?: unknown;
  name?: unknown;
}

interface MangaDto {
  id?: unknown;
  slug?: unknown;
  title?: unknown;
  cover?: unknown;
  status?: string | null;
  description?: string | null;
  authors?: string[] | null;
  artists?: string[] | null;
  genres?: TagDto[] | null;
  tags?: TagDto[] | null;
}

interface ChapterDto {
  chapter?: unknown;
  title?: string | null;
  uploaded_at?: string | null;
}

interface Term {
  id: string;
  name: string;
}

/** Upstream `replaceB2Uri`: `b2://` storage references become public HTTPS URLs. */
const b2Url = (value: string) => value.replace('b2://', STORAGE);

/** Numeric API ID as text; upstream DTOs declare it `Int`. */
function numericId(value: unknown, field: string): string {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value === 'string' && /^\d+$/.test(value)) return value;

  throw new SourceError('INVALID_RESPONSE', `Yomu Mangás ${field} must be a numeric ID`);
}

function safeSegment(value: unknown, field: string): string {
  const text = sourceIdText(value, field);

  if (!SAFE.test(text)) throw new SourceError('INVALID_RESPONSE', `Yomu Mangás ${field} is not a URL segment`);

  return text;
}

const names = (values: unknown) =>
  Array.isArray(values)
    ? values.filter((value): value is string => typeof value === 'string' && value.trim() !== '').map((value) => value.trim())
    : [];

function status(value: string | null | undefined): NonNullable<Manga['status']> {
  switch (value) {
    case 'ONGOING':
      return 'ongoing';
    case 'COMPLETE':
      return 'completed';
    case 'HIATUS':
      return 'hiatus';
    case 'CANCELLED':
      return 'cancelled';
    default:
      return 'unknown';
  }
}

/** Upstream `Instant.tryParse`: only instants with a zone become dates. */
function instant(value: string | null | undefined): string | undefined {
  if (!value || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return undefined;
  const time = Date.parse(value);

  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

export const createYomuMangasSource =
  (manifest: SourceManifest): SourceFactory =>
  (provided = createDefaultContext()) =>
    defineSource(manifest, (context) => {
      let terms: { genres: Term[]; tags: Term[] } | undefined;
      let loadedAt = 0;
      let loading: Promise<{ genres: Term[]; tags: Term[] }> | undefined;

      const request = async (url: string, accept: string, options: OperationOptions = {}) => {
        const response = await inspectChallenge(
          await context.http.request({
            url,
            headers: { Accept: accept, Referer: `${SITE}/`, ...(url.startsWith(API) ? { Origin: SITE } : {}) },
            ...(options.signal ? { signal: options.signal } : {}),
          }),
          url,
        );

        if (!response.ok) {
          await response.body?.cancel();

          throw new SourceError('HTTP_ERROR', 'Yomu Mangás request failed', { url, status: response.status });
        }

        return response;
      };
      const json = async <T>(path: string, options?: OperationOptions): Promise<T> => {
        const url = `${API}${path}`;
        const result = await readSourceJson<T>(await request(url, 'application/json, text/plain, */*', options), url);

        if (!result || typeof result !== 'object') throw new SourceError('INVALID_RESPONSE', 'Yomu Mangás response changed', { url });

        return result;
      };
      const check = (reference: { sourceId: string }) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };
      const listing = (dto: MangaDto): Manga => {
        const id = numericId(dto.id, 'manga id');
        const slug = safeSegment(dto.slug, 'manga slug');

        return {
          sourceId: manifest.id,
          id,
          title: sourceIdText(dto.title, 'manga title'),
          url: mangaUrl(id, slug),
          metadata: { slug },
          ...(typeof dto.cover === 'string' && dto.cover ? { coverUrl: b2Url(dto.cover) } : {}),
        };
      };
      const details = (dto: MangaDto): Manga => {
        const genres = [
          ...new Set([...(dto.genres ?? []), ...(dto.tags ?? [])].map((tag) => tag.name).filter((name) => typeof name === 'string')),
        ];
        const description = dto.description?.trim();

        return {
          ...listing(dto),
          authors: names(dto.authors),
          artists: names(dto.artists),
          genres,
          status: status(dto.status),
          ...(description ? { description } : {}),
        };
      };
      const chapter = (dto: ChapterDto, manga: Manga, slug: string): Chapter => {
        const number = safeSegment(dto.chapter, 'chapter number');
        const title = dto.title?.trim().replace(/^-/, '').trim();
        const uploadedAt = instant(dto.uploaded_at);

        return {
          sourceId: manifest.id,
          id: number,
          mangaId: manga.id,
          name: title ? `Capítulo ${number} - ${title}` : `Capítulo ${number}`,
          number,
          url: chapterUrl(manga.id, slug, number),
          metadata: { slug },
          ...(uploadedAt ? { uploadedAt } : {}),
        };
      };
      const loadTerms = async (options?: OperationOptions) => {
        if (terms && context.clock.now() - loadedAt < FILTER_TTL) return terms;
        loading ??= (async () => {
          const parse = (values: unknown, field: string): Term[] => {
            if (!Array.isArray(values)) throw new SourceError('INVALID_RESPONSE', `Yomu Mangás ${field} response changed`);

            return values
              .map((value: TagDto) => ({ id: numericId(value.id, `${field} id`), name: sourceIdText(value.name, `${field} name`) }))
              .sort((a, b) => a.name.localeCompare(b.name));
          };
          const [tags, genres] = await Promise.all([
            json<{ tags?: unknown }>('/tags', options),
            json<{ genres?: unknown }>('/genres', options),
          ]);

          terms = { genres: parse(genres.genres, 'genre'), tags: parse(tags.tags, 'tag') };
          loadedAt = context.clock.now();

          return terms;
        })().finally(() => {
          loading = undefined;
        });

        return loading;
      };
      const search = async (page: number, query: string, filters: Parameters<typeof searchFilters>[0], options?: OperationOptions) => {
        positivePage(page);
        const selected = searchFilters(filters);
        const parameters = new URLSearchParams({ page: String(page) });

        if (query) parameters.set('q', query);
        if (selected.type) parameters.set('type', selected.type);
        if (selected.status) parameters.set('status', selected.status);
        if (selected.nsfw) parameters.set('nsfw', selected.nsfw);
        if (selected.genres.length) parameters.set('genres', selected.genres.join(','));
        if (selected.tags.length) parameters.set('tags', selected.tags.join(','));
        const result = await json<{ mangas?: MangaDto[]; pages?: number }>(`/search/medias?${parameters}`, options);

        if (!Array.isArray(result.mangas)) throw new SourceError('INVALID_RESPONSE', 'Yomu Mangás search response changed');

        return { items: result.mangas.map(listing), page, hasNextPage: page < (result.pages ?? 1) } satisfies MangasPage;
      };
      const chapterIdentity = (reference: Chapter | Page) => {
        const id = 'chapterId' in reference ? reference.chapterId : reference.id;
        const match = /^https:\/\/yomumangas\.com\/mangas\/(\d+)\/([^/?#\s]+)\/([^/?#\s]+)$/.exec(reference.url);
        const decode = (value: string) => {
          try {
            return decodeURIComponent(value);
          } catch {
            return undefined;
          }
        };
        const slug = match ? decode(match[2]!) : undefined;

        if (!match || !slug || decode(match[3]!) !== id || ('mangaId' in reference && reference.mangaId !== match[1])) {
          throw new SourceError('INVALID_ARGUMENT', 'Yomu Mangás chapter URL does not match the chapter identity');
        }

        return chapterUrl(match[1]!, slug, id);
      };
      const pageImage = (page: Page) => {
        check(page);
        chapterIdentity(page);

        try {
          const url = new URL(page.imageUrl ?? '');

          if (url.protocol === 'https:' && url.hostname === 'b2.yomumangas.com') return url.href;
        } catch {
          // Reported below.
        }

        throw new SourceError('INVALID_ARGUMENT', 'Yomu Mangás image URL is invalid');
      };

      return {
        upstreamIdentity: yomuMangasIdentity(),
        getPopularManga: (page, options) => search(page, '', {}, options),
        async getLatestUpdates(page, options) {
          positivePage(page);
          const result = await json<{ medias?: MangaDto[] }>(`/home/updates?page=${page}`, options);

          if (!Array.isArray(result.medias)) throw new SourceError('INVALID_RESPONSE', 'Yomu Mangás updates response changed');

          return { items: result.medias.map(listing), page, hasNextPage: page < 20 };
        },
        getSearchManga: (input, options) => search(input.page, input.query?.trim() ?? '', input.filters, options),
        async getFilters(options): Promise<FilterDefinition[]> {
          const loaded = await loadTerms(options);
          const dynamic = (id: keyof typeof termFilters, values: Term[]): FilterDefinition[] =>
            values.length
              ? [
                  {
                    id,
                    label: termFilters[id],
                    type: 'multi-select',
                    dynamic: true,
                    defaultValue: [],
                    choices: values.map((term) => ({ value: term.id, label: term.name })),
                  },
                ]
              : [];

          return [...structuredClone(staticFilters), ...dynamic('genres', loaded.genres), ...dynamic('tags', loaded.tags)];
        },
        async getMangaUpdate(input, options) {
          check(input.manga);

          if (!input.fetchDetails && !input.fetchChapters) {
            return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          }

          const id = input.manga.id;

          if (!/^\d+$/.test(id)) throw new SourceError('INVALID_ARGUMENT', 'Yomu Mangás work ID must be numeric');
          const known = workSlug(input.manga);
          const detailsRequest = input.fetchDetails
            ? json<{ manga?: MangaDto }>(`/mangas/${id}`, options).then((result) => {
                if (!result.manga) throw new SourceError('INVALID_RESPONSE', 'Yomu Mangás details response changed');

                return details(result.manga);
              })
            : undefined;

          if (input.fetchChapters && !known && !detailsRequest) {
            throw new SourceError('INVALID_ARGUMENT', 'Yomu Mangás work reference has no slug');
          }

          const chaptersRequest = input.fetchChapters
            ? Promise.all([
                json<{ chapters?: ChapterDto[] }>(`/mangas/${id}/chapters`, options),
                known ?? detailsRequest!.then((manga) => String(manga.metadata.slug)),
              ])
            : undefined;
          const [manga, listed] = await Promise.all([detailsRequest ?? input.manga, chaptersRequest]);

          if (manga.id !== id) throw new SourceError('INVALID_RESPONSE', 'Yomu Mangás returned another work');
          if (!listed) return { manga };
          const [result, slug] = listed;

          if (!Array.isArray(result.chapters)) throw new SourceError('INVALID_RESPONSE', 'Yomu Mangás chapters response changed');

          // The API lists chapters oldest first; upstream reverses them.
          return { manga, chapters: result.chapters.map((value) => chapter(value, input.manga, slug)).reverse() };
        },
        async getPageList(reference, options): Promise<Page[]> {
          check(reference);
          const url = chapterIdentity(reference);
          const html = await (await request(url, 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8', options)).text();
          const images = [...html.matchAll(PAGE_URI)].map((match) => b2Url(match[0]));

          if (!images.length) throw new SourceError('INVALID_RESPONSE', 'Yomu Mangás returned no chapter images', { url });

          return images.map((imageUrl, index) => ({
            sourceId: manifest.id,
            id: `${reference.id}:${index}`,
            chapterId: reference.id,
            index,
            url,
            imageUrl,
            metadata: {},
          }));
        },
        async getImageUrl(page) {
          return pageImage(page);
        },
        async getImage(page, options) {
          const url = pageImage(page);

          return fetchImage(context, page, options, async () => ({
            url,
            headers: { Referer: `${SITE}/`, Accept: 'image/avif,image/webp,image/*' },
          }));
        },
      };
    })(createDefaultContext(provided));
