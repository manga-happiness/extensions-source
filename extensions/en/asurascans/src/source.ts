// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/en/asurascans, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port on the public SDK: API search with filters, Astro props of the details and reader pages
// read with the SDK HTML helpers, the "hide premium chapters" preference, typed failures instead of empty lists,
// cancellable SDK transport/images and the upstream rate limit as a shared context quota. Pages served as scrambled
// tiles and the subscriber-only page API are refused with typed errors (see PORT_NOTES.md).
import {
  createDefaultContext,
  defineSource,
  fetchImage,
  inspectChallenge,
  parseHtml,
  positivePage,
  readSourceJson,
  resolvePreferences,
  sourceIdText,
  SourceError,
} from '@manga-happiness/extractor-sdk';
import type {
  Chapter,
  FilterDefinition,
  HtmlNode,
  HttpTransport,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  PreferenceDefinition,
  SourceContext,
  SourceFactory,
  SourceManifest,
} from '@manga-happiness/extractor-sdk';
import {
  astroProp,
  alternativeTitles,
  chapterDate,
  chapterLocked,
  chapterNumber,
  detailsDescription,
  detailsGenres,
  detailsStatus,
  randomSlug,
  slugText,
} from './dto.js';
import type { ChapterDto, CreatorsDto, DataDto, GenreDto, MangaDetailsDto, MangaDto, MangaUrlDto, PageDto } from './dto.js';
import { filterDefinitions, filterParameters } from './filters.js';
import { asuraScansIdentity } from './identity.js';

const SITE = 'https://asurascans.com';
const API = 'https://api.asurascans.com/api';
const PER_PAGE_LIMIT = 20;
/** Upstream `URL_RANDOM_PART`: the random suffix the site appends to the series slug. */
const URL_RANDOM_PART = /-[a-z0-9]{8}$/;
const CHAPTER_ID = /^\d+(?:\.\d+)?$/;
const HIDE_PREMIUM = 'hidePremiumChapters';
const FILTER_DATA_TTL_MS = 300_000;

const preferences: PreferenceDefinition[] = [
  {
    id: HIDE_PREMIUM,
    label: 'Hide premium chapters',
    description: 'Hides the chapters that require a subscription to view',
    type: 'boolean',
    defaultValue: true,
  },
];

const DOCUMENT_HEADERS = { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', Referer: `${SITE}/` };
const XHR_HEADERS = { Accept: 'application/json, text/plain, */*', Referer: `${SITE}/`, Origin: SITE };

function httpUrl(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value) throw new SourceError('INVALID_RESPONSE', `Asura Scans ${field} is missing`);

  try {
    const url = new URL(value, `${SITE}/`);

    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    // Reported below.
  }

  throw new SourceError('INVALID_RESPONSE', `Asura Scans ${field} is not an HTTP URL`);
}

const optionalUrl = (value: unknown, field: string) => (value ? httpUrl(value, field) : undefined);

