// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/montetai (MonteTai.kt, Filters.kt),
// 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: standalone TypeScript on the public SDK with its HTML helpers instead of the madara theme: slug IDs with the
// post ID in metadata, the upstream rate limit, dynamic select filters cached in memory, sequential chapter pages,
// the description as plain text, typed errors for missing selectors, an online upstream identity and cancellable SDK
// images.
import {
  createDefaultContext,
  defineSource,
  htmlAttribute,
  htmlText,
  inspectChallenge,
  parseHtml,
  positivePage,
  readImageResponse,
  resolveFilters,
  selectAll,
  selectFirst,
  SourceError,
} from '@manga-happiness/extractor-sdk';
import type {
  Chapter,
  FilterDefinition,
  HtmlElement,
  HtmlNode,
  JsonValue,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  SourceContext,
  SourceFactory,
  SourceManifest,
} from '@manga-happiness/extractor-sdk';
import { monteTaiIdentity } from './identity.js';
import { withImageSignatureType } from './image-type.js';
import { chapterUrl, httpUrl, postIdOf, segment, seriesPath, SITE, workUrl } from './site.js';

const HOUR = 3_600_000;
const ELEMENT_NODE = 1;
const TEXT_NODE = 2;
const LANGUAGE = 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7';
const CATALOG = `${SITE}/obras/`;
const PAGE_COUNT = /(\d+)\s*$/;
/** The catalog's own parameters, which a filter must not override. */
const RESERVED = new Set(['s', 'mt_page']);

/** Jsoup `ownText`: the element's own text nodes, without its children's text. */
function ownText(element: HtmlElement | undefined): string {
  return ((element?.children ?? []) as HtmlNode[])
    .filter((child) => child.type === TEXT_NODE)
    .map((child) => htmlText(child))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Upstream `toStatus`. */
function status(value: string | undefined): NonNullable<Manga['status']> {
  switch (value?.trim()) {
    case 'Em andamento':
      return 'ongoing';
    case 'Concluída':
      return 'completed';
    case 'Cancelada':
      return 'cancelled';
    case 'Em pausa':
    case 'Hiato':
      return 'hiatus';
    default:
      return 'unknown';
  }
}

/** Element children of `element`, in order. */
const elementChildren = (element: HtmlElement) =>
  ((element.children ?? []) as HtmlNode[]).filter((child) => child.type === ELEMENT_NODE) as HtmlElement[];

/** Upstream `.mtv-pagination span + a`: a pagination whose current-page label is followed by a "next" link. */
function hasNextPage(root: HtmlNode): boolean {
  return selectAll(root, '.mtv-pagination').some((navigation) => {
    const children = elementChildren(navigation);

    return children.some((child, index) => child.name === 'span' && children[index + 1]?.name === 'a');
  });
}

/** An ISO-8601 instant with an offset, as UTC, or undefined (upstream `Instant.tryParse`). */
function instant(value: string | undefined): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(value.trim())) return undefined;
  const time = Date.parse(value.trim());

  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

