// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/remangas (NoxManga.kt, Dto.kt, SignatureInterceptor.kt),
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port on the public SDK: signed API requests with one signer refresh on 401, 3
// requests/second on `/api/` paths, typed errors instead of empty results, selective update flags, cached
// genres, textual chapter numbers, UTC ISO dates and cancellable transport and image streams.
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
  HttpRequest,
  HttpTransport,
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
import { noxMangaIdentity, SITE, workUrl } from './identity.js';
import { parseSigner, SIGNER_PATH, signatureHeaders } from './signer.js';
import type { Signer } from './signer.js';

const API = `${SITE}/api/v1`;
const PAGE_SIZE = 24;
const CHAPTER_PAGE_SIZE = 10000;
const SEGMENT = /^[^/?#\s]+$/;
const OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;
const GENRES_TTL_MS = 300_000;
const XHR = { Accept: 'application/json, text/plain, */*', Referer: `${SITE}/` };

interface MangaDto {
  slug?: unknown;
  title?: unknown;
  title_alt?: unknown;
  synopsis?: unknown;
  cover?: unknown;
  type?: unknown;
  status?: unknown;
  genres?: unknown;
}

interface ChapterDto {
  id?: unknown;
  number?: unknown;
  slug?: unknown;
  title?: unknown;
  published_at?: unknown;
}

interface Genre {
  name: string;
  slug: string;
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);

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
  switch (value) {
    case 'ongoing':
    case 'completed':
    case 'hiatus':
    case 'cancelled':
      return value;
    default:
      return 'unknown';
  }
}

/** Upstream `Float.toString().removeSuffix(".0")`. */
function numberLabel(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new SourceError('INVALID_RESPONSE', 'NoxManga chapter number changed');
  }

  return String(value);
}

/** Upstream `hasNextPage`: `page < total_pages`, both defaulting to 1. */
const hasNext = (result: { page?: unknown; total_pages?: unknown }) =>
  (typeof result.page === 'number' ? result.page : 1) < (typeof result.total_pages === 'number' ? result.total_pages : 1);

