// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/saikaiscan (SaikaiScan.kt, Dto.kt, Filters.kt),
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: standalone TypeScript on the public SDK: textual IDs, UTC ISO dates, per-host rate limits
// through context policies, a dynamic genre filter cached in memory, selective update flags, typed
// errors and cancellable SDK images.
import {
  createDefaultContext,
  defineSource,
  fetchImage,
  htmlText,
  inspectChallenge,
  parseHtml,
  positivePage,
  readSourceJson,
  selectAll,
  sourceIdText,
  SourceError,
} from '@manga-happiness/extractor-sdk';
import type {
  Chapter,
  FilterDefinition,
  JsonValue,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  SourceContext,
  SourceFactory,
  SourceManifest,
} from '@manga-happiness/extractor-sdk';
import { GENRE_LABEL, searchFilters, staticFilters } from './filters.js';
import { chapterUrl, mangaUrl, parseChapterUrl, SITE, saikaiScanIdentity } from './identity.js';

const API_HOST = 'api.housesaikai.net';
const STORAGE_HOST = 's3-beta.housesaikai.net';
const API = `https://${API_HOST}`;
const STORAGE = `https://${STORAGE_HOST}`;
const COMIC_FORMAT_ID = '2';
const PER_PAGE = '12';
const SAFE = /^[^/?#\s]+$/;
const FILTER_TTL = 300000;

interface Named {
  name?: unknown;
}

interface Meta {
  current_page?: number;
  last_page?: number;
}

interface Result<T> {
  data?: T | null;
  meta?: Meta | null;
}

interface ReleaseDto {
  chapter?: unknown;
  id?: unknown;
  is_active?: number;
  published_at?: string | null;
  release_images?: Array<{ image?: unknown }> | null;
  slug?: unknown;
  title?: string | null;
}

interface StoryDto {
  artists?: Named[] | null;
  authors?: Named[] | null;
  genres?: Named[] | null;
  image?: unknown;
  releases?: ReleaseDto[] | null;
  slug?: unknown;
  status?: Named | null;
  synopsis?: unknown;
  title?: unknown;
}

interface Genre {
  id: string;
  name: string;
}

function numericId(value: unknown, field: string): string {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value === 'string' && /^\d+$/.test(value)) return value;

  throw new SourceError('INVALID_RESPONSE', `Saikai Scan ${field} must be a numeric ID`);
}

function safeSegment(value: unknown, field: string): string {
  const text = sourceIdText(value, field);

  if (!SAFE.test(text)) throw new SourceError('INVALID_RESPONSE', `Saikai Scan ${field} is not a URL segment`);

  return text;
}

const names = (values: Named[] | null | undefined) =>
  (values ?? []).map((value) => value.name).filter((name): name is string => typeof name === 'string' && name.trim() !== '');

const storageUrl = (path: unknown, field: string) => `${STORAGE}/${sourceIdText(path, field)}`;

function status(value: unknown): NonNullable<Manga['status']> {
  if (value === 'Concluído') return 'completed';
  if (value === 'Em Andamento') return 'ongoing';

  return 'unknown';
}