export const createMonteTaiSource =
  (manifest: SourceManifest): SourceFactory =>
  (provided = createDefaultContext()) => {
    provided = createDefaultContext(provided);
    // Upstream `rateLimit(3, 1.seconds)` covers every request of the client, images included.
    const context: SourceContext = {
      ...provided,
      http: provided.httpPolicies!.limit(provided.http, provided.clock, { requestsPerSecond: 3 }),
    };

    return defineSource(manifest, (context) => {
      let filters: { definitions: FilterDefinition[]; at: number } | undefined;

      const check = (reference: { sourceId: string }) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };

      const request = async (url: string, options: OperationOptions = {}, referer = `${SITE}/`) =>
        inspectChallenge(
          await context.http.request({
            url,
            destination: 'document',
            headers: { 'Accept-Language': LANGUAGE, Referer: referer },
            ...(options.signal ? { signal: options.signal } : {}),
          }),
          url,
        );

      /** The page at `url`, parsed, after checking that it holds `container`, with the address it was served from. */
      const load = async (url: string, container: string, options?: OperationOptions, referer?: string) => {
        const response = await request(url, options, referer);
        const body = await response.text();

        if (!response.ok) throw new SourceError('HTTP_ERROR', 'Monte Tai request failed', { url, status: response.status });
        const root = parseHtml(body);

        if (!selectFirst(root, container)) throw new SourceError('INVALID_RESPONSE', 'Monte Tai page layout changed', { url });

        return { root, servedFrom: response.url || url };
      };
      const document = async (url: string, container: string, options?: OperationOptions, referer?: string): Promise<HtmlNode> =>
        (await load(url, container, options, referer)).root;

      const changed = (what: string, url: string): never => {
        throw new SourceError('INVALID_RESPONSE', `Monte Tai ${what} changed`, { url });
      };

      /** Upstream `fetchFilterData`: one select filter per `select` of the catalog form. */
      const loadFilters = async (options: OperationOptions = {}): Promise<FilterDefinition[]> => {
        if (filters && context.clock.now() - filters.at < HOUR) return filters.definitions;
        const root = await document(CATALOG, 'form.mtv-filters', options);
        const definitions = selectAll(root, 'form.mtv-filters select').map((select): FilterDefinition => {
          const id = htmlAttribute(select, 'name')?.trim();
          const label = ownText(select.parent as HtmlElement | undefined);
          const choices = selectAll(select, 'option').map((option) => ({
            value: htmlAttribute(option, 'value') ?? '',
            label: htmlText(option),
          }));

          if (!id || RESERVED.has(id) || !label || !choices.length) changed('catalog filters', CATALOG);

          return { id: id!, label, type: 'select', dynamic: true, defaultValue: choices[0]!.value, choices };
        });

        if (!definitions.length) changed('catalog filters', CATALOG);
        filters = { definitions, at: context.clock.now() };

        return definitions;
      };

      /** Upstream `getCatalogue`: the cards of `/obras/` with `params`, then `mt_page`. */
      const catalog = async (page: number, params: Array<[string, string]>, options?: OperationOptions): Promise<MangasPage> => {
        positivePage(page);
        const url = `${CATALOG}?${new URLSearchParams([...params, ['mt_page', String(page)]])}`;
        const root = await document(url, 'form.mtv-filters', options);
        const items = selectAll(root, 'article.mtv-card').map((card): Manga => {
          const path = seriesPath(htmlAttribute(selectFirst(card, 'a[href]'), 'href'));
          const title = htmlText(selectFirst(card, 'h3'));
          const cover = httpUrl(htmlAttribute(selectFirst(card, 'img'), 'src'), url);
          const postId = postIdOf(cover);

          if (!path || path.chapter || !title) changed('catalog card', url);

          return {
            sourceId: manifest.id,
            id: path!.slug,
            title,
            url: workUrl(path!.slug),
            metadata: { slug: path!.slug, ...(postId ? { postId } : {}) },
            status: status(htmlText(selectFirst(card, 'p'))),
            ...(cover ? { coverUrl: cover } : {}),
          };
        });

        return { items, page, hasNextPage: hasNextPage(root) };
      };

      /** Slug of a work: its metadata, its `/obra/` or legacy `/manga/` address, or its ID. */
      const slugOf = (manga: Manga): string => {
        const slug =
          segment(typeof manga.metadata.slug === 'string' ? manga.metadata.slug : undefined) ??
          seriesPath(manga.url)?.slug ??
          segment(manga.id);

        if (!slug || slug !== manga.id) throw new SourceError('INVALID_ARGUMENT', 'Monte Tai work reference lacks its slug');

        return slug;
      };

      const parseDetails = (root: HtmlNode, manga: Manga, slug: string, url: string): Manga => {
        const title = htmlText(selectFirst(root, '#mtv-work-title'));

        if (!title) changed('work page', url);
        const cover = httpUrl(htmlAttribute(selectFirst(root, 'img.mtv-work-cover'), 'src'), url);
        const postId = postIdOf(cover) ?? (typeof manga.metadata.postId === 'string' ? manga.metadata.postId : undefined);
        const description = htmlText(selectFirst(root, '.mtv-work-synopsis-copy'));

        return {
          sourceId: manifest.id,
          id: slug,
          title,
          url: workUrl(slug),
          metadata: { slug, ...(postId ? { postId } : {}) },
          status: status(htmlText(selectFirst(root, '.mtv-work-copy .mtv-status'))),
          ...(description ? { description } : {}),
          ...(cover ? { coverUrl: cover } : {}),
        };
      };

      /** Upstream `chapterFromElement`; the chapter must belong to `slug`. */
      const parseChapters = (root: HtmlNode, slug: string, url: string): Chapter[] =>
        selectAll(root, 'a.mtv-chapter').map((link): Chapter => {
          const path = seriesPath(htmlAttribute(link, 'href'));
          const name = ownText(selectFirst(link, '.mtv-chapter-title'));

          if (!path?.chapter || path.slug !== slug || !name) changed('chapter list', url);
          const uploadedAt = instant(htmlAttribute(selectFirst(link, 'time'), 'datetime'));

          return {
            sourceId: manifest.id,
            id: path!.chapter!,
            mangaId: slug,
            name,
            url: chapterUrl(slug, path!.chapter!),
            metadata: { slug },
            ...(uploadedAt ? { uploadedAt } : {}),
          };
        });

      /** Upstream `getChapterList`: every page of `mt_chapter_page`, one after the other under the rate limit. */
      const chapterList = async (first: HtmlNode, slug: string, options: OperationOptions): Promise<Chapter[]> => {
        const url = workUrl(slug);
        const label = htmlText(selectFirst(first, '#mtv-chapters .mtv-pagination span'));
        const count = label ? Number.parseInt(PAGE_COUNT.exec(label)?.[1] ?? '', 10) : 1;

        if (!Number.isSafeInteger(count) || count < 1) changed('chapter pagination', url);
        const chapters = parseChapters(first, slug, url);

        for (let page = 2; page <= count; page++) {
          const pageUrl = `${url}?${new URLSearchParams({ mt_chapter_page: String(page) })}`;
          const listed = parseChapters(await document(pageUrl, '#mtv-chapters', options, url), slug, pageUrl);

          if (!listed.length) changed('chapter list', pageUrl);
          chapters.push(...listed);
        }

        if (!chapters.length) changed('chapter list', url);
        const seen = new Set<string>();

        // A chapter released while the pages are read shifts the others; keep the first copy of each.
        return chapters.filter((chapter) => !seen.has(chapter.id) && seen.add(chapter.id));
      };

      /** Address of a chapter: `/obra/<work>/<chapter>/` from its work and ID, whatever path it was stored with. */
      const readerUrl = (chapter: Chapter): string => {
        const slug = segment(typeof chapter.metadata.slug === 'string' ? chapter.metadata.slug : chapter.mangaId);
        const id = segment(chapter.id);

        if (!slug || !id || slug !== chapter.mangaId) {
          throw new SourceError('INVALID_ARGUMENT', 'Monte Tai chapter reference lacks its slugs');
        }

        return chapterUrl(slug, id);
      };

      const pageImage = (page: Page): string => {
        check(page);

        if (!page.imageUrl) throw new SourceError('INVALID_ARGUMENT', 'Page has no image URL');

        return page.imageUrl;
      };

      /** Slug behind a post ID: the site answers `?p=<id>` with a redirect to the work page. */
      const resolvePost = async (postId: string, options: OperationOptions = {}): Promise<string | undefined> => {
        const url = `${SITE}/?${new URLSearchParams({ p: postId })}`;
        const response = await request(url, options);

        await response.body?.cancel().catch(() => {});

        if (response.status === 404) return undefined;
        if (!response.ok) throw new SourceError('HTTP_ERROR', 'Monte Tai request failed', { url, status: response.status });
        const path = seriesPath(response.url);

        return path && !path.chapter ? path.slug : undefined;
      };

      const search = (page: number, query: string, values: Readonly<Record<string, JsonValue>>, options?: OperationOptions) => {
        const params: Array<[string, string]> = query.trim() ? [['s', query.trim()]] : [];

        if (!Object.keys(values).length) return catalog(page, params, options);

        return loadFilters(options).then((definitions) => {
          const resolved = resolveFilters(definitions, values);

          for (const definition of definitions) {
            const value = resolved[definition.id];

            if (typeof value === 'string' && value) params.push([definition.id, value]);
          }

          return catalog(page, params, options);
        });
      };

      return {
        upstreamIdentity: monteTaiIdentity(resolvePost),
        getPopularManga: (page, options) => catalog(page, [['mt_sort', 'views']], options),
        getLatestUpdates: (page, options) => catalog(page, [['mt_sort', 'latest']], options),
        getSearchManga: (input, options) => search(input.page, input.query ?? '', input.filters ?? {}, options),
        getFilters: (options) => loadFilters(options).then((definitions) => structuredClone(definitions)),
        async getMangaUpdate(input, options = {}) {
          check(input.manga);

          if (!input.fetchDetails && !input.fetchChapters) {
            return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          }

          const slug = slugOf(input.manga);
          const url = workUrl(slug);
          const { root, servedFrom } = await load(url, '#mtv-work-title', options);
          const moved = seriesPath(servedFrom);

          // The site redirects a renamed work to its new slug, which is another local ID.
          if (moved && moved.slug !== slug) {
            throw new SourceError('IDENTITY_CONFLICT', 'The work slug now redirects to another work', { slug, current: moved.slug });
          }

          const manga = input.fetchDetails ? parseDetails(root, input.manga, slug, url) : input.manga;

          if (!input.fetchChapters) return { manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          if (!selectFirst(root, '#mtv-chapters')) changed('work page', url);

          return { manga, chapters: await chapterList(root, slug, options) };
        },
        async getPageList(chapter, options = {}): Promise<Page[]> {
          check(chapter);
          const url = readerUrl(chapter);
          const root = await document(url, '.mtv-reader-pages', options, workUrl(chapter.mangaId));
          const images = selectAll(root, '.mtv-reader-pages img').map((image) => {
            const imageUrl = httpUrl(htmlAttribute(image, 'src'), url);

            if (!imageUrl) changed('reader image', url);

            return imageUrl!;
          });

          if (!images.length) changed('reader', url);

          return images.map((imageUrl, index) => ({
            sourceId: manifest.id,
            id: `${chapter.id}:${index}`,
            chapterId: chapter.id,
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

          options?.signal?.throwIfAborted();
          const response = await context.http.request({
            url,
            destination: 'image',
            initiator: page.url,
            headers: { Referer: `${SITE}/`, Accept: 'image/avif,image/webp,image/*,*/*;q=0.8', 'Accept-Language': LANGUAGE },
            ...(options?.signal ? { signal: options.signal } : {}),
          });

          return readImageResponse(await withImageSignatureType(response), url);
        },
      };
    })(context);
  };