export const createNoxMangaSource =
  (manifest: SourceManifest): SourceFactory =>
  (provided = createDefaultContext()) => {
    provided = createDefaultContext(provided);
    const raw = provided.http;
    const limited = provided.httpPolicies!.limit(raw, provided.clock, { requestsPerSecond: 3 });
    // Upstream limits only `/api/` paths; the signer, covers and images go out unlimited.
    const http: HttpTransport = {
      request: (input) => (new URL(input.url).pathname.startsWith('/api/') ? limited : raw).request(input),
    };
    const context: SourceContext = { ...provided, http };

    return defineSource(manifest, (context) => {
      let signer: Signer | undefined;
      let signing: Promise<Signer> | undefined;
      let genres: Genre[] | undefined;
      let loadedAt = 0;
      let loading: Promise<Genre[]> | undefined;
      const send = async (input: HttpRequest, options: OperationOptions) =>
        inspectChallenge(await context.http.request({ ...input, ...(options.signal ? { signal: options.signal } : {}) }), input.url);
      /** Downloads and parses `signer.js`; concurrent callers share one download. */
      const fetchSigner = (options: OperationOptions): Promise<Signer> => {
        signing ??= (async () => {
          const url = `${SITE}${SIGNER_PATH}`;
          const response = await send({ url, headers: { ...XHR, Accept: '*/*' } }, options);

          if (!response.ok) {
            await response.body?.cancel();

            throw new SourceError('HTTP_ERROR', 'NoxManga signer request failed', { url, status: response.status });
          }

          signer = parseSigner(await response.text());

          return signer;
        })().finally(() => {
          signing = undefined;
        });

        return signing;
      };
      const signed = async (url: string, current: Signer, options: OperationOptions) =>
        send({ url, headers: { ...XHR, ...(await signatureHeaders(current, 'GET', new URL(url).pathname)) } }, options);
      /** Signed API GET; a 401 refreshes the signer and retries once, as upstream. */
      const json = async <T>(path: string, options: OperationOptions = {}): Promise<T> => {
        const url = `${API}${path}`;
        let response = await signed(url, signer ?? (await fetchSigner(options)), options);

        if (response.status === 401) {
          await response.body?.cancel();
          response = await signed(url, await fetchSigner(options), options);
        }

        if (!response.ok) {
          await response.body?.cancel();

          throw new SourceError('HTTP_ERROR', 'NoxManga API request failed', { url, status: response.status });
        }

        return readSourceJson<T>(response, url);
      };
      const summary = (slugValue: unknown, title: unknown, cover: unknown): Manga => {
        const slug = segmentText(slugValue, 'comic slug');
        const coverUrl = httpUrl(cover);

        return {
          sourceId: manifest.id,
          id: slug,
          title: sourceIdText(title, 'comic title'),
          url: workUrl(slug),
          metadata: { slug },
          ...(coverUrl ? { coverUrl } : {}),
        };
      };
      const details = (dto: MangaDto): Manga => {
        const type = text(dto.type);
        const names = Array.isArray(dto.genres)
          ? dto.genres
              .map((genre: { name?: unknown }) => genre?.name)
              .filter((name): name is string => typeof name === 'string' && Boolean(name))
          : [];
        const tags = [...(type ? [type.charAt(0).toUpperCase() + type.slice(1)] : []), ...names];
        const alternates = Array.isArray(dto.title_alt) ? dto.title_alt.filter((title): title is string => Boolean(text(title))) : [];
        const description = text(dto.synopsis)?.trim();

        return {
          ...summary(dto.slug, dto.title, dto.cover),
          status: status(dto.status),
          ...(tags.length ? { genres: tags } : {}),
          ...(alternates.length ? { alternateTitles: alternates } : {}),
          ...(description ? { description } : {}),
        };
      };
      const chapter = (dto: ChapterDto, slug: string): Chapter => {
        const id = segmentText(dto.id, 'chapter id');
        const chapterSlug = segmentText(dto.slug, 'chapter slug');
        const label = numberLabel(dto.number);
        const title = text(dto.title)?.trim();
        const published = text(dto.published_at);
        const uploadedAt =
          published && OFFSET.test(published) && Number.isFinite(Date.parse(published)) ? new Date(published).toISOString() : undefined;

        return {
          sourceId: manifest.id,
          id,
          mangaId: slug,
          name: `Capítulo ${label}${title && title !== label && !/^capítulo/i.test(title) ? ` - ${title}` : ''}`,
          number: label,
          url: `${SITE}/read/${encodeURIComponent(slug)}/${encodeURIComponent(chapterSlug)}`,
          metadata: { mangaSlug: slug, slug: chapterSlug },
          ...(uploadedAt ? { uploadedAt } : {}),
        };
      };
      const comics = async (page: number, params: Array<[string, string]>, options?: OperationOptions): Promise<MangasPage> => {
        positivePage(page);
        const query = new URLSearchParams([
          ['page', String(page)],
          ['per_page', String(PAGE_SIZE)],
          ...params.filter(([, value]) => value !== ''),
        ]);
        const result = await json<{ comics?: unknown; page?: unknown; total_pages?: unknown }>(`/comics?${query}`, options);

        if (!Array.isArray(result.comics)) throw new SourceError('INVALID_RESPONSE', 'NoxManga listing changed');

        return { items: result.comics.map((dto: MangaDto) => details(dto)), page, hasNextPage: hasNext(result) };
      };
      const loadGenres = async (options?: OperationOptions): Promise<Genre[]> => {
        if (genres && context.clock.now() - loadedAt < GENRES_TTL_MS) return genres;

        loading ??= json<{ data?: unknown }>('/genres', options)
          .then((result) => {
            if (!Array.isArray(result.data)) throw new SourceError('INVALID_RESPONSE', 'NoxManga genres changed');
            genres = result.data
              .map((genre: { name?: unknown; slug?: unknown }) => ({
                name: sourceIdText(genre?.name, 'genre name'),
                slug: typeof genre?.slug === 'string' ? genre.slug : '',
              }))
              .filter((genre) => genre.slug !== '');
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

        if (!SEGMENT.test(result)) throw new SourceError('INVALID_ARGUMENT', 'NoxManga reference is invalid');

        return result;
      };

      return {
        upstreamIdentity: noxMangaIdentity(),
        getPopularManga: (page, options) => comics(page, [], options),
        async getLatestUpdates(page, options) {
          positivePage(page);
          const query = new URLSearchParams({ page: String(page), per_page: String(PAGE_SIZE), unique: 'true', sort: 'new' });
          const result = await json<{ data?: unknown; page?: unknown; total_pages?: unknown }>(`/chapters/recent?${query}`, options);

          if (!Array.isArray(result.data)) throw new SourceError('INVALID_RESPONSE', 'NoxManga recent chapters changed');
          const seen = new Set<string>();
          const items = result.data
            .map((dto: { comic_slug?: unknown; comic_title?: unknown; comic_cover?: unknown }) =>
              summary(dto.comic_slug, dto.comic_title, dto.comic_cover),
            )
            .filter((item) => !seen.has(item.id) && Boolean(seen.add(item.id)));

          return { items, page, hasNextPage: hasNext(result) };
        },
        async getSearchManga(input, options) {
          const selected = resolveFilters(searchFilters, input.filters);
          const query = input.query?.trim() ?? '';

          return comics(
            input.page,
            [
              ['q', query],
              ...['sort', 'type', 'status', 'demographic', 'adult', 'genre'].map((id): [string, string] => [id, selected[id] as string]),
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
          const path = `/comics/slug/${encodeURIComponent(slug)}`;
          const [manga, chapters] = await Promise.all([
            input.fetchDetails ? json<MangaDto>(path, options).then(details) : input.manga,
            input.fetchChapters
              ? json<{ chapters?: unknown }>(
                  `${path}/chapters?${new URLSearchParams({ page: '1', per_page: String(CHAPTER_PAGE_SIZE), sort: 'newest' })}`,
                  options,
                ).then((result) => {
                  if (!Array.isArray(result.chapters)) throw new SourceError('INVALID_RESPONSE', 'NoxManga chapter list changed');

                  return result.chapters.map((dto: ChapterDto) => chapter(dto, slug));
                })
              : undefined,
          ]);

          return { manga, ...(chapters ? { chapters } : {}) };
        },
        async getPageList(reference, options): Promise<Page[]> {
          check(reference);
          const id = referenceText(undefined, reference.id);
          const result = await json<{ pages?: unknown }>(`/chapters/${encodeURIComponent(id)}?skip_view=true`, options);

          if (!Array.isArray(result.pages) || !result.pages.length) {
            throw new SourceError('INVALID_RESPONSE', 'NoxManga returned no chapter images', { url: reference.url });
          }

          return result.pages
            .map((page: { number?: unknown; image_url?: unknown }) => {
              const imageUrl = httpUrl(page?.image_url);

              if (!imageUrl) throw new SourceError('INVALID_RESPONSE', 'NoxManga image URL is invalid');

              return { number: typeof page.number === 'number' ? page.number : 0, imageUrl };
            })
            .sort((left, right) => left.number - right.number)
            .map(({ imageUrl }, index) => ({
              sourceId: manifest.id,
              id: `${reference.id}:${index}`,
              chapterId: reference.id,
              index,
              url: reference.url,
              imageUrl,
              metadata: {},
            }));
        },
        async getImageUrl(page) {
          check(page);

          return sourceIdText(page.imageUrl, 'image URL');
        },
        async getImage(page, options) {
          check(page);
          const url = httpUrl(page.imageUrl);

          if (!url) throw new SourceError('INVALID_ARGUMENT', 'NoxManga image URL is invalid');

          return fetchImage(context, page, options, async () => ({
            url,
            headers: { Accept: 'image/avif,image/webp,image/*,*/*;q=0.8', Referer: `${SITE}/` },
          }));
        },
      };
    })(context);
  };
