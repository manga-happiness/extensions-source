// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi MangaLivre.kt, Dto.kt and Filters.kt at
// 8ca05b73ada878e8619bd9ed342171bffda107f4; Keiyoushi/Tachiyomi contributors.
// Changes: standalone TypeScript/SDK, explicit opaque references, validated pages,
// independent update flags, shared session/browser recovery and ISO UTC dates;
// the site's own reader passes its check in a browser instead of a Turnstile token helper,
// reader verification only when the site asks for it (5b8bd40827ccab3d241b9b44e65a56e4de433a87),
// a fixed Portuguese Accept-Language and no deep-link lookup (`getMangaByUrl`).
import {
  createDefaultContext,
  defineSource,
  fetchImage,
  positivePage,
  readSourceJson,
  resolvePreferences,
  sourceIdText,
  SourceError,
  sourceLog,
} from '@manga-happiness/extractor-sdk';
import type {
  Chapter,
  FilterDefinition,
  Manga,
  MangasPage,
  OperationOptions,
  PreferenceDefinition,
  SourceContext,
  SourceFactory,
} from '@manga-happiness/extractor-sdk';
import { manifest } from './manifest.js';
import { toonLivreIdentity } from './identity.js';
import { collectReader } from './reader.js';
import { boundTo, contextScope, checkReaderScope, parseReaderAccess, readReaderJson, readerPages, record } from './reader-data.js';
import type { ReaderResult } from './reader-data.js';
import { ReaderImages } from './reader-images.js';
import { ReaderLimit } from './reader-limit.js';
import { normalizeChapterImage } from './pages.js';
import { mangaDescription } from './description.js';
import { filterDefinitions, filterParameters, genreList, LATEST_SORT, POPULAR_SORT } from './filters.js';

const SITE = 'https://toonlivre.net';
const API = `${SITE}/api`;
/** The site redirects requests without Portuguese; upstream derives the list from device locales, ensuring pt. */
const LANGUAGE = 'pt-BR,en-US;q=0.9,en;q=0.8';
const FILTER_DATA_TTL_MS = 300_000;

interface ChapterDto {
  id: string;
  number: string;
  label?: string | null;
  timestamp: number;
}

interface MangaDto {
  id: string;
  title: string;
  coverUrl?: string | null;
  type?: string | null;
  authors?: string[] | null;
  artists?: string[] | null;
  genres?: string[] | null;
  description?: string | null;
  alternativeTitle?: string | null;
  rating?: number | null;
  voteCount?: number | null;
  releaseYear?: string | number | null;
  chapters?: ChapterDto[] | null;
  status?: string | null;
}

