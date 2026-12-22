// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/iken (Iken.kt), 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript factory on the public SDK with typed errors, cancellation, bounded in-memory caches, a
// per-update chapters-endpoint fallback instead of a persisted preference, chapter pages from the HTML through the
// SDK HTML helpers with an empty list as a failure, and no view analytics requests.
import {
  createDefaultContext,
  defineSource,
  fetchImage,
  htmlAttribute,
  inspectChallenge,
  parseHtml,
  positivePage,
  readSourceJson,
  resolvePreferences,
  selectAll,
  SourceError,
} from '@manga-happiness/extractor-sdk';
import type {
  Chapter,
  Choice,
  FilterDefinition,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  PreferenceDefinition,
  SourceFactory,
} from '@manga-happiness/extractor-sdk';
import {
  integerId,
  isLockedChapter,
  isNovel,
  toChapter,
  toManga,
  type ChaptersResponse,
  type ChapterDto,
  type DetailsResponse,
  type GenreDto,
  type PageResponse,
  type PostsResponse,
  type SearchResponse,
} from './dto.js';
import { genreFilter, searchParameters, staticFilters, type IkenFilterSettings } from './filters.js';
import { ikenIdentity } from './identity.js';
import { defaultSortOptions, defaultStatusOptions, defaultTypeOptions, type IkenOptions } from './options.js';

