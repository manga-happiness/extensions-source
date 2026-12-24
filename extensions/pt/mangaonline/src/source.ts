// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/mangaonline (MangaOnline.kt),
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: standalone TypeScript on the public SDK with its HTML helpers: slug IDs, UTC ISO dates from an
// injected clock, the upstream rate limit outside `/wp-content/`, selective update flags, typed errors
// and cancellable SDK images, requested without a `Referer`.
import {
  createDefaultContext,
  defineSource,
  fetchImage,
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
  HtmlElement,
  HtmlNode,
  HttpTransport,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  SourceContext,
  SourceFactory,
  SourceManifest,
} from '@manga-happiness/extractor-sdk';
import { chapterDate } from './dates.js';
import { chapterSlug, chapterUrl, mangaOnlineIdentity, mangaUrl, SITE, workSlug } from './identity.js';

const LANGUAGE = 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7';
/** Lists show resized covers; the file without the size suffix is the original. */
const COVER_SIZE = /-\d+x\d+(?=\.\w+$)/;
const CHAPTER_NUMBER = /cap[ií]tulo\s*(\d+(?:[.,]\d+)?)/i;
/**
 * Images carry no `Referer`: the site refuses (403) one that is not its current domain, its own previous domain
 * included, and an address of a previous domain redirects with the `Referer` it was asked with.
 */