const preferences: PreferenceDefinition[] = [
  {
    id: 'alternativeTitlePref',
    label: 'Título alternativo',
    description: 'Usa o título alternativo como principal quando disponível.',
    type: 'boolean',
    defaultValue: false,
  },
];
const STATUSES: Record<string, Manga['status']> = {
  ongoing: 'ongoing',
  completed: 'completed',
  hiatus: 'hiatus',
  canceled: 'cancelled',
};
const slug = (title: string) =>
  title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]+/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export const createSource: SourceFactory = (provided = createDefaultContext()) => {
  provided = createDefaultContext(provided);
  const context: SourceContext = {
    ...provided,
    http: provided.httpPolicies!.limit(provided.http, provided.clock, {
      requestsPerSecond: 2,
      hosts: ['toonlivre.net'],
    }),
  };
  const localScope = crypto.randomUUID();
  const scope = () => contextScope(context, localScope);
  const images = new ReaderImages(context, scope);
  const limit = new ReaderLimit(() => context.clock.now(), sourceLog(context));
  // While the site asks every chapter for its check, a direct access before the browser would only be one more start.
  let browserFirst = false;
  const legacyImage = (page: import('@manga-happiness/extractor-sdk').Page) => {
    if (page.chapterId !== page.metadata.chapterId || new URL(page.url).origin !== SITE) {
      throw new SourceError('INVALID_ARGUMENT', 'Image reference does not match the source chapter');
    }

    const url = normalizeChapterImage(
      sourceIdText(page.imageUrl, 'image URL'),
      sourceIdText(page.metadata.mangaId, 'manga ID'),
      sourceIdText(page.metadata.chapterNumber, 'chapter number'),
    );

    if (!url) throw new SourceError('INVALID_ARGUMENT', 'Image reference is outside the authorized chapter');

    return url;
  };

  return defineSource(manifest, (context) => {
    const settings = resolvePreferences(preferences, context.preferences);
    const headers = {
      Accept: 'application/json',
      'Accept-Language': LANGUAGE,
      'X-Requested-With': 'XMLHttpRequest',
      Referer: `${SITE}/`,
    };
    const get = async <T>(path: string, options?: OperationOptions): Promise<T> => {
      const url = `${API}${path}`;
      const response = await context.http.request({
        url,
        headers,
        ...(options?.signal ? { signal: options.signal } : {}),
      });

      if (!response.ok) {
        await response.body?.cancel();

        throw new SourceError('HTTP_ERROR', 'ToonLivre API request failed', {
          url,
          status: response.status,
        });
      }

      return readSourceJson<T>(response, url);
    };
    const manga = (dto: MangaDto): Manga => {
      const id = sourceIdText(dto.id);
      const alternative = dto.alternativeTitle?.trim();
      const canonical = sourceIdText(dto.title, 'manga title');
      const title = settings.alternativeTitlePref === true && alternative ? alternative : canonical;
      const type = dto.type?.trim();
      // Upstream: the alternative and original titles minus the one shown, without blanks or repeats.
      const alternateTitles = [...new Set([alternative, canonical.trim()])].filter(
        (value): value is string => !!value && value !== title.trim(),
      );
      const description = mangaDescription({
        rating: dto.rating,
        voteCount: dto.voteCount,
        type,
        releaseYear: dto.releaseYear,
        description: dto.description,
        alternativeTitles: alternateTitles,
      });

      return {
        sourceId: manifest.id,
        id,
        title,
        url: `${SITE}/${encodeURIComponent(id)}`,
        metadata: { mangaId: id, slug: id, canonicalTitle: canonical },
        ...(description ? { description } : {}),
        ...(alternateTitles.length ? { alternateTitles } : {}),
        ...(dto.coverUrl ? { coverUrl: dto.coverUrl } : {}),
        authors: dto.authors ?? [],
        artists: dto.artists ?? [],
        genres: [...new Set([...(type ? [type] : []), ...(dto.genres ?? [])])],
        status: STATUSES[dto.status?.toLowerCase() ?? ''] ?? 'unknown',
      };
    };
    const chapter = (dto: ChapterDto, parent: MangaDto): Chapter => {
      const mangaId = sourceIdText(parent.id);
      const id = sourceIdText(dto.id);
      const number = sourceIdText(dto.number, 'chapter number');

      if (!Number.isSafeInteger(dto.timestamp) || !Number.isFinite(new Date(dto.timestamp).getTime())) {
        throw new SourceError('INVALID_RESPONSE', 'ToonLivre chapter timestamp is invalid');
      }

      return {
        sourceId: manifest.id,
        id,
        mangaId,
        name: ['Capítulo', number, dto.label?.trim()].filter(Boolean).join(' '),
        number,
        uploadedAt: new Date(dto.timestamp).toISOString(),
        url: `${SITE}/${slug(parent.title)}/${encodeURIComponent(number)}`,
        metadata: { mangaId, chapterId: id, chapterNumber: number },
      };
    };
    const check = (reference: { sourceId: string }) => {
      if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
    };
    const search = async (page: number, query: string, filters: [string, string][], options?: OperationOptions): Promise<MangasPage> => {
      positivePage(page);
      const params = new URLSearchParams({ page: String(page), limit: '24' });

      if (query.trim()) params.set('q', query);

      for (const [key, value] of filters) params.append(key, value);

      const result = await get<{ mangas: MangaDto[]; pagination: { hasNextPage: boolean } }>(`/mangas/search?${params}`, options);

      if (!Array.isArray(result.mangas) || typeof result.pagination?.hasNextPage !== 'boolean') {
        throw new SourceError('INVALID_RESPONSE', 'ToonLivre search response changed');
      }

      return { items: result.mangas.map(manga), page, hasNextPage: result.pagination.hasNextPage };
    };
    let genres: { values: string[]; loadedAt: number } | undefined;
    let loadingGenres: Promise<string[]> | undefined;
    const loadFilters = async (options?: OperationOptions): Promise<FilterDefinition[]> => {
      if (genres && context.clock.now() - genres.loadedAt < FILTER_DATA_TTL_MS) {
        return filterDefinitions(context.clock.now(), genres.values);
      }

      loadingGenres ??= get<unknown>('/mangas?lite=1&includeRecentChapters=0', options)
        .then((value) => {
          const values = genreList(value);

          genres = { values, loadedAt: context.clock.now() };

          return values;
        })
        .finally(() => {
          loadingGenres = undefined;
        });

      return filterDefinitions(context.clock.now(), await loadingGenres);
    };

    return {
      upstreamIdentity: toonLivreIdentity(SITE, slug),
      async getSearchManga(input, options) {
        return search(input.page, input.query ?? '', filterParameters(input.filters, context.clock.now()), options);
      },
      async getPopularManga(page, options) {
        return search(page, '', filterParameters({ ...POPULAR_SORT }, context.clock.now()), options);
      },
      async getLatestUpdates(page, options) {
        return search(page, '', filterParameters({ ...LATEST_SORT }, context.clock.now()), options);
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

        const result = await get<MangaDto>(
          `/manga-by-slug/${encodeURIComponent(String(input.manga.metadata.slug ?? input.manga.id))}`,
          options,
        );

        return {
          manga: input.fetchDetails ? manga(result) : input.manga,
          ...(input.fetchChapters ? { chapters: (result.chapters ?? []).map((value) => chapter(value, result)) } : {}),
        };
      },
      async getPageList(reference, options) {
        check(reference);
        const mangaId = sourceIdText(reference.metadata.mangaId, 'opaque mangaId');
        const chapterId = sourceIdText(reference.metadata.chapterId, 'opaque chapterId');

        if (chapterId !== reference.id || mangaId !== reference.mangaId) {
          throw new SourceError('INVALID_ARGUMENT', 'Chapter identity does not match its opaque reference');
        }

        const reader = new URL(reference.url);

        if (reader.origin !== SITE || reader.username || reader.password) {
          throw new SourceError('INVALID_ARGUMENT', 'ToonLivre reader URL must use the configured source origin');
        }

        const chapterNumber = decodeURIComponent(reader.pathname.split('/').filter(Boolean).at(-1) ?? '');

        sourceIdText(chapterNumber, 'chapter number');

        if (reference.metadata.chapterNumber !== undefined && reference.metadata.chapterNumber !== chapterNumber) {
          throw new SourceError('INVALID_ARGUMENT', 'Reader number does not match its opaque reference');
        }

        const url = `${API}/reader/chapter/access`;
        const toPages = (result: ReaderResult) => {
          if (!Array.isArray(result)) checkReaderScope(result, scope(), context.clock.now());

          return readerPages(context, result, reference, mangaId, chapterNumber);
        };

        if (options?.operationId && context.browser?.getResult) {
          const retained = await context.browser.getResult<ReaderResult>(options.operationId, {
            mangaId,
            chapterId,
            chapterNumber,
          });

          if (retained !== undefined) return toPages(boundTo(retained, scope()));
        }

        limit.check();
        const inBrowser = async () => {
          browserFirst = false;
          let asked = false;
          const result = await collectReader(
            context,
            reference,
            mangaId,
            chapterNumber,
            scope,
            limit,
            (value) => {
              asked = value;
            },
            options,
          );

          browserFirst = asked;

          return toPages(result);
        };

        if (browserFirst) return inBrowser();

        const accessScope = scope();
        const response = await context.http.request({
          url,
          method: 'POST',
          redirect: 'error',
          headers: {
            ...headers,
            'content-type': 'application/json',
            Origin: SITE,
            Referer: reference.url,
          },
          body: JSON.stringify({ mangaId, chapterId }),
          ...(options?.signal ? { signal: options.signal } : {}),
        });
        let result: Record<string, unknown>;

        try {
          result = record(await readReaderJson(response));
        } catch (error) {
          if (!response.ok) {
            throw new SourceError('HTTP_ERROR', 'ToonLivre reader access failed', {
              status: response.status,
            });
          }

          throw error;
        }

        if (accessScope.id !== scope().id || accessScope.generation !== scope().generation) {
          throw new SourceError('STALE_SESSION', 'Identity changed during ToonLivre reader access');
        }

        if (response.ok) return toPages(parseReaderAccess(result, reference, mangaId, chapterNumber, accessScope, context.clock.now()));
        // The site says when readers have to wait and when an access needs its Turnstile check, as upstream reads it; the
        // browser lets the site's own reader pass it. Any other refusal is an error.
        const refusal = limit.refusal(response.status, result);

        if (refusal) throw refusal;
        if (result.requiresTurnstile === true) return inBrowser();

        throw new SourceError('HTTP_ERROR', typeof result.error === 'string' ? result.error : 'ToonLivre reader access failed', {
          status: response.status,
        });
      },
      async getImageUrl(page, options) {
        check(page);

        if (page.metadata.readerRef !== undefined) return images.url(page, options);

        return legacyImage(page);
      },
      async getImage(page, options) {
        check(page);

        if (page.metadata.readerRef !== undefined) return images.image(page, options);

        return fetchImage(context, page, options, async (value) => ({
          url: legacyImage(value),
          redirect: 'error',
          headers: { Referer: value.url, 'Accept-Language': LANGUAGE, Accept: 'image/*' },
        }));
      },
    };
  })(context);
};
