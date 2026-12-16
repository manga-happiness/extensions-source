// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/madara (Madara.kt and MadaraBase.kt),
// f8f1cfa97451f0920ede37d9c9e092fc859abe65; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript factory on the public SDK with the overridable members as options; textual slug identities
// instead of post IDs and memos; typed errors, cancellation, SDK rate limits and image validation; no view counter;
// the login notice of a chapter is UNSUPPORTED_CAPABILITY (no account sessions).
import {
  createDefaultContext,
  defineSource,
  htmlAttribute,
  htmlText,
  inspectChallenge,
  parseHtml,
  positivePage,
  readImageResponse,
  sourceIdText,
  SourceError,
} from '@manga-happiness/extractor-sdk';
import type {
  Chapter,
  FilterDefinition,
  HtmlElement,
  HtmlNode,
  HttpRequest,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  SourceContext,
  SourceFactory,
  SourceManifest,
} from '@manga-happiness/extractor-sdk';
import { chapterDateParser, monthDayDateParser, placeDatesInYears } from './dates.js';
import type { MadaraDateLocale } from './dates.js';
import { appendFilters, browseSort, genreFilters, searchFilters, staticFilters } from './filters.js';
import type { MadaraGenre, MadaraLanguage } from './filters.js';
import { madaraIdentity } from './identity.js';
import { withImageSignatureType } from './image-type.js';
import { decryptProtectedImages, protectorScript } from './protector.js';
import { absoluteUrl, ownText, query, queryFirst, rawText } from './selectors.js';
import { mangaStatus } from './status.js';

/** Upstream `ChapterMode`: where the chapter list of a work comes from. */
export type MadaraChapterMode =
  'manga-page' | 'admin-ajax' | 'admin-ajax-get-chapters' | 'manga-ajax' | 'manga-ajax-paginated' | 'manga-ajax-query';

/** Upstream `open` selectors; Jsoup extensions (`:contains`, `:has`, `+`) are supported. */
export interface MadaraSelectors {
  archive: string;
  archiveUrl: string;
  archiveTitle?: string;
  detailsTitle: string;
  detailsAuthor: string;
  detailsArtist: string;
  detailsStatus: string;
  detailsDescription: string;
  detailsThumbnail: string;
  detailsGenre: string;
  detailsTag: string;
  seriesType: string;
  altName: string;
  chapterList: string;
  chapterName?: string;
  chapterUrl: string;
  chapterDate: string;
  pageList: string;
  filterGenres: string;
}

export const defaultSelectors: MadaraSelectors = {
  archive: 'div.page-item-detail, .manga__item, .c-tabs-item__content',
  archiveUrl: '.post-title a',
  detailsTitle: 'div.post-title h3, div.post-title h1, #manga-title > h1',
  detailsAuthor: 'div.author-content > a, div.manga-authors > a',
  detailsArtist: 'div.artist-content > a',
  detailsStatus: 'div.summary-content, div.summary-heading:contains(Status) + div',
  detailsDescription:
    'div.description-summary div.summary__content, div.summary_content div.post-content_item > h5 + div, div.summary_content div.manga-excerpt',
  detailsThumbnail: 'div.summary_image img',
  detailsGenre: 'div.genres-content a',
  detailsTag: 'div.tags-content a',
  seriesType: '.post-content_item:contains(Type) .summary-content',
  altName: '.post-content_item:contains(Alt) .summary-content',
  chapterList: 'li.wp-manga-chapter',
  chapterUrl: 'a',
  chapterDate: 'span.chapter-release-date',
  pageList: 'div.page-break, li.blocks-gallery-item, .reading-content .text-left:not(:has(.blocks-gallery-item))',
  filterGenres: 'div.genres',
};

