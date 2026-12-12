// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/mangotheme (MangoTheme.kt), ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript factory on the public SDK whose options/hooks mirror the Kotlin `open` members; JSON API
// over the SDK transport with the upstream rate limit, cancellation, typed failures, the `x-encrypted` body
// decryption, SDK image acquisition and the offline upstream identity. The optional login is not ported.
import {
  createDefaultContext,
  defineSource,
  fetchImage,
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
  SourceReference,
} from '@manga-happiness/extractor-sdk';
import { decryptMangoPayload } from './decrypt.js';
import {
  absoluteUrl,
  chapterNumberValue,
  formatChapterNumber,
  hasNextPage,
  parseApiDate,
  parseStatus,
  payloadList,
  payloadObject,
  readManga,
  readPages,
  toStoredSlug,
} from './dto.js';
import type { MangoChapterDto, MangoMangaDto } from './dto.js';
import { addMangoThemeFilterQuery, mangoThemeFilters } from './filters.js';
import type { MangoThemeSelectOption, MangoThemeTagFilterOption } from './filters.js';
import { mangoThemeIdentity, mangoThemeMetadata } from './identity.js';

/** Builds the per-request headers of a source (upstream `configureHeaders`), with its own state per source instance. */
export type MangoThemeHeaders = (context: SourceContext) => (options: OperationOptions) => Promise<Record<string, string>>;

export interface MangoThemeOptions {
  manifest: SourceManifest;
  /** Upstream `baseUrl`, without a trailing slash. */
  baseUrl: string;
  /** Upstream `encryptionKey` of `x-encrypted` responses. */
  encryptionKey: string;
  /** Upstream `apiUrl`; defaults to `${baseUrl}/api`. */
  apiUrl?: string;
  /** Upstream `cdnUrl`; defaults to `baseUrl`. */
  cdnUrl?: string;
  /** Upstream `webMangaPathSegment`; defaults to `obra`. */
  webMangaPathSegment?: string;
  /** Upstream `webChapterPathSegment`; defaults to `capitulo`. */
  webChapterPathSegment?: string;
  /** Upstream `webUrlSalt`: when set, web URLs use the timed public reference. */
  webUrlSalt?: string;
  /** Upstream `webUrlWindowMillis`; defaults to two hours. */
  webUrlWindowMillis?: number;
  /** Upstream `buildTimedWebMangaReference`; defaults to `{id}-{hash}`. */
  buildTimedWebMangaReference?: (mangaId: string, hash: string) => string;
  /** Upstream `latestPageSize`; defaults to 24. */
  latestPageSize?: number;
  /** Upstream `searchPageSize`; defaults to 20. */
  searchPageSize?: number;
  /** Upstream `rateLimit(2)`. */
  requestsPerSecond?: number;
  /** Upstream `getStatusFilterOptions()`. */
  statusOptions: readonly MangoThemeSelectOption[];
  /** Upstream `getFormatFilterOptions()`. */
  formatOptions: readonly MangoThemeSelectOption[];
  /** Upstream `getTagFilterOptions()`. */
  tagOptions: readonly MangoThemeTagFilterOption[];
  /** Upstream `configureHeaders` additions over `addMangoThemeHeaders()`. */
  headers?: MangoThemeHeaders;
}

/** Upstream `createTimedWebUrlHash`: the 2-hour public web reference hash of MangoTheme frontends. */
export function mangoThemeTimedHash(mangaId: string, salt: string, now: number, windowMillis: number): string {
  const payload = `${mangaId}-${Math.floor(now / windowMillis)}-${salt}`;
  let hash = 0;

  for (let index = 0; index < payload.length; index++) hash = ((hash << 5) - hash + payload.charCodeAt(index)) | 0;

  return Math.abs(hash).toString(36);
}