const HOUR = 3_600_000;
const SKIPPED_PAGES_LIMIT = 64;
const CHALLENGE = /cf-chl-|challenge-platform|just a moment|cloudflare/i;
const NUMBER = /\d+/;
const DIGITS = /^\d+$/;
const SEGMENT = /^[^\s/?#]+$/;
/** Upstream `chapterPagesFromHtml` selector of the reader images. */
const PAGE_IMAGES = 'img[data-reader-page-image], .comic-images-wrapper img';

export const SHOW_LOCKED_CHAPTERS = 'showLockedChapters';

const preferences: PreferenceDefinition[] = [
  { id: SHOW_LOCKED_CHAPTERS, label: 'Show inaccessible chapters', type: 'boolean', defaultValue: false },
];

/** Builds an Iken source factory; `options` mirror the upstream `open` members. */
export function createIkenSource(options: IkenOptions): SourceFactory {
  const { manifest, baseUrl } = options;
  const apiUrl = options.apiUrl ?? baseUrl.replace('https://', 'https://api.');
  const perPage = options.perPage ?? 18;
  const filterSettings: IkenFilterSettings = {
    statusFilterKey: options.statusFilterKey ?? 'seriesStatus',
    statusFilterOptions: options.statusFilterOptions ?? defaultStatusOptions,
    typeFilterKey: options.typeFilterKey ?? 'seriesType',
    typeFilterOptions: options.typeFilterOptions ?? defaultTypeOptions,
    sortOptions: options.sortOptions ?? defaultSortOptions,
    sortFilterKey: options.sortFilterKey ?? 'orderBy',
    sortDirectionFilterKey: options.sortDirectionFilterKey ?? 'orderDirection',
    genreFilterKey: options.genreFilterKey ?? 'genreIds',
  };

  return (provided = createDefaultContext()) =>
    defineSource(manifest, (context) => {
      const settings = resolvePreferences(preferences, context.preferences);
      const showLocked = settings[SHOW_LOCKED_CHAPTERS] === true;
      // Server pages skipped per query because they held only novels (upstream `skippedPages`).
      const skippedPages = new Map<string, number>();
      let novelIds: { ids: Set<string>; at: number } | undefined;
      let novelIdsLoading: Promise<Set<string>> | undefined;
      let genres: { choices: Choice[]; at: number } | undefined;

      const json = async <T>(path: string, parameters: Array<[string, string]>, operation: OperationOptions = {}): Promise<T> => {
        const url = `${apiUrl}${path}${parameters.length ? `?${new URLSearchParams(parameters)}` : ''}`;
        const response = await context.http.request({
          url,
          headers: { Accept: 'application/json, text/plain, */*', Referer: `${baseUrl}/`, Origin: baseUrl },
          ...(operation.signal ? { signal: operation.signal } : {}),
        });

        if (!response.ok) {
          const head = await response.text().then(
            (body) => body.slice(0, 8192),
            () => '',
          );

          throw new SourceError(CHALLENGE.test(head) ? 'CHALLENGE' : 'HTTP_ERROR', 'Iken API request failed', {
            url,
            status: response.status,
          });
        }

        const value = await readSourceJson<T>(response, url);

        if (typeof value !== 'object' || value === null) throw new SourceError('INVALID_RESPONSE', 'Iken API response changed', { url });

        return value;
      };
      const shape = (valid: boolean, what: string) => {
        if (!valid) throw new SourceError('INVALID_RESPONSE', `Iken ${what} response changed`);
      };
      const check = (reference: { sourceId: string }) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };

      const loadNovelIds = async (operation: OperationOptions): Promise<Set<string>> => {
        if (novelIds && context.clock.now() - novelIds.at < HOUR) return novelIds.ids;

        novelIdsLoading ??= (async () => {
          const ids = new Set<string>();
          let page = 1;
          let data: PostsResponse;

          do {
            data = await json<PostsResponse>(
              '/api/posts',
              [
                ['page', String(page++)],
                ['perPage', '100'],
              ],
              operation,
            );
            shape(Array.isArray(data.novelPosts) && typeof data.novelTotalCount === 'number', 'posts');

            for (const post of data.novelPosts) ids.add(integerId(post.id, 'novel id'));
          } while (data.novelPosts.length && ids.size < data.novelTotalCount);

          novelIds = { ids, at: context.clock.now() };

          return ids;
        })().finally(() => {
          novelIdsLoading = undefined;
        });

        return novelIdsLoading;
      };

      const search = async (
        page: number,
        query: string,
        parameters: Array<[string, string]>,
        operation: OperationOptions = {},
      ): Promise<MangasPage> => {
        positivePage(page);
        const base: Array<[string, string]> = [['perPage', String(perPage)], ['searchTerm', query.trim()], ...parameters];
        const key = JSON.stringify(base);
        let skipped = page === 1 ? 0 : (skippedPages.get(key) ?? 0);

        for (;;) {
          operation.signal?.throwIfAborted();
          const serverPage = page + skipped;
          const data = await json<SearchResponse>('/api/query', [...base, ['page', String(serverPage)]], operation);

          shape(Array.isArray(data.posts) && typeof data.totalCount === 'number', 'search');
          const hidden = options.hideNovelsListedAsComics ? await loadNovelIds(operation) : new Set<string>();
          const items = data.posts
            .filter((post) => !isNovel(post) && !hidden.has(String(post.id)))
            .map((post) => toManga(manifest.id, baseUrl, post));
          const hasNextPage = data.totalCount > serverPage * perPage;

          if (items.length || !hasNextPage) {
            skippedPages.delete(key);

            if (hasNextPage && skipped > 0) {
              if (skippedPages.size >= SKIPPED_PAGES_LIMIT) skippedPages.delete(skippedPages.keys().next().value!);
              skippedPages.set(key, skipped);
            }

            return { items, page, hasNextPage };
          }

          skipped++;
        }
      };

      const loadGenres = async (operation: OperationOptions): Promise<Choice[]> => {
        if (genres && context.clock.now() - genres.at < HOUR) return genres.choices;
        const data = await json<GenreDto[]>('/api/genres', [], operation);

        shape(Array.isArray(data), 'genres');
        const choices = data.map((genre) => {
          shape(typeof genre.name === 'string' && genre.name.length > 0, 'genres');

          return { value: integerId(genre.id, 'genre id'), label: genre.name };
        });

        genres = { choices, at: context.clock.now() };

        return choices;
      };

      const slugOf = (manga: Manga): string => {
        const fromMetadata = manga.metadata.slug;
        const fromUrl = manga.url.startsWith(`${baseUrl}/series/`) ? manga.url.slice(`${baseUrl}/series/`.length).split('/')[0] : undefined;
        const slug = typeof fromMetadata === 'string' ? fromMetadata : fromUrl;

        if (!slug || !SEGMENT.test(slug) || !DIGITS.test(manga.id)) {
          throw new SourceError('INVALID_ARGUMENT', 'Iken work reference lacks its slug or numeric ID');
        }

        return slug;
      };

      const visible = (chapters: ChapterDto[]) => chapters.filter((chapter) => showLocked || !isLockedChapter(chapter));

      const sortPages = (images: PageResponse['chapter']['images']) => {
        const indexed = images.map((image, position) => ({ image, position }));
        const order = (entry: (typeof indexed)[number]) => {
          if (options.sortPagesByFilename) {
            const found = NUMBER.exec(entry.image.url.slice(entry.image.url.lastIndexOf('/') + 1))?.[0];
            const value = found === undefined ? Number.NaN : Number.parseInt(found, 10);

            return Number.isSafeInteger(value) && value <= 2_147_483_647 ? value : Number.MAX_SAFE_INTEGER;
          }

          return typeof entry.image.order === 'number' ? entry.image.order : Number.MAX_SAFE_INTEGER;
        };

        return indexed.sort((a, b) => order(a) - order(b) || a.position - b.position).map((entry) => entry.image);
      };

      /** Upstream `getChapterUrl`: `<baseUrl>/series/<series slug>/<chapter slug>`, from metadata or the chapter URL. */
      const chapterUrl = (chapter: Chapter): string => {
        const path = chapter.url.startsWith(`${baseUrl}/series/`) ? chapter.url.slice(`${baseUrl}/series/`.length).split('/') : [];
        const seriesSlug = typeof chapter.metadata.seriesSlug === 'string' ? chapter.metadata.seriesSlug : path[0];
        const slug = typeof chapter.metadata.slug === 'string' ? chapter.metadata.slug : path[1];

        if (!seriesSlug || !slug || !SEGMENT.test(seriesSlug) || !SEGMENT.test(slug)) {
          throw new SourceError('INVALID_ARGUMENT', 'Iken chapter reference lacks its series and chapter slugs');
        }

        return `${baseUrl}/series/${seriesSlug}/${slug}`;
      };

      /** Upstream `chapterPagesFromHtml`: the reader images of the chapter page, in document order. */
      const htmlPages = async (chapter: Chapter, operation: OperationOptions): Promise<Page[]> => {
        const url = chapterUrl(chapter);
        const response = await inspectChallenge(
          await context.http.request({
            url,
            destination: 'document',
            headers: { Referer: `${baseUrl}/` },
            ...(operation.signal ? { signal: operation.signal } : {}),
          }),
          url,
        );
        const body = await response.text();

        if (!response.ok) throw new SourceError('HTTP_ERROR', 'Iken chapter page request failed', { url, status: response.status });

        const images = selectAll(parseHtml(body), PAGE_IMAGES).map((image) => {
          const source = htmlAttribute(image, 'src')?.trim();
          let resolved: URL | undefined;

          try {
            resolved = source ? new URL(source, url) : undefined;
          } catch {
            resolved = undefined;
          }

          if (!resolved || !['http:', 'https:'].includes(resolved.protocol)) {
            throw new SourceError('INVALID_RESPONSE', 'Iken chapter page image has no usable source', { url });
          }

          return resolved.href;
        });

        if (!images.length) throw new SourceError('INVALID_RESPONSE', 'Iken chapter page has no reader images', { url });

        return images.map((imageUrl, index) => ({
          sourceId: manifest.id,
          id: `${chapter.id}:${index}`,
          chapterId: chapter.id,
          index,
          url,
          imageUrl,
          metadata: {},
        }));
      };

      const sortKey = (index: number) => filterSettings.sortOptions[index]?.value ?? '';

      return {
        upstreamIdentity: ikenIdentity(baseUrl),
        // Popular and latest search with only the sort key, as upstream.
        getPopularManga: (page, operation) => search(page, '', [[filterSettings.sortFilterKey, sortKey(1)]], operation),
        getLatestUpdates: (page, operation) => search(page, '', [[filterSettings.sortFilterKey, sortKey(0)]], operation),
        getSearchManga: (input, operation) =>
          search(input.page, input.query ?? '', searchParameters(filterSettings, input.filters), operation),
        async getFilters(operation): Promise<FilterDefinition[]> {
          return [...staticFilters(filterSettings), ...genreFilter(await loadGenres(operation ?? {}))];
        },
        async getPreferences() {
          return structuredClone(preferences);
        },
        async getMangaUpdate(input, operation = {}) {
          check(input.manga);

          if (!input.fetchDetails && !input.fetchChapters) {
            return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          }

          const slug = slugOf(input.manga);
          const details = await json<DetailsResponse>('/api/post', [['postSlug', slug]], operation);

          shape(typeof details.post === 'object' && details.post !== null, 'details');

          if (isNovel(details.post)) throw new SourceError('UNSUPPORTED_CAPABILITY', 'Novels are unsupported');
          if (integerId(details.post.id, 'post id') !== input.manga.id) {
            throw new SourceError('IDENTITY_CONFLICT', 'The work slug now belongs to another post', { slug });
          }

          const manga = input.fetchDetails ? toManga(manifest.id, baseUrl, details.post) : input.manga;

          if (!input.fetchChapters) return { manga, ...(input.chapters ? { chapters: input.chapters } : {}) };

          let list = details.post.chapters ?? [];

          shape(Array.isArray(list), 'details');

          // Upstream switches to `api/chapters` when the post embeds fewer chapters than it counts.
          if (typeof details.totalChapterCount === 'number' && details.totalChapterCount > list.length) {
            const response = await json<ChaptersResponse>('/api/chapters', [['postId', input.manga.id]], operation);

            shape(Array.isArray(response.post?.chapters), 'chapters');

            if (response.post.chapters.length > list.length) list = response.post.chapters;
          }

          const seriesSlug = typeof details.post.slug === 'string' && details.post.slug ? details.post.slug : slug;
          const chapters: Chapter[] = visible(list).map((chapter) => toChapter(manifest.id, baseUrl, manga, seriesSlug, chapter));

          return { manga, chapters };
        },
        async getPageList(chapter, operation = {}): Promise<Page[]> {
          check(chapter);

          if (!DIGITS.test(chapter.id)) throw new SourceError('INVALID_ARGUMENT', 'Iken chapter reference lacks its numeric ID');

          if (options.chapterPagesFromHtml) return htmlPages(chapter, operation);

          const data = await json<PageResponse>('/api/chapter', [['chapterId', chapter.id]], operation);

          shape(typeof data.chapter === 'object' && data.chapter !== null && Array.isArray(data.chapter.images), 'chapter');

          if (data.chapter.isShortLinkLocked) {
            throw new SourceError('UNSUPPORTED_CAPABILITY', 'Chapter locked (short link)', { locked: 'short-link' });
          }

          if (data.chapter.isLockedByCoins) {
            throw new SourceError('UNSUPPORTED_CAPABILITY', 'Chapter locked (coins required)', { locked: 'coins' });
          }

          if (data.chapter.isPermanentlyLocked) {
            throw new SourceError('UNSUPPORTED_CAPABILITY', 'Chapter permanently locked', { locked: 'permanent' });
          }

          if (!data.chapter.images.length) throw new SourceError('INVALID_RESPONSE', 'Iken returned no chapter images');

          return sortPages(data.chapter.images).map((image, index) => {
            shape(typeof image.url === 'string' && image.url.length > 0, 'chapter');

            return {
              sourceId: manifest.id,
              id: `${chapter.id}:${index}`,
              chapterId: chapter.id,
              index,
              url: chapter.url,
              imageUrl: image.url.replaceAll(' ', '%20'),
              metadata: {},
            };
          });
        },
        async getImageUrl(page) {
          check(page);

          if (!page.imageUrl) throw new SourceError('INVALID_ARGUMENT', 'Page has no image URL');

          return page.imageUrl;
        },
        async getImage(page, operation) {
          check(page);

          return fetchImage(context, page, operation, async (reference) => {
            if (!reference.imageUrl) throw new SourceError('INVALID_ARGUMENT', 'Page has no image URL');

            return { url: reference.imageUrl, headers: { Referer: `${baseUrl}/`, Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' } };
          });
        },
      };
    })(provided);
}