/** What a source's own chapter loader receives (upstream `fetchChapters` override). */
export interface MadaraChapterRequest {
  manga: Manga;
  /** Site path of the work, `/<sub>/<slug>/`. */
  mangaPath: string;
  /** WordPress post ID of the work, when known. */
  postId: string | undefined;
  /** The work page, when the loader declared `needsDocument`. */
  document: HtmlNode | undefined;
  options: OperationOptions;
  baseUrl: string;
  /** Text body of a site request with the platform's headers, challenge inspection and typed HTTP errors. */
  fetchText(request: HttpRequest, options?: OperationOptions): Promise<string>;
  /** XHR headers of the platform for a request issued from `referer` (a site path or URL). */
  xhrHeaders(referer: string): Record<string, string>;
  parseDate(value: string | undefined): string | undefined;
  /**
   * Chapter reference of a site URL or path whose last segment is the chapter slug, or undefined when it is not one.
   * The chapter URL is the work path followed by the slug (upstream `getChapterUrl`), or the given path itself with
   * `keepPath` (sources whose upstream reads chapters from their own path).
   */
  chapter(input: MadaraChapterInput): Chapter | undefined;
}

export interface MadaraChapterInput {
  url: string;
  name: string;
  /** Date text for the platform's date parser. */
  date?: string | undefined;
  keepPath?: boolean;
}

export interface MadaraChapterLoader {
  needsDocument: boolean;
  load(request: MadaraChapterRequest): Promise<Chapter[]>;
}

export interface MadaraOptions {
  baseUrl: string;
  /** Language of filter labels and default Accept-Language. */
  language: MadaraLanguage;
  mangaSubString?: string;
  genreDirectory?: string;
  chapterMode?: MadaraChapterMode;
  pageSize?: number;
  filterNonMangaItems?: boolean;
  ajaxTemplate?: string;
  /** Upstream `rateLimit`, in requests per second; omitted when the upstream configures none. */
  requestsPerSecond?: number;
  /** Upstream `chapterDateFormat` as a DateTimeFormatter pattern (`MMMM d, yyyy` by default). */
  chapterDateFormat?: string;
  chapterDateLocale?: MadaraDateLocale;
  selectors?: Partial<MadaraSelectors>;
  /** Replaces the chapter mode (upstream `fetchChapters` override). */
  chapterLoader?: MadaraChapterLoader;
  /** Chapter form exported to the upstream identity (see `madaraIdentity`). */
  upstreamChapterUrlForm?: 'slug' | 'path';
  /** Upstream `chapterAjaxPaginatedParam`: page parameter of `manga-ajax-paginated` (`t` by default). */
  chapterAjaxPaginatedParam?: string;
  /** Upstream `titleHasTypeSuffix`: details titles end in the series type (`Title >> MANHWA`), which is removed. */
  titleHasTypeSuffix?: boolean;
  /** Upstream `chapterDatesWithoutYear`: chapter dates are `MM/dd`, placed in years from the newest chapter down. */
  chapterDatesWithoutYear?: boolean;
  /** Upstream `processThumbnail`: rewrites cover URLs of archive cards (`fromSearch`) and details. */
  processThumbnail?: (url: string, fromSearch: boolean) => string | undefined;
}

