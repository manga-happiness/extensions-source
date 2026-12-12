// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi MangaLivre.kt, Dto.kt and Filters.kt at
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: standalone TypeScript/SDK, explicit opaque references, validated pages,
// independent update flags, shared session/browser recovery and ISO UTC dates.
import {
  createDefaultContext,
  defineSource,
  fetchImage,
  positivePage,
  readSourceJson,
  resolveFilters,
  resolvePreferences,
  sourceIdText,
  SourceError,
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
import { contextScope, checkReaderScope, parseReaderAccess, readReaderJson, readerPages, record } from './reader-data.js';
import type { ReaderResult } from './reader-data.js';
import { ReaderImages } from './reader-images.js';
import { normalizeChapterImage } from './pages.js';

const SITE = 'https://toonlivre.net';
const API = `${SITE}/api`;
const LANGUAGE = 'pt-BR,en-US;q=0.9,en;q=0.8';

interface ChapterDto {
  id: string;
  number: string;
  timestamp: number;
}

interface MangaDto {
  id: string;
  title: string;
  coverUrl?: string | null;
  authors?: string[] | null;
  artists?: string[] | null;
  genres?: string[] | null;
  description?: string | null;
  alternativeTitle?: string | null;
  chapters?: ChapterDto[] | null;
  status?: string | null;
}

const filters: FilterDefinition[] = [
  {
    id: 'sortBy',
    label: 'Ordem',
    type: 'select',
    defaultValue: 'popular',
    choices: [
      { value: 'popular', label: 'Mais Visualizados' },
      { value: 'release', label: 'Lançamentos' },
      { value: 'updated', label: 'Última Atualização' },
      { value: 'rating', label: 'Melhor Avaliação' },
      { value: 'title', label: 'A-Z' },
    ],
  },
  {
    id: 'sortOrder',
    label: 'Direção',
    type: 'select',
    defaultValue: 'desc',
    choices: [
      { value: 'desc', label: 'Decrescente' },
      { value: 'asc', label: 'Crescente' },
    ],
  },
];
const preferences: PreferenceDefinition[] = [
  {
    id: 'alternativeTitlePref',
    label: 'Título alternativo',
    description: 'Usar títulos alternativos como principal quando disponíveis.',
    type: 'boolean',
    defaultValue: false,
  },
];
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
      const status = dto.status?.toLowerCase();

      return {
        sourceId: manifest.id,
        id,
        title: settings.alternativeTitlePref === true && alternative ? alternative : canonical,
        url: `${SITE}/${encodeURIComponent(id)}`,
        metadata: { mangaId: id, slug: id, canonicalTitle: canonical },
        description: `${dto.description ?? ''}${alternative ? `\n\n\n Nome alternativo: ${alternative}\n` : ''}`,
        ...(alternative ? { alternateTitles: [alternative] } : {}),
        ...(dto.coverUrl ? { coverUrl: dto.coverUrl } : {}),
        authors: dto.authors ?? [],
        artists: dto.artists ?? [],
        genres: dto.genres ?? [],
        status: status === 'ongoing' || status === 'completed' ? status : 'unknown',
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
        name: `Capítulo ${number}`,
        number,
        uploadedAt: new Date(dto.timestamp).toISOString(),
        url: `${SITE}/${slug(parent.title)}/${encodeURIComponent(number)}`,
        metadata: { mangaId, chapterId: id, chapterNumber: number },
      };
    };
    const check = (reference: { sourceId: string }) => {
      if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
    };
    const search = async (page: number, query: string, state: Record<string, unknown>, options?: OperationOptions): Promise<MangasPage> => {
      positivePage(page);
      const params = new URLSearchParams({
        page: String(page),
        limit: '24',
        sortBy: String(state.sortBy),
        sortOrder: String(state.sortOrder),
      });

      if (query.trim()) params.set('q', query);
      const result = await get<{ mangas: MangaDto[]; pagination: { hasNextPage: boolean } }>(`/mangas/search?${params}`, options);

      if (!Array.isArray(result.mangas) || typeof result.pagination?.hasNextPage !== 'boolean') {
        throw new SourceError('INVALID_RESPONSE', 'ToonLivre search response changed');
      }

      return { items: result.mangas.map(manga), page, hasNextPage: result.pagination.hasNextPage };
    };

    return {
      upstreamIdentity: toonLivreIdentity(SITE, slug),
      async getSearchManga(input, options) {
        return search(input.page, input.query ?? '', resolveFilters(filters, input.filters), options);
      },
      async getPopularManga(page, options) {
        return search(page, '', { sortBy: 'popular', sortOrder: 'desc' }, options);
      },
      async getLatestUpdates(page, options) {
        return search(page, '', { sortBy: 'updated', sortOrder: 'desc' }, options);
      },
      async getFilters() {
        return structuredClone(filters);
      },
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

          if (retained !== undefined) return toPages(retained);
        }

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
        if (
          (response.status === 403 && result.error === 'Reader verification required') ||
          (response.status === 429 && result.error === 'Interactive verification already in progress')
        ) {
          return toPages(await collectReader(context, reference, mangaId, chapterNumber, scope(), options));
        }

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
