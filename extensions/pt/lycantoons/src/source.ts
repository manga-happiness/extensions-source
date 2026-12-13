// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/lycantoons (LycanToons.kt, Dto.kt),
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port on the public SDK: shared 2 requests/second limit, typed errors instead of
// empty results, validated slugs and image URLs, textual chapter numbers, UTC ISO dates and
// cancellable transport and image streams; pages fetched as browser navigations and covers and images as
// image loads, with the fetch metadata a browser sends for each.
import {
  createDefaultContext,
  defineSource,
  fetchImage,
  inspectChallenge,
  positivePage,
  readImageResponse,
  readSourceJson,
  resolveFilters,
  sourceIdText,
  SourceError,
} from '@manga-happiness/extractor-sdk';
import type {
  Chapter,
  HttpRequest,
  JsonObject,
  JsonValue,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  SourceContext,
  SourceFactory,
  SourceManifest,
} from '@manga-happiness/extractor-sdk';
import { filters, tagMapping } from './filters.js';
import { lycanToonsIdentity, seriesUrl, SITE } from './identity.js';
import { extractNextJs, hasKeys } from './next-js.js';

const PAGE_LIMIT = 20;
const SEGMENT = /^[^/?#\s]+$/;
const NUMBER = /^\d+(?:\.\d+)?$/;
const OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;

interface SeriesDto {
  title?: unknown;
  slug?: unknown;
  coverUrl?: unknown;
  author?: unknown;
  artist?: unknown;
  description?: unknown;
  genre?: unknown;
  status?: unknown;
}

interface ChapterDto {
  numero?: unknown;
  createdAt?: unknown;
  pageCount?: unknown;
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);

function slugText(value: unknown, field: string): string {
  const slug = sourceIdText(value, field);

  if (!SEGMENT.test(slug)) throw new SourceError('INVALID_RESPONSE', `${field} is not a URL path segment`);

  return slug;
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
  switch (typeof value === 'string' ? value.toLowerCase() : '') {
    case 'ongoing':
      return 'ongoing';
    case 'completed':
      return 'completed';
    case 'hiatus':
      return 'hiatus';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'unknown';
  }
}

const person = (value: unknown) => {
  const name = text(value)?.trim();

  return name && name !== '-' ? [name] : undefined;
};

function manga(dto: SeriesDto, manifest: SourceManifest): Manga {
  const slug = slugText(dto.slug, 'series slug');
  const genres = Array.isArray(dto.genre)
    ? dto.genre
        .filter((tag): tag is string => typeof tag === 'string')
        .map((tag) => tagMapping.find(([value]) => value === tag)?.[1] ?? tag)
    : [];
  const coverUrl = httpUrl(dto.coverUrl);
  const description = text(dto.description);
  const authors = person(dto.author);
  const artists = person(dto.artist);

  return {
    sourceId: manifest.id,
    id: slug,
    title: sourceIdText(dto.title, 'series title'),
    url: seriesUrl(slug),
    metadata: { slug },
    status: status(dto.status),
    ...(coverUrl ? { coverUrl } : {}),
    ...(description ? { description } : {}),
    ...(authors ? { authors } : {}),
    ...(artists ? { artists } : {}),
    ...(genres.length ? { genres } : {}),
  };
}

function chapterLabel(value: unknown): string {
  const label = typeof value === 'number' && Number.isFinite(value) ? String(value) : typeof value === 'string' ? value.trim() : '';

  if (!label || !SEGMENT.test(label)) throw new SourceError('INVALID_RESPONSE', 'Lycan Toons chapter number changed');

  return label;
}

function chapter(dto: ChapterDto, slug: string, manifest: SourceManifest): Chapter {
  const label = chapterLabel(dto.numero);
  const pageCount = Number.isSafeInteger(dto.pageCount) ? (dto.pageCount as number) : undefined;
  const createdAt = text(dto.createdAt);
  const uploadedAt =
    createdAt && OFFSET.test(createdAt) && Number.isFinite(Date.parse(createdAt)) ? new Date(createdAt).toISOString() : undefined;
  const metadata: JsonObject = { slug, number: label, ...(pageCount === undefined ? {} : { pageCount }) };

  return {
    sourceId: manifest.id,
    id: label,
    mangaId: slug,
    name: `Capítulo ${label}`,
    url: `${seriesUrl(slug)}/${encodeURIComponent(label)}${pageCount === undefined ? '' : `?pages=${pageCount}`}`,
    metadata,
    ...(NUMBER.test(label) ? { number: label.replace(/^0+(?=\d)/, '') } : {}),
    ...(uploadedAt ? { uploadedAt } : {}),
  };
}

/** Upstream `chapter_number`, `-1` when the label is not numeric. */
const order = (value: Chapter) => (value.number ? Number(value.number) : -1);

/** What a browser sends when it opens one of the site's pages: the only request the site serves its pages to. */
const pageHeaders = {
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  Referer: `${SITE}/`,
  'Sec-Fetch-Site': 'same-origin',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-User': '?1',
  'Sec-Fetch-Dest': 'document',
  'Upgrade-Insecure-Requests': '1',
};

/**
 * What a page of the site sends when it shows an image at [url]: covers and chapter images come from
 * `cdn.lycantoons.com`, the same site, and the site refuses an image request without this fetch metadata.
 */
function imageHeaders(url: string): Record<string, string> {
  const site = new URL(SITE);
  const target = new URL(url);
  const sameSite = target.hostname === site.hostname || target.hostname.endsWith(`.${site.hostname}`);

  return {
    Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
    Referer: `${SITE}/`,
    'Sec-Fetch-Site': target.origin === site.origin ? 'same-origin' : sameSite ? 'same-site' : 'cross-site',
    'Sec-Fetch-Mode': 'no-cors',
    'Sec-Fetch-Dest': 'image',
  };
}

export const createLycanToonsSource =
  (manifest: SourceManifest): SourceFactory =>
  (provided = createDefaultContext()) => {
    provided = createDefaultContext(provided);
    const limited: SourceContext = {
      ...provided,
      http: provided.httpPolicies!.limit(provided.http, provided.clock, { requestsPerSecond: 2 }),
    };

    return defineSource(manifest, (context) => {
      /**
       * The site refuses requests whose fetch metadata a browser would not send: API calls go as same-origin XHRs
       * (the default here), pages as navigations ([pageHeaders]) and covers and images as image loads
       * ([imageHeaders]).
       */
      const request = async (input: HttpRequest, options: OperationOptions = {}): Promise<Response> => {
        const response = await inspectChallenge(
          await context.http.request({
            ...input,
            headers: {
              Accept: '*/*',
              Referer: `${SITE}/`,
              'Sec-Fetch-Site': 'same-origin',
              'Sec-Fetch-Mode': 'cors',
              'Sec-Fetch-Dest': 'empty',
              ...input.headers,
            },
            ...(options.signal ? { signal: options.signal } : {}),
          }),
          input.url,
        );

        if (!response.ok) {
          await response.body?.cancel();

          throw new SourceError('HTTP_ERROR', 'Lycan Toons request failed', { url: input.url, status: response.status });
        }

        return response;
      };
      const json = async <T>(input: HttpRequest, options?: OperationOptions): Promise<T> =>
        readSourceJson<T>(
          await request({ ...input, headers: { Accept: 'application/json, text/plain, */*', ...input.headers } }, options),
          input.url,
        );
      const nextData = async (url: string, keys: string[], options?: OperationOptions): Promise<JsonObject> => {
        const response = await request({ url, headers: pageHeaders }, options);
        const contentType = response.headers.get('content-type') ?? '';
        const body = await response.text();

        if (!/text\/html|text\/x-component/i.test(contentType) && !body.trimStart().startsWith('<')) {
          throw new SourceError('INVALID_RESPONSE', 'Lycan Toons page is not a Next.js document', { url });
        }

        const found = extractNextJs(body, contentType, hasKeys(...keys));

        if (!found || Array.isArray(found)) throw new SourceError('INVALID_RESPONSE', 'Lycan Toons page data changed', { url });

        return found;
      };
      const listing = (items: unknown, hasNextPage: boolean, page: number): MangasPage => {
        if (!Array.isArray(items)) throw new SourceError('INVALID_RESPONSE', 'Lycan Toons listing changed');

        return { items: items.map((item: SeriesDto) => manga(item, manifest)), page, hasNextPage };
      };
      const metrics = async (path: string, page: number, options?: OperationOptions): Promise<MangasPage> => {
        positivePage(page);
        const url = `${SITE}/api/metrics/${path}?limit=${PAGE_LIMIT}&page=${page}`;
        const result = await json<{ data?: unknown; pagination?: { hasNext?: unknown } | null }>({ url }, options);

        return listing(result.data, result.pagination?.hasNext === true, page);
      };
      const check = (reference: { sourceId: string }) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };
      const referenceSlug = (value: JsonValue | undefined, fallback: string) => {
        const slug = typeof value === 'string' ? value : fallback;

        if (!SEGMENT.test(slug)) throw new SourceError('INVALID_ARGUMENT', 'Lycan Toons reference has no valid slug');

        return slug;
      };

      return {
        upstreamIdentity: lycanToonsIdentity(),
        getPopularManga: (page, options) => metrics('popular', page, options),
        getLatestUpdates: (page, options) => metrics('recently-updated', page, options),
        async getSearchManga(input, options) {
          const page = positivePage(input.page);
          const selected = resolveFilters(filters, input.filters);
          const tags = [...(selected.tags as string[])];
          let search = input.query ?? '';
          const genre = tagMapping.find(([, label]) => label.toLocaleLowerCase('pt-BR') === search.toLocaleLowerCase('pt-BR'));

          // Searching a genre name searches its tag instead, as upstream does.
          if (genre) {
            tags.push(genre[0]);
            search = '';
          }

          const url = `${SITE}/api/series`;
          const result = await json<{ series?: unknown; pagination?: { hasNextPage?: unknown } | null }>(
            {
              url,
              method: 'POST',
              headers: { 'Content-Type': 'application/json; charset=utf-8', Origin: SITE },
              body: JSON.stringify({
                limit: PAGE_LIMIT,
                page,
                search,
                seriesType: selected.seriesType,
                status: selected.status,
                tags: [...new Set(tags)],
              }),
            },
            options,
          );

          if (typeof result.pagination?.hasNextPage !== 'boolean') throw new SourceError('INVALID_RESPONSE', 'Lycan Toons search changed');

          return listing(result.series, result.pagination.hasNextPage, page);
        },
        async getFilters() {
          return structuredClone(filters);
        },
        async getMangaUpdate(input, options) {
          check(input.manga);

          if (!input.fetchDetails && !input.fetchChapters) {
            return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          }

          const slug = referenceSlug(input.manga.metadata.slug, input.manga.id);
          const [details, chapters] = await Promise.all([
            input.fetchDetails ? nextData(seriesUrl(slug), ['title', 'slug'], options).then((dto) => manga(dto, manifest)) : input.manga,
            input.fetchChapters
              ? nextData(`${seriesUrl(slug)}/1`, ['capitulos'], options).then((data) => {
                  if (!Array.isArray(data.capitulos)) throw new SourceError('INVALID_RESPONSE', 'Lycan Toons chapter list changed');
                  const seen = new Set<string>();

                  return data.capitulos
                    .map((value) => chapter(value as ChapterDto, slug, manifest))
                    .filter((value) => !seen.has(value.id) && Boolean(seen.add(value.id)))
                    .sort((left, right) => order(right) - order(left));
                })
              : undefined,
          ]);

          return { manga: details, ...(chapters ? { chapters } : {}) };
        },
        async getPageList(reference, options): Promise<Page[]> {
          check(reference);
          const slug = referenceSlug(reference.metadata.slug, reference.mangaId);
          const number = referenceSlug(reference.metadata.number, reference.id);

          if (number !== reference.id) throw new SourceError('INVALID_ARGUMENT', 'Lycan Toons chapter reference is inconsistent');
          const pages = reference.metadata.pageCount;
          const url = `${seriesUrl(slug)}/${encodeURIComponent(number)}${Number.isSafeInteger(pages) ? `?pages=${pages as number}` : ''}`;
          const { capituloId } = await nextData(url, ['capituloId'], options);

          if (!Number.isSafeInteger(capituloId)) throw new SourceError('INVALID_RESPONSE', 'Lycan Toons chapter id changed', { url });
          const result = await json<{ pages?: unknown }>({ url: `${SITE}/api/chapters/${capituloId as number}/view-pages` }, options);

          if (!Array.isArray(result.pages) || !result.pages.length) {
            throw new SourceError('INVALID_RESPONSE', 'Lycan Toons returned no chapter images', { url });
          }

          return result.pages.map((value, index) => {
            const imageUrl = httpUrl(value);

            if (!imageUrl) throw new SourceError('INVALID_RESPONSE', 'Lycan Toons image URL is invalid', { url });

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

          if (!url) throw new SourceError('INVALID_ARGUMENT', 'Lycan Toons image URL is invalid');

          return fetchImage(context, page, options, async () => ({ url, headers: imageHeaders(url) }));
        },
        async getCover(work, options) {
          check(work);
          const url = httpUrl(work.coverUrl);

          if (!url) throw new SourceError('COVER_NOT_FOUND', 'Lycan Toons work has no cover');

          return readImageResponse(await request({ url, headers: imageHeaders(url) }, options), url);
        },
      };
    })(limited);
  };