const ACCEPT_LANGUAGE: Record<MadaraLanguage, string> = {
  en: 'en-US,en;q=0.9',
  'pt-BR': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
};
const SEGMENT = /^[^/?#\s]+$/;
const PAGINATED_CHAPTERS_LIMIT = 500;
const URL_CANDIDATE = /^https?:\/\/[^\s/$.?#].\S*$/;
const DESCRIPTOR = /^(\d+|\d+\.\d+)[wx]$/;
const UPDATING = /Updating|Atualizando/i;
const TYPE_SUFFIX = /\s*>>(?:\s*\S+)?$/;

/** Largest candidate of a `srcset`, as upstream `getSrcSetImage`. */
function srcSetImage(value: string): string | undefined {
  const images = value
    .split(',')
    .map((candidate) => candidate.trim().split(/\s+/, 2))
    .filter((candidate) => candidate[0] && URL_CANDIDATE.test(candidate[0]));
  let best: [string, number] | undefined;

  for (const [url, descriptor] of images) {
    const size = descriptor ? Number(DESCRIPTOR.exec(descriptor)?.[1]) : NaN;

    if (Number.isFinite(size) && (!best || size > best[1])) best = [url!, size];
  }

  return (
    best?.[0] ??
    images
      .map((candidate) => candidate[0]!)
      .sort()
      .at(-1)
  );
}

const lastSegment = (url: URL) => {
  const segment = url.pathname.replace(/\/+$/, '').split('/').pop() ?? '';

  try {
    const decoded = decodeURIComponent(segment);

    return SEGMENT.test(decoded) ? decoded : undefined;
  } catch {
    return undefined;
  }
};

/** Builds a source on the madara platform; `options` mirror the upstream `open` members a subclass overrides. */
export function createMadaraSource(manifest: SourceManifest, options: MadaraOptions): SourceFactory {
  const site = new URL(options.baseUrl);
  const base = site.origin;
  const hosts = new Set([site.hostname, site.hostname.startsWith('www.') ? site.hostname.slice(4) : `www.${site.hostname}`]);
  const sub = options.mangaSubString ?? 'manga';
  const genreDirectory = options.genreDirectory ?? 'manga-genre';
  const mode = options.chapterMode ?? 'manga-page';
  const paginatedParam = options.chapterAjaxPaginatedParam ?? 't';
  const pageSize = options.pageSize ?? 25;
  const filterNonMangaItems = options.filterNonMangaItems ?? true;
  const ajaxTemplate = options.ajaxTemplate ?? 'madara-core/content/content-archive';
  const selectors: MadaraSelectors = { ...defaultSelectors, ...options.selectors };
  const language = options.language;
  const mangaPath = (slug: string) => `/${encodeURIComponent(sub)}/${encodeURIComponent(slug)}/`;
  const onSite = (url: URL | undefined) => (url && hosts.has(url.hostname) ? url : undefined);

  return (provided = createDefaultContext()) => {
    provided = createDefaultContext(provided);
    const context: SourceContext =
      options.requestsPerSecond === undefined
        ? provided
        : {
            ...provided,
            http: provided.httpPolicies!.limit(provided.http, provided.clock, { requestsPerSecond: options.requestsPerSecond }),
          };

    return defineSource(manifest, (context) => {
      const now = () => context.clock.now();
      const absoluteDate = chapterDateParser(
        options.chapterDateFormat ?? 'MMMM d, yyyy',
        options.chapterDateLocale ?? (language === 'en' ? 'en' : 'pt'),
        now,
      );
      const monthDayDate = monthDayDateParser(now);
      const parseDate = options.chapterDatesWithoutYear
        ? (value: string | undefined) => monthDayDate(value) ?? absoluteDate(value)
        : absoluteDate;
      const thumbnail = (url: string | undefined, fromSearch: boolean) =>
        url && options.processThumbnail ? options.processThumbnail(url, fromSearch) : url;
      const fetchResponse = async (request: HttpRequest, operation: OperationOptions = {}) => {
        const response = await inspectChallenge(
          await context.http.request({
            ...request,
            headers: {
              Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
              'Accept-Language': ACCEPT_LANGUAGE[language],
              Referer: `${base}/`,
              ...request.headers,
            },
            ...(operation.signal ? { signal: operation.signal } : {}),
          }),
          request.url,
        );

        return response;
      };
      const fetchText = async (request: HttpRequest, operation: OperationOptions = {}): Promise<string> => {
        const response = await fetchResponse(request, operation);

        if (!response.ok) {
          await response.body?.cancel();

          throw new SourceError('HTTP_ERROR', `${manifest.name} request failed`, { url: request.url, status: response.status });
        }

        return response.text();
      };
      const xhrHeaders = (referer: string): Record<string, string> => ({
        Accept: '*/*',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: base,
        Referer: new URL(referer, `${base}/`).href,
      });
      /** WP admin-ajax answers `0` or `-1` for an unknown or refused action instead of an error status. */
      const ajax = async (url: string, body: URLSearchParams, referer: string, operation?: OperationOptions) => {
        const text = await fetchText({ url, method: 'POST', headers: xhrHeaders(referer), body: body.toString() }, operation);

        if (/^\s*-?[01]\s*$/.test(text)) throw new SourceError('INVALID_RESPONSE', `${manifest.name} refused the AJAX request`, { url });

        return parseHtml(text);
      };
      const check = (reference: { sourceId: string }) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };
      const imageFromElement = (element: HtmlElement, location: string): string | undefined => {
        for (const name of ['data-src', 'data-lazy-src', 'data-lzl-src', 'data-cfsrc', 'data-manga-src']) {
          const value = htmlAttribute(element, name);

          if (value !== undefined) return absoluteUrl(value, location)?.href;
        }

        const srcset = htmlAttribute(element, 'srcset');

        if (srcset !== undefined) {
          const absolute = srcset
            .split(',')
            .map((candidate) => {
              const [url, ...rest] = candidate.trim().split(/\s+/);

              return [absoluteUrl(url, location)?.href ?? '', ...rest].join(' ');
            })
            .join(',');

          return srcSetImage(absolute);
        }

        return absoluteUrl(htmlAttribute(element, 'src'), location)?.href;
      };
      /** Work slug of a site URL `/<sub>/<slug>/`, or undefined. */
      const workSlug = (url: URL | undefined) => {
        const segments = url?.pathname.split('/').filter(Boolean) ?? [];

        if (segments.length !== 2 || decodeURIComponent(segments[0]!) !== sub) return undefined;

        return lastSegment(url!);
      };
      const reference = (slug: string, title: string, extra: Partial<Manga> & { postId?: string | undefined } = {}): Manga => {
        const { postId, ...rest } = extra;

        return {
          sourceId: manifest.id,
          id: slug,
          title,
          url: `${base}${mangaPath(slug)}`,
          metadata: { slug, ...(postId ? { postId } : {}) },
          ...rest,
        };
      };
      const mangaSlug = (manga: Manga) => {
        const slug = sourceIdText(manga.id, 'work slug');

        if (!SEGMENT.test(slug)) throw new SourceError('INVALID_ARGUMENT', `${manifest.name} work identity is not a slug`);

        return slug;
      };
      const parseArchive = (document: HtmlNode, location: string): Manga[] => {
        const seen = new Set<string>();

        return query(document, selectors.archive).flatMap((element) => {
          const postId =
            htmlAttribute(element, 'data-post-id')?.trim() || htmlAttribute(queryFirst(element, '[data-post-id]'), 'data-post-id')?.trim();
          const link = queryFirst(element, selectors.archiveUrl);
          const slug = workSlug(onSite(absoluteUrl(htmlAttribute(link, 'href'), location)));

          // Upstream skips cards without a post ID (non-work items) or a link.
          if (!postId || !slug || seen.has(slug)) return [];
          seen.add(slug);
          const title = (selectors.archiveTitle ? htmlText(queryFirst(element, selectors.archiveTitle)) : '') || htmlText(link);
          const image = queryFirst(element, 'img');
          const cover = thumbnail(image ? imageFromElement(image, location) : undefined, true);

          return [reference(slug, title || slug, { postId, ...(cover ? { coverUrl: cover } : {}) })];
        });
      };
      const ajaxList = async (
        page: number,
        kind: 'popular' | 'latest' | 'search',
        operation: OperationOptions | undefined,
        search: { query?: string; byAltName?: boolean; filters?: ReturnType<typeof searchFilters> } = {},
      ): Promise<MangasPage> => {
        const body = new URLSearchParams({
          action: 'madara_load_more',
          page: String(page - 1),
          template: ajaxTemplate,
          'vars[paged]': '1',
          'vars[template]': 'archive',
          'vars[posts_per_page]': String(pageSize),
          'vars[post_type]': 'wp-manga',
          'vars[post_status]': 'publish',
          'vars[manga_archives_item_layout]': 'big_thumbnail',
        });

        if (filterNonMangaItems) {
          body.append('vars[meta_query][0][key]', '_wp_manga_chapter_type');
          body.append('vars[meta_query][0][value]', 'manga');
        }

        if (kind === 'popular') browseSort(body, '_wp_manga_views');
        else if (kind === 'latest') browseSort(body, '_latest_update');
        else if (search.filters) appendFilters(body, search.filters, filterNonMangaItems ? 1 : 0);

        if (search.byAltName) {
          body.append('vars[meta_query][alternative][key]', '_wp_manga_alternative');
          body.append('vars[meta_query][alternative][value]', search.query ?? '');
          body.append('vars[meta_query][alternative][compare]', 'LIKE');
        } else if (search.query?.trim()) {
          body.append('vars[s]', search.query);
        }

        const url = `${base}/wp-admin/admin-ajax.php`;
        const items = parseArchive(await ajax(url, body, `${base}/`, operation), `${base}/`);

        return { items, page, hasNextPage: items.length === pageSize };
      };
      const documentPostId = (document: HtmlNode, location: string): string | undefined =>
        htmlAttribute(queryFirst(document, '[id^=manga-chapters-holder]'), 'data-id')?.trim() ||
        htmlAttribute(queryFirst(document, 'input.rating-post-id'), 'value')?.trim() ||
        htmlAttribute(queryFirst(document, 'a[data-post]'), 'data-post')?.trim() ||
        // The `p` query parameter of the shortlink (`/?p=<id>` or `/?post_type=wp-manga&p=<id>`).
        absoluteUrl(htmlAttribute(queryFirst(document, 'link[rel=shortlink]'), 'href'), location)
          ?.searchParams.get('p')
          ?.trim() ||
        htmlAttribute(queryFirst(document, '#manga-reading-nav-head[data-id]'), 'data-id')?.trim() ||
        undefined;
      const texts = (document: HtmlNode, selector: string) => query(document, selector).map(htmlText).filter(Boolean);
      const parseDetails = (document: HtmlNode, location: string, slug: string, postId: string | undefined): Manga => {
        const own = ownText(queryFirst(document, selectors.detailsTitle));
        const title = options.titleHasTypeSuffix ? own.replace(TYPE_SUFFIX, '') : own;

        if (!title) throw new SourceError('INVALID_RESPONSE', `${manifest.name} work page has no title`, { url: location });
        const people = (selector: string) => texts(document, selector).filter((name) => !UPDATING.test(name));
        const alternative = ownText(queryFirst(document, selectors.altName));
        const descriptionElement = queryFirst(document, selectors.detailsDescription);
        const paragraphs = descriptionElement ? query(descriptionElement, 'p') : [];
        const description = (paragraphs.length ? paragraphs : descriptionElement ? [descriptionElement] : [])
          .map(htmlText)
          .filter(Boolean)
          .join('\n\n');
        const thumbnailElement = queryFirst(document, selectors.detailsThumbnail);
        const cover = thumbnail(thumbnailElement ? imageFromElement(thumbnailElement, location) : undefined, false);
        const status = query(document, selectors.detailsStatus).at(-1);
        const genreNames = query(document, selectors.detailsGenre)
          .filter((element) => {
            const href = absoluteUrl(htmlAttribute(element, 'href'), location);

            return href && lastSegment(href);
          })
          .map(htmlText);
        const seriesType = htmlText(queryFirst(document, selectors.seriesType));
        const genres = [...genreNames, ...texts(document, selectors.detailsTag), ...(seriesType ? [seriesType] : [])].filter(
          (name, index, all) => name && all.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === index,
        );

        return reference(slug, title, {
          postId,
          authors: people(selectors.detailsAuthor),
          artists: people(selectors.detailsArtist),
          status: status ? mangaStatus(htmlText(status)) : 'unknown',
          genres,
          ...(alternative && alternative !== title && !UPDATING.test(alternative) ? { alternateTitles: [alternative] } : {}),
          ...(description ? { description } : {}),
          ...(cover ? { coverUrl: cover } : {}),
        });
      };
      const chapterReference = (manga: Manga, path: string, input: MadaraChapterInput) => {
        const url = onSite(absoluteUrl(input.url, `${base}${path}`));
        const id = url ? lastSegment(url) : undefined;

        if (!url || !id) return undefined;
        const uploadedAt = parseDate(input.date);

        return {
          sourceId: manifest.id,
          id,
          mangaId: manga.id,
          name: input.name || id,
          // Upstream `getChapterUrl`: the work path followed by the chapter slug, or the chapter's own path.
          url: input.keepPath ? `${base}${url.pathname.replace(/\/*$/, '/')}` : `${base}${path}${encodeURIComponent(id)}/`,
          metadata: { mangaPath: path },
          ...(uploadedAt ? { uploadedAt } : {}),
        } satisfies Chapter;
      };
      const parseChapterList = (document: HtmlNode, manga: Manga, path: string): Chapter[] => {
        const seen = new Set<string>();
        const list = query(document, selectors.chapterList).flatMap((element) => {
          const link = queryFirst(element, selectors.chapterUrl);
          const href = htmlAttribute(link, 'href')?.trim() ?? '';

          // Locked premium chapters link to "#" until bought, which would resolve to the work page.
          if (href.startsWith('#') || href.startsWith('javascript:')) return [];
          const chapter = chapterReference(manga, path, {
            url: href,
            name: (selectors.chapterName ? htmlText(queryFirst(element, selectors.chapterName)) : '') || htmlText(link),
            date:
              htmlAttribute(queryFirst(element, 'img:not(.thumb)'), 'alt')?.trim() ||
              htmlAttribute(queryFirst(element, 'span a'), 'title')?.trim() ||
              htmlText(queryFirst(element, selectors.chapterDate)) ||
              undefined,
          });

          if (!chapter || seen.has(chapter.id)) return [];
          seen.add(chapter.id);

          return [chapter];
        });

        return options.chapterDatesWithoutYear ? placeDatesInYears(list) : list;
      };
      const chapterAjaxUrl = (path: string) => `${base}${path.replace(/\/+$/, '')}/ajax/chapters/`;
      const fetchChapters = async (
        manga: Manga,
        path: string,
        postId: string | undefined,
        document: HtmlNode | undefined,
        operation: OperationOptions,
      ): Promise<Chapter[]> => {
        if (options.chapterLoader) {
          return options.chapterLoader.load({
            manga,
            mangaPath: path,
            postId,
            document,
            options: operation,
            baseUrl: base,
            fetchText,
            xhrHeaders,
            parseDate,
            chapter: (input) => chapterReference(manga, path, input),
          });
        }

        switch (mode) {
          case 'manga-page':
            return parseChapterList(document!, manga, path);
          case 'admin-ajax': {
            if (!postId) throw new SourceError('INVALID_RESPONSE', `${manifest.name} work page has no post ID`);
            const body = new URLSearchParams({ action: 'manga_get_chapters', manga: postId });

            return parseChapterList(await ajax(`${base}/wp-admin/admin-ajax.php`, body, path, operation), manga, path);
          }
          case 'admin-ajax-get-chapters': {
            if (!postId) throw new SourceError('INVALID_RESPONSE', `${manifest.name} work page has no post ID`);
            const url = `${base}/wp-admin/admin-ajax.php`;
            const body = new URLSearchParams({ action: 'wp-manga-get-chapters', manga_id: postId, offset: '0' });
            const text = await fetchText({ url, method: 'POST', headers: xhrHeaders(path), body: body.toString() }, operation);
            let data: unknown;

            try {
              data = (JSON.parse(text) as { data?: unknown } | null)?.data;
            } catch {
              throw new SourceError('INVALID_RESPONSE', `${manifest.name} chapter list is not JSON`, { url });
            }

            const html = (data as { html?: unknown } | null | undefined)?.html;

            // Upstream fails with the site's `message` when `html` is missing; site prose stays out of the error.
            if (typeof html !== 'string') throw new SourceError('INVALID_RESPONSE', `${manifest.name} refused the chapter list`, { url });

            return parseChapterList(parseHtml(html), manga, path);
          }
          case 'manga-ajax':
            return parseChapterList(await ajax(chapterAjaxUrl(path), new URLSearchParams(), path, operation), manga, path);
          case 'manga-ajax-query': {
            const body = new URLSearchParams({
              'manga-core': path.replace(/\/+$/, '').split('/').pop()!,
              manga_ajax: '1',
              maction: 'get_chapters',
            });

            return parseChapterList(await ajax(`${base}/index.php`, body, path, operation), manga, path);
          }
          case 'manga-ajax-paginated': {
            const result: Chapter[] = [];
            let lastId: string | undefined;

            for (let page = 1; page <= PAGINATED_CHAPTERS_LIMIT; page++) {
              const url = `${chapterAjaxUrl(path)}?${encodeURIComponent(paginatedParam)}=${page}`;
              const response = await fetchResponse({ url, method: 'POST', headers: xhrHeaders(path), body: '' }, operation);

              if (response.status === 404) {
                await response.body?.cancel();

                return result;
              }

              if (!response.ok) {
                await response.body?.cancel();

                throw new SourceError('HTTP_ERROR', `${manifest.name} request failed`, { url, status: response.status });
              }

              const chapters = parseChapterList(parseHtml(await response.text()), manga, path);

              if (!chapters.length || chapters.at(-1)!.id === lastId) return result;
              result.push(...chapters.filter((chapter) => !result.some((known) => known.id === chapter.id)));
              lastId = chapters.at(-1)!.id;
            }

            throw new SourceError('INVALID_RESPONSE', `${manifest.name} chapter pages do not end`);
          }
        }
      };
      const workDocument = async (slug: string, operation: OperationOptions) => {
        const url = `${base}${mangaPath(slug)}`;

        return { url, document: parseHtml(await fetchText({ url }, operation)) };
      };
      /** Chapter page URL from the reference: a site URL whose last segment is the chapter ID. */
      const chapterUrl = (chapter: Chapter | Page): string => {
        const url = onSite(absoluteUrl(chapter.url, `${base}/`));
        const id = 'chapterId' in chapter ? chapter.chapterId : chapter.id;

        if (!url || lastSegment(url) !== id) {
          throw new SourceError('INVALID_ARGUMENT', `${manifest.name} chapter URL does not match the chapter identity`);
        }

        return `${url.origin}${url.pathname.replace(/\/*$/, '/')}`;
      };
      const pageImage = (page: Page) => {
        check(page);
        chapterUrl(page);
        const url = absoluteUrl(page.imageUrl, `${base}/`);

        if (!url) throw new SourceError('INVALID_ARGUMENT', `${manifest.name} image URL is invalid`);

        return url.href;
      };
      const loadGenres = async (operation: OperationOptions): Promise<MadaraGenre[]> => {
        const location = `${base}/${encodeURIComponent(sub)}/`;
        const document = parseHtml(await fetchText({ url: location }, operation));
        const genres = new Map<string, MadaraGenre>();

        for (const container of query(document, selectors.filterGenres)) {
          for (const link of query(container, `a[href*="/${genreDirectory}/"]`)) {
            const href = absoluteUrl(htmlAttribute(link, 'href'), location);
            const slug = href ? lastSegment(href) : undefined;
            const name = htmlText(link);

            if (slug && name && !genres.has(slug)) genres.set(slug, { name, slug });
          }
        }

        return [...genres.values()];
      };

      return {
        upstreamIdentity: madaraIdentity({ baseUrl: base, mangaSubString: sub, chapterUrlForm: options.upstreamChapterUrlForm ?? 'slug' }),
        async getPopularManga(page, operation) {
          return ajaxList(positivePage(page), 'popular', operation);
        },
        async getLatestUpdates(page, operation) {
          return ajaxList(positivePage(page), 'latest', operation);
        },
        async getSearchManga(input, operation) {
          const page = positivePage(input.page);
          const filters = searchFilters(language, input.filters);
          const text = input.query?.trim() ?? '';

          if (!text) return ajaxList(page, 'search', operation, { filters });
          // WordPress search skips alternative names, which WP Manga keeps in post meta.
          const pages = await Promise.all([
            ajaxList(page, 'search', operation, { filters, query: text }),
            ajaxList(page, 'search', operation, { filters, query: text, byAltName: true }),
          ]);
          const items = pages
            .flatMap((result) => result.items)
            .filter((item, index, all) => all.findIndex((other) => other.id === item.id) === index);

          return { items, page, hasNextPage: pages.some((result) => result.hasNextPage) };
        },
        async getFilters(operation): Promise<FilterDefinition[]> {
          return [...staticFilters(language), ...genreFilters(language, await loadGenres(operation ?? {}))];
        },
        async getMangaUpdate(input, operation = {}) {
          check(input.manga);

          if (!input.fetchDetails && !input.fetchChapters) {
            return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          }

          const slug = mangaSlug(input.manga);
          const path = mangaPath(slug);
          const known =
            typeof input.manga.metadata.postId === 'string' && input.manga.metadata.postId ? input.manga.metadata.postId : undefined;
          const chaptersNeedDocument = options.chapterLoader
            ? options.chapterLoader.needsDocument
            : mode === 'manga-page' || ((mode === 'admin-ajax' || mode === 'admin-ajax-get-chapters') && !known);

          // Chapter endpoints that need only the work path run alongside the details page, as upstream.
          if (input.fetchChapters && !chaptersNeedDocument) {
            const [page, chapters] = await Promise.all([
              input.fetchDetails ? workDocument(slug, operation) : undefined,
              fetchChapters(input.manga, path, known, undefined, operation),
            ]);

            return {
              manga: page ? parseDetails(page.document, page.url, slug, documentPostId(page.document, page.url) ?? known) : input.manga,
              chapters,
            };
          }

          const page = await workDocument(slug, operation);
          const postId = documentPostId(page.document, page.url) ?? known;
          const manga = input.fetchDetails ? parseDetails(page.document, page.url, slug, postId) : input.manga;

          if (!input.fetchChapters) return { manga };

          // A manga page without the work title is not a work page (moved, removed or an error page).
          if (!ownText(queryFirst(page.document, selectors.detailsTitle))) {
            throw new SourceError('INVALID_RESPONSE', `${manifest.name} work page has no title`, { url: page.url });
          }

          return { manga, chapters: await fetchChapters(manga, path, postId, page.document, operation) };
        },
        async getPageList(chapter, operation = {}): Promise<Page[]> {
          check(chapter);
          const url = chapterUrl(chapter);
          let location = url;
          let document = parseHtml(await fetchText({ url }, operation));

          if (queryFirst(document, '#single-pager')) {
            location = `${url}?style=list`;
            document = parseHtml(await fetchText({ url: location }, operation));
          }

          const protector = queryFirst(document, '#chapter-protector-data');
          const images = protector
            ? (await decryptProtectedImages(protectorScript(htmlAttribute(protector, 'src'), rawText(protector)))).map(
                (image) => absoluteUrl(image, location)?.href,
              )
            : query(document, selectors.pageList).flatMap((element) => {
                const image = queryFirst(element, 'img');

                return image ? [imageFromElement(image, location)] : [];
              });
          const valid = images.filter((image): image is string => Boolean(image));

          // The notice WP Manga shows guests on chapters set to need an account; the platform has no account sessions.
          if (!protector && !valid.length && queryFirst(document, '.content-blocked.login-required')) {
            throw new SourceError('UNSUPPORTED_CAPABILITY', `${manifest.name} chapter requires a site login`, {
              url: location,
              reason: 'login_required',
            });
          }

          if (!valid.length) throw new SourceError('INVALID_RESPONSE', `${manifest.name} returned no chapter images`, { url: location });

          return valid.map((imageUrl, index) => ({
            sourceId: manifest.id,
            id: `${chapter.id}:${index}`,
            chapterId: chapter.id,
            index,
            url: location,
            imageUrl,
            metadata: {},
          }));
        },
        async getImageUrl(page) {
          return pageImage(page);
        },
        async getImage(page, operation = {}) {
          const url = pageImage(page);

          operation.signal?.throwIfAborted();
          const response = await context.http.request({
            url,
            headers: { Referer: page.url, Accept: 'image/avif,image/webp,image/*,*/*;q=0.8', 'Accept-Language': ACCEPT_LANGUAGE[language] },
            ...(operation.signal ? { signal: operation.signal } : {}),
          });

          // Upstream decodes whatever bytes arrive; CDNs that label images `application/octet-stream` keep working.
          return readImageResponse(await withImageSignatureType(response), url);
        },
      };
    })(context);
  };
}