/** Creates the factory of a MangoTheme source. */
export function createMangoThemeSource(options: MangoThemeOptions): SourceFactory {
  const { manifest, baseUrl } = options;
  const apiUrl = options.apiUrl ?? `${baseUrl}/api`;
  const cdnUrl = options.cdnUrl ?? baseUrl;
  const mangaSegment = options.webMangaPathSegment ?? 'obra';
  const chapterSegment = options.webChapterPathSegment ?? 'capitulo';
  const windowMillis = options.webUrlWindowMillis ?? 7_200_000;
  const timedReference = options.buildTimedWebMangaReference ?? ((mangaId: string, hash: string) => `${mangaId}-${hash}`);
  const latestPageSize = options.latestPageSize ?? 24;
  const searchPageSize = options.searchPageSize ?? 20;
  const filters = mangoThemeFilters(options);
  const acceptLanguage = `${manifest.language}, en-US;q=0.8, en;q=0.7`;

  return (provided = createDefaultContext()) => {
    provided = createDefaultContext(provided);
    const limited: SourceContext = {
      ...provided,
      http: provided.httpPolicies!.limit(provided.http, provided.clock, { requestsPerSecond: options.requestsPerSecond ?? 2 }),
    };

    return defineSource(manifest, (context) => {
      const extraHeaders = options.headers?.(context);
      const headers = async (operation: OperationOptions, base: Record<string, string>): Promise<Record<string, string>> => ({
        ...base,
        'Accept-Language': acceptLanguage,
        ...(extraHeaders ? await extraHeaders(operation) : {}),
      });
      const webReference = (mangaId: string, slug: string | undefined): string =>
        options.webUrlSalt !== undefined
          ? timedReference(mangaId, mangoThemeTimedHash(mangaId, options.webUrlSalt, context.clock.now(), windowMillis))
          : (slug ?? mangaId);
      const mangaUrl = (mangaId: string, slug: string | undefined): string => `${baseUrl}/${mangaSegment}/${webReference(mangaId, slug)}`;
      const chapterUrl = (mangaId: string, number: string, slug: string | undefined): string =>
        `${baseUrl}/${mangaSegment}/${webReference(mangaId, slug)}/${chapterSegment}/${number}`;

      const json = async (url: URL | string, operation: OperationOptions = {}): Promise<unknown> => {
        const href = String(url);
        const response = await context.http.request({
          url: href,
          headers: await headers(operation, {
            Accept: 'application/json, text/plain, */*',
            Referer: `${baseUrl}/`,
            Origin: baseUrl,
          }),
          ...(operation.signal ? { signal: operation.signal } : {}),
        });

        if (!response.ok) {
          await response.body?.cancel();

          throw new SourceError('HTTP_ERROR', 'MangoTheme API request failed', { url: href, status: response.status });
        }

        if ((response.headers.get('x-encrypted') ?? '').toLowerCase() !== 'true') return readSourceJson<unknown>(response, href);
        const decrypted = await decryptMangoPayload(await response.text(), options.encryptionKey);

        try {
          return JSON.parse(decrypted) as unknown;
        } catch {
          throw new SourceError('INVALID_RESPONSE', 'MangoTheme decrypted payload is not JSON', { url: href });
        }
      };

      const manga = (dto: MangoMangaDto, fallbackSlug?: string): Manga => {
        const slug = toStoredSlug(dto.slug ?? fallbackSlug);
        const cover = absoluteUrl(dto.coverImage ?? dto.bannerImage, cdnUrl);
        const description = dto.description?.trim() ? dto.description : undefined;
        const genres = dto.tags.map((tag) => tag.trim());

        return {
          sourceId: manifest.id,
          id: dto.id,
          title: dto.title,
          url: mangaUrl(dto.id, slug),
          metadata: mangoThemeMetadata(slug),
          ...(cover ? { coverUrl: cover } : {}),
          ...(description ? { description } : {}),
          ...(genres.length ? { genres } : {}),
          status: parseStatus(dto.statusName, dto.statusId),
        };
      };

      const chapter = (dto: MangoChapterDto, parent: Manga, slug: string | undefined): Chapter => {
        const number = formatChapterNumber(dto.number);
        const uploadedAt = parseApiDate(dto.createdAt ?? dto.updatedAt);

        return {
          sourceId: manifest.id,
          id: number,
          mangaId: parent.id,
          name: `Capitulo ${number}`,
          number,
          url: chapterUrl(dto.mangaId, number, slug),
          metadata: { mangaId: dto.mangaId },
          ...(uploadedAt ? { uploadedAt } : {}),
        };
      };

      const mangasPage = async (url: URL | string, page: number, operation?: OperationOptions): Promise<MangasPage> => {
        const body = await json(url, operation);

        return {
          items: payloadList(body, String(url)).map((value) => manga(readManga(value, String(url)))),
          page,
          hasNextPage: hasNextPage(body),
        };
      };

      const check = (reference: SourceReference) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };

      return {
        upstreamIdentity: mangoThemeIdentity({ mangaUrl }),
        async getPopularManga(page, operation) {
          positivePage(page);
          const url = `${apiUrl}/obras/top10/views?periodo=total`;
          const body = await json(url, operation);

          return { items: payloadList(body, url).map((value) => manga(readManga(value, url))), page, hasNextPage: false };
        },
        async getLatestUpdates(page, operation) {
          positivePage(page);

          return mangasPage(`${apiUrl}/capitulos/recentes?pagina=${page}&limite=${latestPageSize}`, page, operation);
        },
        async getSearchManga(input, operation) {
          const page = positivePage(input.page);
          const state: Record<string, JsonValue> = resolveFilters(filters, input.filters);
          const url = new URL(`${apiUrl}/obras`);

          url.searchParams.append('pagina', String(page));
          url.searchParams.append('limite', String(searchPageSize));

          if (input.query?.trim()) url.searchParams.append('busca', input.query);
          addMangoThemeFilterQuery(url, state);

          return mangasPage(url, page, operation);
        },
        async getFilters() {
          return structuredClone(filters);
        },
        async getMangaUpdate(input, operation) {
          check(input.manga);

          if (!input.fetchDetails && !input.fetchChapters) {
            return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          }

          const stored = typeof input.manga.metadata.slug === 'string' ? toStoredSlug(input.manga.metadata.slug) : undefined;
          const url = `${apiUrl}/obras/${encodeURIComponent(sourceIdText(input.manga.id))}`;
          const dto = readManga(payloadObject(await json(url, operation), url), url);
          const fallbackSlug = toStoredSlug(dto.slug ?? stored);
          const chapters = dto.chapters
            .map((value) => ({ value, order: chapterNumberValue(value.number) ?? -1 }))
            .sort((left, right) => right.order - left.order)
            .map(({ value }) => chapter(value, input.manga, fallbackSlug));

          return {
            manga: input.fetchDetails ? manga(dto, stored) : input.manga,
            ...(input.fetchChapters ? { chapters } : {}),
          };
        },
        async getPageList(reference, operation): Promise<Page[]> {
          check(reference);
          const mangaId = typeof reference.metadata.mangaId === 'string' ? reference.metadata.mangaId : reference.mangaId;
          const url = `${apiUrl}/obras/${encodeURIComponent(sourceIdText(mangaId))}/capitulos/${encodeURIComponent(sourceIdText(reference.id))}`;
          const images = readPages(payloadObject(await json(url, operation), url), url)
            .sort((left, right) => left.number - right.number)
            .flatMap((page) => (page.url?.trim() ? [absoluteUrl(page.url, cdnUrl)!] : []));

          if (!images.length) throw new SourceError('INVALID_RESPONSE', 'No valid page URLs found in chapter response', { url });

          return images.map((imageUrl, index) => ({
            sourceId: manifest.id,
            id: `${mangaId}:${reference.id}:${index}`,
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
        async getImage(page, operation) {
          check(page);

          return fetchImage(context, page, operation, async (reference, resolveOptions) => ({
            url: sourceIdText(reference.imageUrl, 'image URL'),
            headers: await headers(resolveOptions, {
              Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
              Referer: `${baseUrl}/`,
            }),
          }));
        },
      };
    })(limited);
  };
}
