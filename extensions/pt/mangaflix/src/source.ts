// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi MangaFlix.kt, Dto.kt and Filters.kt at
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: standalone TypeScript, lazy genres with explicit partial metadata,
// UTC ISO dates, cancellable SDK transport/images, selective update flags and shared context quotas.
import {
  createDefaultContext,
  defineSource,
  fetchImage,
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
  SourceContext,
  SourceFactory,
} from '@manga-happiness/extractor-sdk';
import { manifest } from './manifest.js';
import { mangaFlixIdentity } from './identity.js';

const API = 'https://api.mangaflix.net/v1';
const SITE = 'https://mangaflix.net';

interface Genre {
  _id: string;
  name: string;
}

interface MangaDto {
  _id: string;
  name: string;
  description?: string | null;
  poster?: { default_url?: string | null } | null;
  genres?: Array<{ name: string } | string>;
  chapters?: ChapterDto[];
}

interface ChapterDto {
  _id: string;
  number: string;
  name?: string | null;
  iso_date?: string | null;
  owners?: Array<{ name: string }>;
}

export const createSource: SourceFactory = (provided = createDefaultContext()) => {
  provided = createDefaultContext(provided);
  const context: SourceContext = {
    ...provided,
    http: provided.httpPolicies!.limit(provided.http, provided.clock, { requestsPerSecond: 2 }),
  };

  return defineSource(manifest, (context) => {
    let genres: Genre[] | undefined;
    let loadedAt = 0;
    let loading: Promise<Genre[]> | undefined;
    const json = async <T>(path: string, options: OperationOptions = {}): Promise<T> => {
      const url = `${API}${path}`;
      const response = await context.http.request({
        url,
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `${SITE}/`,
        },
        ...(options.signal ? { signal: options.signal } : {}),
      });

      if (!response.ok) {
        await response.body?.cancel();

        throw new SourceError('HTTP_ERROR', 'MangaFlix API request failed', {
          url,
          status: response.status,
        });
      }

      return readSourceJson<T>(response, url);
    };
    const loadGenres = async (options: OperationOptions = {}): Promise<Genre[]> => {
      if (genres && context.clock.now() - loadedAt < 300000) return genres;
      if (!loading) {
        loading = json<{ data: Genre[] }>('/genres?include_adult=true&selected_language=pt-br', options)
          .then((result) => {
            if (!Array.isArray(result.data)) throw new SourceError('INVALID_RESPONSE', 'MangaFlix genres response changed');
            genres = result.data.map((genre) => ({
              _id: sourceIdText(genre._id),
              name: sourceIdText(genre.name, 'genre name'),
            }));
            loadedAt = context.clock.now();

            return genres;
          })
          .finally(() => {
            loading = undefined;
          });
      }

      return loading;
    };
    const manga = (dto: MangaDto): Manga => {
      const id = sourceIdText(dto._id);
      const references = dto.genres ?? [];
      const unresolved = references.filter(
        (genre): genre is string => typeof genre === 'string' && !genres?.some((known) => known._id === genre),
      );

      return {
        sourceId: manifest.id,
        id,
        title: sourceIdText(dto.name, 'manga title'),
        url: `${SITE}/br/manga/${encodeURIComponent(id)}`,
        metadata: {
          upstreamId: id,
          ...(unresolved.length ? { genresPartial: true, unresolvedGenreIds: unresolved } : {}),
        },
        genres: references.flatMap((genre) =>
          typeof genre === 'string'
            ? genres?.find((known) => known._id === genre)?.name
              ? [genres.find((known) => known._id === genre)!.name]
              : []
            : [genre.name],
        ),
        ...(dto.poster?.default_url ? { coverUrl: dto.poster.default_url } : {}),
        ...(dto.description ? { description: dto.description } : {}),
      };
    };
    const latest = async (page: number, options?: OperationOptions): Promise<MangasPage> => {
      positivePage(page);
      const result = await json<{ data: MangaDto[] }>('/latest-releases?selected_language=pt-br', options);

      return { items: result.data.map(manga), page, hasNextPage: false };
    };
    const chapter = (dto: ChapterDto, parent: Manga): Chapter => {
      const id = sourceIdText(dto._id);
      const result: Chapter = {
        sourceId: manifest.id,
        id,
        mangaId: parent.id,
        name: dto.name?.trim() || `Capítulo ${dto.number}`,
        number: String(dto.number),
        url: `${SITE}/br/manga/${encodeURIComponent(id)}`,
        metadata: { chapterId: id },
        scanlator: (dto.owners ?? []).map((owner) => owner.name).join(','),
      };

      if (dto.iso_date) {
        if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(dto.iso_date) || !Number.isFinite(Date.parse(dto.iso_date))) {
          throw new SourceError('INVALID_RESPONSE', 'MangaFlix chapter date must carry a valid timezone');
        }

        result.uploadedAt = new Date(dto.iso_date).toISOString();
      }

      return result;
    };
    const check = (reference: { sourceId: string }) => {
      if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
    };

    return {
      upstreamIdentity: mangaFlixIdentity(SITE),
      async getPopularManga(page, options) {
        positivePage(page);
        const result = await json<{ data: Array<{ key: string; items?: MangaDto[] }> }>('/browse', options);

        return {
          items: (result.data.find((section) => section.key === 'most-read')?.items ?? []).map(manga),
          page,
          hasNextPage: false,
        };
      },
      getLatestUpdates: latest,
      async getSearchManga(input, options) {
        const page = positivePage(input.page);

        if (input.query) {
          const result = await json<{ data: { works: MangaDto[] } }>(
            `/search/mangas?${new URLSearchParams({ query: input.query, selected_language: 'pt-br' })}`,
            options,
          );

          if (result.data.works.some((work) => work.genres?.some((genre) => typeof genre === 'string'))) {
            try {
              await loadGenres(options);
            } catch (error) {
              if (options?.signal?.aborted) throw error;
            }
          }

          return { items: result.data.works.map(manga), page, hasNextPage: false };
        }

        const genre = input.filters?.genre;

        if (typeof genre !== 'string' || !genre) return latest(page, options);
        const offset = (page - 1) * 20;
        const result = await json<{ data: MangaDto[]; metadata?: { total?: number } }>(
          `/genres/${encodeURIComponent(genre)}/mangas/?offset=${offset}&limit=20&include_adult=true`,
          options,
        );

        return {
          items: result.data.map(manga),
          page,
          hasNextPage: offset + result.data.length < (result.metadata?.total ?? 0),
          metadata: { genre },
        };
      },
      async getFilters(options): Promise<FilterDefinition[]> {
        return [
          {
            id: 'genre',
            label: 'Gêneros',
            type: 'select',
            dynamic: true,
            defaultValue: '',
            choices: [
              { value: '', label: 'Todos' },
              ...(await loadGenres(options)).map((genre) => ({
                value: genre._id,
                label: genre.name,
              })),
            ],
          },
        ];
      },
      async getMangaUpdate(input, options) {
        check(input.manga);

        if (!input.fetchDetails && !input.fetchChapters) {
          return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
        }

        const { data } = await json<{ data: MangaDto }>(`/mangas/${encodeURIComponent(input.manga.id)}`, options);
        const updated = input.fetchDetails
          ? {
              ...manga(data),
              status: 'unknown' as const,
              ...(data.chapters?.[0]?.owners?.[0]?.name ? { authors: [data.chapters[0].owners[0].name] } : {}),
            }
          : input.manga;

        return {
          manga: updated,
          ...(input.fetchChapters ? { chapters: (data.chapters ?? []).map((value) => chapter(value, input.manga)) } : {}),
        };
      },
      async getPageList(reference, options): Promise<Page[]> {
        check(reference);
        const { data } = await json<{ data: { images: Array<{ default_url: string }> } }>(
          `/chapters/${encodeURIComponent(reference.id)}?selected_language=pt-br`,
          options,
        );

        if (!data.images?.length) throw new SourceError('INVALID_RESPONSE', 'MangaFlix returned no chapter images');

        return data.images.map((image, index) => ({
          sourceId: manifest.id,
          id: `${reference.id}:${index}`,
          chapterId: reference.id,
          index,
          url: reference.url,
          imageUrl: sourceIdText(image.default_url, 'image URL'),
          metadata: {},
        }));
      },
      async getImageUrl(page) {
        check(page);

        return sourceIdText(page.imageUrl, 'image URL');
      },
      async getImage(page, options) {
        check(page);

        return fetchImage(context, page, options, async (reference) => ({
          url: sourceIdText(reference.imageUrl, 'image URL'),
          headers: { Referer: `${SITE}/`, Accept: 'image/*' },
        }));
      },
    };
  })(context);
};