export const createAsuraScansSource =
  (manifest: SourceManifest): SourceFactory =>
  (provided = createDefaultContext()) => {
    provided = createDefaultContext(provided);
    // Upstream: rateLimit(2, 2.seconds) on everything except paths containing `/covers/`.
    const limited = provided.httpPolicies!.limit(provided.http, provided.clock, { requestsPerSecond: 1 });
    const raw = provided.http;
    const http: HttpTransport = {
      request: (request) => (new URL(request.url).pathname.includes('/covers/') ? raw : limited).request(request),
    };
    const context: SourceContext = { ...provided, http };

    return defineSource(manifest, (context) => {
      const settings = resolvePreferences(preferences, context.preferences);
      const hidePremium = settings[HIDE_PREMIUM] === true;
      let filterData: { genres: GenreDto[]; creators: CreatorsDto; loadedAt: number } | undefined;
      let loadingFilters: Promise<FilterDefinition[]> | undefined;

      const check = (reference: { sourceId: string }) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };
      const signalOf = (options: OperationOptions = {}) => (options.signal ? { signal: options.signal } : {});
      const failure = async (response: Response, url: string): Promise<never> => {
        await response.body?.cancel().catch(() => {});

        throw new SourceError('HTTP_ERROR', 'Asura Scans request failed', { url, status: response.status });
      };
      const json = async <T>(url: string, options?: OperationOptions): Promise<T> => {
        const response = await inspectChallenge(await context.http.request({ url, headers: XHR_HEADERS, ...signalOf(options) }), url);

        if (!response.ok) return failure(response, url);

        return readSourceJson<T>(response, url);
      };
      /** Fetches a page; the SDK transports already inspect challenges, repeating it covers caller transports. */
      const page = async (url: string, options?: OperationOptions): Promise<Response> =>
        inspectChallenge(await context.http.request({ url, headers: DOCUMENT_HEADERS, ...signalOf(options) }), url);
      const documentOf = async (response: Response, url: string): Promise<HtmlNode> => {
        if (!response.ok) return failure(response, url);

        return parseHtml(await response.text());
      };

      const manga = (dto: MangaDto): Manga => {
        const id = slugText(dto.slug, 'series slug');
        const slug = randomSlug(dto.public_url, SITE);
        const cover = optionalUrl(dto.cover ?? dto.coverUrl, 'cover URL');

        return {
          sourceId: manifest.id,
          id,
          title: sourceIdText(dto.title, 'manga title'),
          url: `${SITE}/comics/${slug}`,
          metadata: { slug },
          ...(cover ? { coverUrl: cover } : {}),
        };
      };
      const search = async (
        pageNumber: number,
        query: string,
        parameters: [string, string][],
        options?: OperationOptions,
      ): Promise<MangasPage> => {
        const url = new URL(`${API}/series`);

        url.searchParams.append('offset', String((pageNumber - 1) * PER_PAGE_LIMIT));
        url.searchParams.append('limit', String(PER_PAGE_LIMIT));

        if (query.trim()) url.searchParams.append('search', query);

        for (const [name, value] of parameters) url.searchParams.append(name, value);

        const result = await json<DataDto<MangaDto[]>>(url.href, options);

        if (!result.meta || (result.data != null && !Array.isArray(result.data))) {
          throw new SourceError('INVALID_RESPONSE', 'Asura Scans series response changed', { url: url.href });
        }

        return { items: (result.data ?? []).map(manga), page: pageNumber, hasNextPage: result.meta.has_more === true };
      };
      /** Upstream `getMangaUrl`: the random slug the site last gave, or the stable slug when none is known. */
      const mangaSlug = (reference: Manga) => {
        const id = slugText(reference.id, 'series slug');
        const known = reference.metadata.slug;

        return known === undefined ? id : slugText(known, 'random slug');
      };
      const chapterUrl = (reference: Chapter) => {
        const slug = reference.metadata.mangaSlug;

        if (typeof slug !== 'string') {
          throw new SourceError('INVALID_ARGUMENT', 'Asura Scans chapter has no site slug; refresh the chapter list');
        }

        if (!CHAPTER_ID.test(reference.id)) throw new SourceError('INVALID_ARGUMENT', 'Asura Scans chapter number is invalid');

        return `${SITE}/comics/${slugText(slug, 'random slug')}/chapter/${reference.id}`;
      };
      const loadFilters = async (options?: OperationOptions): Promise<FilterDefinition[]> => {
        if (filterData && context.clock.now() - filterData.loadedAt < FILTER_DATA_TTL_MS) {
          return filterDefinitions(filterData.genres, filterData.creators);
        }

        loadingFilters ??= (async () => {
          const browse = `${SITE}/browse`;
          const [root, creators] = await Promise.all([
            page(browse, options).then((response) => documentOf(response, browse)),
            json<DataDto<CreatorsDto>>(`${API}/creators`, options),
          ]);
          const genres = astroProp<{ availableGenres?: GenreDto[] }>(root, browse, 'availableGenres').availableGenres;
          const data = creators.data;

          if (
            !Array.isArray(genres) ||
            !genres.every((genre) => typeof genre?.name === 'string' && typeof genre.slug === 'string') ||
            !data ||
            !Array.isArray(data.artists) ||
            !Array.isArray(data.authors) ||
            ![...data.artists, ...data.authors].every((name) => typeof name === 'string')
          ) {
            throw new SourceError('INVALID_RESPONSE', 'Asura Scans filter data changed');
          }

          filterData = { genres, creators: { artists: data.artists, authors: data.authors }, loadedAt: context.clock.now() };

          return filterDefinitions(genres, filterData.creators);
        })().finally(() => {
          loadingFilters = undefined;
        });

        return loadingFilters;
      };

      return {
        upstreamIdentity: asuraScansIdentity(SITE),
        async getPopularManga(pageNumber, options) {
          return search(positivePage(pageNumber), '', filterParameters({ sort: { key: 'popular', direction: 'desc' } }), options);
        },
        async getLatestUpdates(pageNumber, options) {
          return search(positivePage(pageNumber), '', filterParameters({ sort: { key: 'latest', direction: 'desc' } }), options);
        },
        async getSearchManga(input, options) {
          const pageNumber = positivePage(input.page);

          return search(pageNumber, input.query ?? '', filterParameters(input.filters), options);
        },
        getFilters: loadFilters,
        async getPreferences() {
          return structuredClone(preferences);
        },
        async getMangaUpdate(input, options) {
          check(input.manga);

          if (!input.fetchDetails && !input.fetchChapters) {
            return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          }

          let url = `${SITE}/comics/${mangaSlug(input.manga)}`;
          let response = await page(url, options);

          // Upstream retries without the random suffix: the site redirects to the current one.
          if (!response.ok) {
            await response.body?.cancel().catch(() => {});
            url = url.replace(URL_RANDOM_PART, '');
            response = await page(url, options);
          }

          const root = await documentOf(response, url);
          const details = astroProp<MangaDetailsDto>(root, url, 'title', 'description');
          const urls = astroProp<MangaUrlDto>(root, url, 'publicUrl');
          const id = slugText(urls.seriesSlug, 'series slug');
          const slug = randomSlug(urls.publicUrl, SITE);

          if (id !== input.manga.id) {
            throw new SourceError('INVALID_RESPONSE', 'Asura Scans returned another series', { url, expected: input.manga.id, actual: id });
          }

          const reference = { sourceId: manifest.id, id, url: `${SITE}/comics/${slug}`, metadata: { slug } };
          let updated: Manga = { ...input.manga, ...reference };

          if (input.fetchDetails) {
            const cover = optionalUrl(details.coverUrl, 'cover URL');
            const alternatives = alternativeTitles(details);
            const description = detailsDescription(details);

            updated = {
              ...reference,
              title: sourceIdText(details.title, 'manga title'),
              ...(cover ? { coverUrl: cover } : {}),
              ...(alternatives.length ? { alternateTitles: alternatives } : {}),
              ...(description ? { description } : {}),
              ...(details.author ? { authors: [details.author] } : {}),
              ...(details.artist ? { artists: [details.artist] } : {}),
              genres: detailsGenres(details),
              status: detailsStatus(details.status),
            };
          }

          if (!input.fetchChapters) return { manga: updated };
          const list = astroProp<{ chapters?: ChapterDto[] | null }>(root, url, 'chapters').chapters ?? [];

          if (!Array.isArray(list)) throw new SourceError('INVALID_RESPONSE', 'Asura Scans chapter list changed', { url });
          const now = context.clock.now();
          const chapters = list
            .filter((dto) => !(hidePremium && chapterLocked(dto, now)))
            .map((dto): Chapter => {
              const number = chapterNumber(dto.number);
              const uploadedAt = chapterDate(dto.created_at);

              return {
                sourceId: manifest.id,
                id: number,
                mangaId: id,
                name: `${chapterLocked(dto, now) ? '🔒 ' : ''}Chapter ${number}${dto.title ? ` - ${dto.title}` : ''}`,
                number,
                url: `${SITE}/comics/${slug}/chapter/${number}`,
                metadata: { mangaSlug: slug },
                ...(uploadedAt ? { uploadedAt } : {}),
              };
            });

          return { manga: updated, chapters };
        },
        async getPageList(chapter, options): Promise<Page[]> {
          check(chapter);
          const url = chapterUrl(chapter);
          const root = await documentOf(await page(url, options), url);
          let pages: PageDto[];

          try {
            pages = astroProp<{ pages?: PageDto[] | null }>(root, url, 'pages').pages ?? [];
          } catch (error) {
            if (!(error instanceof SourceError) || error.code !== 'INVALID_RESPONSE') throw error;
            pages = [];
          }

          if (!Array.isArray(pages)) throw new SourceError('INVALID_RESPONSE', 'Asura Scans page list changed', { url });

          // Upstream falls back to the subscriber page API with the `access_token` cookie, which sources cannot read.
          if (!pages.length) {
            throw new SourceError('UNSUPPORTED_CAPABILITY', 'Asura Scans chapter requires a signed-in subscription', {
              url,
              capability: 'premiumChapters',
            });
          }

          // Upstream reassembles scrambled tiles with Android bitmaps; the SDK has no image decoder or encoder.
          if (pages.some((dto) => Array.isArray(dto.tiles) && dto.tiles.length > 0)) {
            throw new SourceError('UNSUPPORTED_CAPABILITY', 'Asura Scans chapter images are scrambled tiles', {
              url,
              capability: 'scrambledImages',
            });
          }

          return pages.map((dto, index) => ({
            sourceId: manifest.id,
            id: `${chapter.mangaId}:${chapter.id}:${index}`,
            chapterId: chapter.id,
            index,
            url,
            imageUrl: httpUrl(dto.url, 'image URL'),
            metadata: {},
          }));
        },
        async getImage(reference, options) {
          check(reference);

          return fetchImage(context, reference, options, async (value) => ({
            url: httpUrl(value.imageUrl, 'image URL'),
            headers: { Referer: `${SITE}/`, Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' },
          }));
        },
      };
    })(context);
  };