/** Upstream `Instant.tryParse`: only instants with a zone become dates. */
function instant(value: string | null | undefined): string | undefined {
  if (!value || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return undefined;
  const time = Date.parse(value);

  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

/** Upstream `chapter.toFloatOrNull() ?: -1f`, used only to order releases. */
function order(value: string | undefined): number {
  const number = value !== undefined && /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*$/i.test(value) ? Number(value) : NaN;

  return Number.isFinite(number) ? number : -1;
}

export const createSaikaiScanSource =
  (manifest: SourceManifest): SourceFactory =>
  (provided = createDefaultContext()) => {
    provided = createDefaultContext(provided);
    const policies = provided.httpPolicies!;
    // Upstream: one API request every 2 s and one storage request per second.
    const api = policies.limit(provided.http, provided.clock, { requestsPerSecond: 0.5, hosts: [API_HOST] });
    const context: SourceContext = {
      ...provided,
      http: policies.limit(api, provided.clock, { requestsPerSecond: 1, hosts: [STORAGE_HOST] }),
    };

    return defineSource(manifest, (context) => {
      let genres: Genre[] | undefined;
      let loadedAt = 0;
      let loading: Promise<Genre[]> | undefined;

      const json = async <T>(path: string, parameters: Record<string, string>, options: OperationOptions = {}): Promise<T> => {
        const query = new URLSearchParams(parameters).toString();
        const url = `${API}${path}${query ? `?${query}` : ''}`;
        const response = await inspectChallenge(
          await context.http.request({
            url,
            headers: { Accept: 'application/json, text/plain, */*', Referer: `${SITE}/`, Origin: SITE },
            ...(options.signal ? { signal: options.signal } : {}),
          }),
          url,
        );

        if (!response.ok) {
          await response.body?.cancel();

          throw new SourceError('HTTP_ERROR', 'Saikai Scan request failed', { url, status: response.status });
        }

        const result = await readSourceJson<T>(response, url);

        if (!result || typeof result !== 'object') throw new SourceError('INVALID_RESPONSE', 'Saikai Scan response changed', { url });

        return result;
      };
      const check = (reference: { sourceId: string }) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };
      const manga = (dto: StoryDto): Manga => {
        const slug = safeSegment(dto.slug, 'story slug');
        const synopsis = typeof dto.synopsis === 'string' ? dto.synopsis : '';
        const description = selectAll(parseHtml(synopsis), 'p').map(htmlText).join('\n\n');

        return {
          sourceId: manifest.id,
          id: slug,
          title: sourceIdText(dto.title, 'story title'),
          url: mangaUrl(slug),
          metadata: { slug },
          coverUrl: storageUrl(dto.image, 'story image'),
          authors: names(dto.authors),
          artists: names(dto.artists),
          genres: names(dto.genres),
          status: status(dto.status?.name),
          ...(description ? { description } : {}),
        };
      };
      const chapter = (dto: ReleaseDto, story: string, parent: Manga): Chapter => {
        const id = numericId(dto.id, 'release id');
        const slug = safeSegment(dto.slug, 'release slug');
        const number = sourceIdText(dto.chapter, 'release chapter').trim();
        const title = dto.title ?? '';
        const uploadedAt = instant(dto.published_at);

        return {
          sourceId: manifest.id,
          id,
          mangaId: parent.id,
          name: `Capítulo ${number}${title ? ` - ${title}` : ''}`,
          number,
          scanlator: 'Saikai Scan',
          url: chapterUrl(story, id, slug),
          metadata: { releaseSlug: slug },
          ...(uploadedAt ? { uploadedAt } : {}),
        };
      };
      const page = (result: Result<StoryDto[]>, page: number): MangasPage => {
        if (!Array.isArray(result.data)) throw new SourceError('INVALID_RESPONSE', 'Saikai Scan story list changed');
        const meta = result.meta;

        return {
          items: result.data.map(manga),
          page,
          hasNextPage:
            !!meta && typeof meta.current_page === 'number' && typeof meta.last_page === 'number' && meta.current_page < meta.last_page,
        };
      };
      const search = async (
        number: number,
        query: string,
        filters: Readonly<Record<string, JsonValue>> | undefined,
        options?: OperationOptions,
      ): Promise<MangasPage> => {
        positivePage(number);
        const parameters: Record<string, string> = {
          format: COMIC_FORMAT_ID,
          q: query,
          sortProperty: 'pageViews',
          sortDirection: 'desc',
          page: String(number),
          per_page: PER_PAGE,
          relationships: 'language,type,format',
        };

        // The upstream filter list replaces the order with its own (default: page views, descending).
        if (filters) {
          const selected = searchFilters(filters);

          if (selected.country) parameters.country = selected.country;
          if (selected.status) parameters.status = selected.status;
          parameters.sortProperty = selected.sort.key;
          parameters.sortDirection = selected.sort.direction;

          if (selected.genres.length) parameters.genres = selected.genres.join(',');
        }

        return page(await json<Result<StoryDto[]>>('/api/stories', parameters, options), number);
      };
      const loadGenres = async (options?: OperationOptions) => {
        if (genres && context.clock.now() - loadedAt < FILTER_TTL) return genres;
        loading ??= json<Result<Array<{ id?: unknown; name?: unknown }>>>('/api/genres', {}, options)
          .then((result) => {
            if (!Array.isArray(result.data)) throw new SourceError('INVALID_RESPONSE', 'Saikai Scan genres response changed');
            genres = result.data.map((genre) => ({ id: numericId(genre.id, 'genre id'), name: sourceIdText(genre.name, 'genre name') }));
            loadedAt = context.clock.now();

            return genres;
          })
          .finally(() => {
            loading = undefined;
          });

        return loading;
      };
      const storySlug = (reference: Manga) => {
        const slug = reference.id;

        if (!SAFE.test(slug) || (reference.metadata.slug !== undefined && reference.metadata.slug !== slug)) {
          throw new SourceError('INVALID_ARGUMENT', 'Saikai Scan story identity does not match its opaque reference');
        }

        return slug;
      };
      const releaseId = (reference: Chapter | Page) => {
        const id = 'chapterId' in reference ? reference.chapterId : reference.id;
        const parsed = parseChapterUrl(reference.url);

        if (!parsed || parsed.release !== id || !reference.url.startsWith(`${SITE}/`)) {
          throw new SourceError('INVALID_ARGUMENT', 'Saikai Scan chapter URL does not match the chapter identity');
        }

        return id;
      };
      const pageImage = (reference: Page) => {
        check(reference);
        releaseId(reference);

        try {
          const url = new URL(reference.imageUrl ?? '');

          if (url.protocol === 'https:' && url.hostname === STORAGE_HOST) return url.href;
        } catch {
          // Reported below.
        }

        throw new SourceError('INVALID_ARGUMENT', 'Saikai Scan image URL is invalid');
      };

      return {
        upstreamIdentity: saikaiScanIdentity(),
        getPopularManga: (number, options) => search(number, '', undefined, options),
        async getLatestUpdates(number, options) {
          positivePage(number);
          const result = await json<Result<StoryDto[]>>(
            '/api/lancamentos',
            {
              format: COMIC_FORMAT_ID,
              page: String(number),
              per_page: PER_PAGE,
              relationships: 'language,type,format,latestReleases.separator',
            },
            options,
          );

          return page(result, number);
        },
        getSearchManga: (input, options) => search(input.page, input.query?.trim() ?? '', input.filters ?? {}, options),
        async getFilters(options): Promise<FilterDefinition[]> {
          const loaded = await loadGenres(options);

          return [
            ...structuredClone(staticFilters),
            ...(loaded.length
              ? [
                  {
                    id: 'genres',
                    label: GENRE_LABEL,
                    type: 'multi-select' as const,
                    dynamic: true,
                    defaultValue: [],
                    choices: loaded.map((genre) => ({ value: genre.id, label: genre.name })),
                  },
                ]
              : []),
          ];
        },
        async getMangaUpdate(input, options) {
          check(input.manga);

          if (!input.fetchDetails && !input.fetchChapters) {
            return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          }

          const slug = storySlug(input.manga);
          const result = await json<Result<StoryDto[]>>(
            '/api/stories',
            {
              format: COMIC_FORMAT_ID,
              slug,
              per_page: '1',
              relationships: 'releases,language,type,format,artists,status',
            },
            options,
          );
          const story = Array.isArray(result.data) ? result.data[0] : undefined;

          if (!story) throw new SourceError('INVALID_RESPONSE', 'Saikai Scan did not return the story', { slug });
          const updated = manga(story);

          if (updated.id !== slug) throw new SourceError('INVALID_RESPONSE', 'Saikai Scan returned another story', { slug });
          if (!input.fetchChapters) return { manga: input.fetchDetails ? updated : input.manga };

          const chapters = (story.releases ?? [])
            .filter((release) => (release.is_active ?? 1) === 1)
            .map((release) => chapter(release, slug, input.manga))
            .map((value, index) => ({ value, index }))
            // Upstream: highest chapter number first; the stable sort keeps API order for ties.
            .sort((a, b) => order(b.value.number) - order(a.value.number) || a.index - b.index)
            .map(({ value }) => value);

          return { manga: input.fetchDetails ? updated : input.manga, chapters };
        },
        async getPageList(reference, options): Promise<Page[]> {
          check(reference);
          const id = releaseId(reference);
          const result = await json<Result<ReleaseDto>>(`/api/releases/${id}`, { relationships: 'releaseImages' }, options);
          const images = result.data?.release_images;

          if (!Array.isArray(images) || !images.length) {
            throw new SourceError('INVALID_RESPONSE', 'Saikai Scan returned no chapter images', { url: reference.url });
          }

          return images.map((image, index) => ({
            sourceId: manifest.id,
            id: `${id}:${index}`,
            chapterId: id,
            index,
            url: reference.url,
            imageUrl: storageUrl(image.image, 'release image'),
            metadata: {},
          }));
        },
        async getImageUrl(reference) {
          return pageImage(reference);
        },
        async getImage(reference, options) {
          const url = pageImage(reference);

          return fetchImage(context, reference, options, async () => ({
            url,
            headers: { Referer: `${SITE}/`, Accept: 'image/avif,image/webp,image/*' },
          }));
        },
      };
    })(context);
  };