const IMAGE_HEADERS = { Accept: 'image/avif,image/webp,image/*', 'Accept-Language': LANGUAGE };
const SAFE = /^[^/?#\s]+$/;
const TEXT_NODE = 2;

/** Absolute http(s) URL without credentials, resolved against `base`, or undefined. */
function httpUrl(value: string | undefined, base: string): string | undefined {
  if (!value) return undefined;

  try {
    const url = new URL(value.trim(), base);

    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Jsoup `ownText`: the element's own text nodes, without its children's text. */
function ownText(element: HtmlElement | undefined): string {
  return (element?.children ?? [])
    .filter((child) => child.type === TEXT_NODE)
    .map((child) => htmlText(child))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Path of a site link, whatever its host, as upstream `setUrlWithoutDomain`: the site moves between domains and
 * redirects there, so its links carry the new host while the identities stay on the path.
 */
const sitePath = (url: string) => new URL(url).pathname;

const hasClass = (element: HtmlElement, name: string) => (htmlAttribute(element, 'class') ?? '').split(/\s+/).includes(name);

/** Paragraphs of the synopsis, blank-line separated, or its whole text. */
function synopsis(element: HtmlElement | undefined): string {
  if (!element) return '';
  const paragraphs = selectAll(element, 'p').map(htmlText).filter(Boolean);

  return paragraphs.length ? paragraphs.join('\n\n') : htmlText(element);
}

function status(value: string | undefined): NonNullable<Manga['status']> {
  switch (value?.toLowerCase()) {
    case 'em andamento':
      return 'ongoing';
    case 'completo':
      return 'completed';
    case 'hiato':
      return 'hiatus';
    case 'cancelado':
      return 'cancelled';
    default:
      return 'unknown';
  }
}

/** Lists are at /<segments>/, then /<segments>/page/<n>/. */
function listUrl(page: number, segments: string[], query: Record<string, string>): string {
  const path = [...segments, ...(page > 1 ? ['page', String(page)] : [])].map(encodeURIComponent).join('/');

  return `${SITE}/${path ? `${path}/` : ''}?${new URLSearchParams(query)}`;
}

export const createMangaOnlineSource =
  (manifest: SourceManifest): SourceFactory =>
  (provided = createDefaultContext()) => {
    provided = createDefaultContext(provided);
    // WordPress builds the pages on each request; the images under /wp-content/ are static files.
    const limited = provided.httpPolicies!.limit(provided.http, provided.clock, { requestsPerSecond: 3 });
    const http: HttpTransport = {
      request: (request) => (new URL(request.url).pathname.startsWith('/wp-content/') ? provided.http : limited).request(request),
    };
    const context: SourceContext = { ...provided, http };

    return defineSource(manifest, (context) => {
      const fetchHtml = async (url: string, options: OperationOptions = {}): Promise<HtmlNode> => {
        const response = await inspectChallenge(
          await context.http.request({
            url,
            headers: {
              Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
              'Accept-Language': LANGUAGE,
              Referer: `${SITE}/`,
            },
            ...(options.signal ? { signal: options.signal } : {}),
          }),
          url,
        );
        const body = await response.text();

        if (!response.ok) throw new SourceError('HTTP_ERROR', 'Manga Online request failed', { url, status: response.status });

        return parseHtml(body);
      };
      const check = (reference: { sourceId: string }) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };
      const reference = (slug: string, title: string, extra: Partial<Manga> = {}): Manga => ({
        sourceId: manifest.id,
        id: slug,
        title,
        url: mangaUrl(slug),
        metadata: { slug },
        ...extra,
      });
      const listing = async (url: string, options?: OperationOptions, page = 1): Promise<MangasPage> => {
        const root = await fetchHtml(url, options);
        const items = selectAll(root, 'article.home-manga-card, .manga-card').map((card) => {
          const href = selectAll(card, 'a')
            .map((link) => htmlAttribute(link, 'href'))
            .find((value) => value?.includes('/manga/'));
          const absolute = httpUrl(href, url);
          const slug = absolute ? workSlug(sitePath(absolute)) : undefined;
          const title = htmlText(selectFirst(card, 'h3'));

          if (!slug || !SAFE.test(slug) || !title) throw new SourceError('INVALID_RESPONSE', 'Manga Online list layout changed', { url });
          const cover = httpUrl(htmlAttribute(selectFirst(card, 'img'), 'src'), url)?.replace(COVER_SIZE, '');

          return reference(slug, title, cover ? { coverUrl: cover } : {});
        });
        const next = selectAll(root, 'a.page-numbers').some((link) => hasClass(link, 'next'));

        return { items, page, hasNextPage: next };
      };
      const catalog = (page: number, order: string, options?: OperationOptions) =>
        listing(listUrl(positivePage(page), ['manga'], { ordem: order }), options, page);
      const mangaSlug = (manga: Manga) => {
        if (!SAFE.test(manga.id) || (manga.metadata.slug !== undefined && manga.metadata.slug !== manga.id)) {
          throw new SourceError('INVALID_ARGUMENT', 'Manga Online work identity does not match its opaque reference');
        }

        return manga.id;
      };
      const chapterIdentity = (value: Chapter | Page) => {
        const id = 'chapterId' in value ? value.chapterId : value.id;

        if (!value.url.startsWith(`${SITE}/`) || chapterSlug(value.url) !== id) {
          throw new SourceError('INVALID_ARGUMENT', 'Manga Online chapter URL does not match the chapter identity');
        }

        return chapterUrl(id);
      };
      const pageImage = (page: Page) => {
        check(page);
        const base = chapterIdentity(page);
        const url = httpUrl(page.imageUrl, base);

        if (!url || url !== page.imageUrl) throw new SourceError('INVALID_ARGUMENT', 'Manga Online image URL is invalid');

        return url;
      };

      return {
        upstreamIdentity: mangaOnlineIdentity(),
        getPopularManga: (page, options) => catalog(page, 'popular', options),
        getLatestUpdates: (page, options) => catalog(page, 'recentes', options),
        async getSearchManga(input, options) {
          const page = positivePage(input.page);

          resolveFilters([], input.filters);

          return listing(listUrl(page, [], { s: input.query?.trim() ?? '' }), options, page);
        },
        async getMangaUpdate(input, options) {
          check(input.manga);

          if (!input.fetchDetails && !input.fetchChapters) {
            return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          }

          const slug = mangaSlug(input.manga);
          const url = mangaUrl(slug);
          // Details and chapters come from the same page.
          const root = await fetchHtml(url, options);
          const title = ownText(selectFirst(root, 'h1.manga-title'));

          if (!title) throw new SourceError('INVALID_RESPONSE', 'Manga Online work page layout changed', { url });
          let manga = input.manga;

          if (input.fetchDetails) {
            const cover = httpUrl(htmlAttribute(selectFirst(root, 'img.manga-cover-image'), 'src'), url);
            const description = synopsis(selectFirst(root, '.synopsis-content'));
            // The imported series also carry numeric terms among their genres.
            const genres = selectAll(root, '.manga-tag')
              .map(htmlText)
              .filter((genre) => genre && !/^\d+$/.test(genre));
            const meta = selectAll(root, '.manga-meta-item').find((item) =>
              htmlText(selectFirst(item, '.meta-label')).toLowerCase().includes('status'),
            );

            manga = reference(slug, title, {
              ...(cover ? { coverUrl: cover } : {}),
              ...(description ? { description } : {}),
              genres,
              status: status(meta ? htmlText(selectFirst(meta, '.meta-value')) : undefined),
            });
          }

          if (!input.fetchChapters) return { manga };
          const days = new Map<string, string>();

          for (const item of selectAll(root, 'article.chapter-grid-item')) {
            const href = httpUrl(htmlAttribute(selectFirst(item, 'a'), 'href'), url);

            if (href && !days.has(sitePath(href))) days.set(sitePath(href), htmlText(selectFirst(item, 'time.chapter-grid-date')));
          }

          const now = context.clock.now();
          const chapters = selectAll(root, '.chapters-list li.chapter-item').map((item): Chapter => {
            const link = selectFirst(item, 'a.chapter-link');
            const href = httpUrl(htmlAttribute(link, 'href'), url);
            const id = href ? chapterSlug(sitePath(href)) : undefined;

            if (!href || !id || !SAFE.test(id)) {
              throw new SourceError('INVALID_RESPONSE', 'Manga Online chapter link changed', { url });
            }

            const name = htmlText(link) || id;
            const number = CHAPTER_NUMBER.exec(name)?.[1]
              ?.replace(',', '.')
              .replace(/^0+(?=\d)/, '');
            const dateDay = selectFirst(item, '.chapter-date');
            const uploadedAt = chapterDate(dateDay ? htmlText(dateDay) : undefined, days.get(sitePath(href)), now);

            return {
              sourceId: manifest.id,
              id,
              mangaId: input.manga.id,
              name,
              url: chapterUrl(id),
              metadata: {},
              ...(number ? { number } : {}),
              ...(uploadedAt ? { uploadedAt } : {}),
            };
          });

          return { manga, chapters };
        },
        async getPageList(chapter, options): Promise<Page[]> {
          check(chapter);
          const url = chapterIdentity(chapter);
          const root = await fetchHtml(url, options);
          const images = selectAll(root, 'img.chapter-image').map((image) => httpUrl(htmlAttribute(image, 'src'), url));

          if (!images.length) throw new SourceError('INVALID_RESPONSE', 'Manga Online returned no chapter images', { url });
          if (images.some((image) => !image)) {
            throw new SourceError('INVALID_RESPONSE', 'Manga Online chapter image URL is invalid', { url });
          }

          return images.map((imageUrl, index) => ({
            sourceId: manifest.id,
            id: `${chapter.id}:${index}`,
            chapterId: chapter.id,
            index,
            url,
            imageUrl: imageUrl!,
            metadata: {},
          }));
        },
        async getImageUrl(page) {
          return pageImage(page);
        },
        async getImage(page, options) {
          const url = pageImage(page);

          return fetchImage(context, page, options, async () => ({ url, headers: IMAGE_HEADERS }));
        },
        async getCover(manga, options) {
          check(manga);

          if (!manga.coverUrl) throw new SourceError('COVER_NOT_FOUND', 'Manga has no cover');
          const url = httpUrl(manga.coverUrl, manga.url);

          if (!url) throw new SourceError('INVALID_ARGUMENT', 'Manga Online cover URL is invalid');

          const response = await context.http.request({
            url,
            headers: IMAGE_HEADERS,
            destination: 'image',
            initiator: manga.url,
            ...(options?.signal ? { signal: options.signal } : {}),
          });

          return readImageResponse(response, url);
        },
      };
    })(context);
  };
