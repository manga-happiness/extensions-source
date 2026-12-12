// SPDX-License-Identifier: MIT
// TaoSect source: discovery, details, chapters and pages of taosect.com through the SDK.
import {
  createDefaultContext,
  defineSource,
  fetchImage,
  htmlAttribute,
  htmlText,
  inspectChallenge,
  parseHtml,
  positivePage,
  resolveFilters,
  selectAll,
  selectFirst,
  sourceIdText,
  SourceError,
} from '@manga-happiness/extractor-sdk';
import type {
  Chapter,
  HtmlElement,
  HttpRequest,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  SourceContext,
  SourceFactory,
} from '@manga-happiness/extractor-sdk';
import { filters } from './filters.js';
import { taoSectIdentity } from './identity.js';
import { manifest } from './manifest.js';
import { PAGE_LIMIT, searchBody } from './search-query.js';

const SITE = 'https://taosect.com';
const READER = `${SITE}/leitor-online/`;
const API = `${SITE}/wp-admin/admin-ajax.php`;
const HOSTS = new Set(['taosect.com', 'www.taosect.com']);
const LANGUAGE = 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7';
const IMAGE_ON_STYLE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/;
const CHAPTER_NUMBER = /(\d+(?:[.,]\d+)?)/;

/** Absolute http(s) URL on the TaoSect origin, or undefined. */
function siteUrl(href: string | undefined): URL | undefined {
  if (!href) return undefined;

  try {
    const url = new URL(href, `${SITE}/`);

    return ['http:', 'https:'].includes(url.protocol) && HOSTS.has(url.hostname) && !url.username && !url.password ? url : undefined;
  } catch {
    return undefined;
  }
}

function projectSlug(href: string | undefined): string {
  const match = /^\/projeto\/([^/]+)\/?$/.exec(siteUrl(href)?.pathname ?? '');

  if (!match) throw new SourceError('INVALID_RESPONSE', 'TaoSect project link changed', { url: href ?? '' });

  return decodeURIComponent(match[1]!);
}

/** Reader path `/leitor-online/projeto/<project>/<chapter>/` split into its two slugs. */
function readerSlugs(href: string | undefined): { project: string; chapter: string } | undefined {
  const match = /^\/leitor-online\/projeto\/([^/]+)\/([^/]+)\/?$/.exec(siteUrl(href)?.pathname ?? '');

  return match ? { project: decodeURIComponent(match[1]!), chapter: decodeURIComponent(match[2]!) } : undefined;
}

const projectUrl = (slug: string) => `${SITE}/projeto/${encodeURIComponent(slug)}/`;
const readerUrl = (project: string, chapter: string) =>
  `${SITE}/leitor-online/projeto/${encodeURIComponent(project)}/${encodeURIComponent(chapter)}/`;

/** Upstream fallback title for listings that carry only the project link. */
const titleFromSlug = (slug: string) =>
  slug
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

function httpImage(value: string | undefined): string | undefined {
  if (!value) return undefined;

  try {
    const url = new URL(value, `${SITE}/`);

    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const styleImage = (element: HtmlElement | undefined) => httpImage(IMAGE_ON_STYLE.exec(htmlAttribute(element, 'style') ?? '')?.[2]?.trim());

/** `dd/MM/yyyy` as midnight in Brasília (UTC-03:00), the site's local calendar date. */
function chapterDate(value: string): string | undefined {
  const match = /^\(?\s*(\d{2})\/(\d{2})\/(\d{4})\s*\)?$/.exec(value.trim());

  if (!match) return undefined;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day, 3));

  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString() : undefined;
}

/** First number of the chapter title, preserving decimals as text and dropping integer padding. */
function chapterNumber(title: string): string | undefined {
  const raw = CHAPTER_NUMBER.exec(title)?.[1]?.replace(',', '.');

  return raw?.replace(/^0+(?=\d)/, '');
}

const splitPeople = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);

const genresOf = (scope: HtmlElement) => [...new Set(selectAll(scope, '.link_genero').map(htmlText).filter(Boolean))];

/** Text of an excerpt without the trailing links ("Ver Mais") that follow it. */
function excerpt(element: HtmlElement): string {
  let text = htmlText(element);

  for (const link of selectAll(element, 'a').reverse()) {
    const label = htmlText(link);

    if (label && text.endsWith(label)) text = text.slice(0, -label.length).trimEnd();
  }

  return text;
}

function tableValue(rows: HtmlElement[], label: string): string | undefined {
  const row = rows.find((tr) => htmlText(selectFirst(tr, 'td strong')) === label);
  const value = row ? htmlText(selectAll(row, 'td')[1]) : '';

  return value || undefined;
}

function status(value: string | undefined): NonNullable<Manga['status']> {
  const normalized = value?.trim().toLowerCase();

  if (normalized === 'ativos' || normalized === 'ativo') return 'ongoing';
  if (normalized === 'finalizados' || normalized === 'finalizado') return 'completed';

  return 'unknown';
}

export const createSource: SourceFactory = (provided = createDefaultContext()) => {
  provided = createDefaultContext(provided);
  const context: SourceContext = {
    ...provided,
    http: provided.httpPolicies!.limit(provided.http, provided.clock, { requestsPerSecond: 2 }),
  };

  return defineSource(manifest, (context) => {
    const fetchHtml = async (request: HttpRequest, options: OperationOptions = {}): Promise<string> => {
      // The SDK transports already inspect responses; repeating it covers caller-supplied transports.
      const response = await inspectChallenge(
        await context.http.request({
          ...request,
          headers: {
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
            'Accept-Language': LANGUAGE,
            Referer: `${SITE}/`,
            ...request.headers,
          },
          ...(options.signal ? { signal: options.signal } : {}),
        }),
        request.url,
      );
      const body = await response.text();

      if (!response.ok) {
        throw new SourceError('HTTP_ERROR', 'TaoSect request failed', { url: request.url, status: response.status });
      }

      return body;
    };
    const document = async (url: string, container: string, options?: OperationOptions) => {
      const root = parseHtml(await fetchHtml({ url }, options));

      if (!selectFirst(root, container)) {
        throw new SourceError('INVALID_RESPONSE', 'TaoSect page layout changed', { url });
      }

      return root;
    };
    const reference = (slug: string, title: string, extra: Partial<Manga> = {}): Manga => ({
      sourceId: manifest.id,
      id: slug,
      title,
      url: projectUrl(slug),
      metadata: { slug },
      ...extra,
    });
    const check = (value: { sourceId: string }) => {
      if (value.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
    };
    const mangaSlug = (manga: Manga) => {
      const slug = sourceIdText(manga.metadata.slug ?? manga.id, 'project slug');

      if (slug !== manga.id || /[/?#\\]/.test(slug)) {
        throw new SourceError('INVALID_ARGUMENT', 'TaoSect project identity does not match its opaque reference');
      }

      return slug;
    };
    // The chapter ID is the reader URL's chapter slug: unique within its work and safe in the
    // application's reader route, unlike an ID with `/`.
    const chapterIdentity = (reference: Chapter | Page) => {
      const slugs = readerSlugs(reference.url);
      const id = 'chapterId' in reference ? reference.chapterId : reference.id;

      if (!slugs || slugs.chapter !== id) {
        throw new SourceError('INVALID_ARGUMENT', 'TaoSect reader URL does not match the chapter identity');
      }

      return readerUrl(slugs.project, slugs.chapter);
    };
    const pageImage = (page: Page) => {
      check(page);
      chapterIdentity(page);
      const url = httpImage(page.imageUrl);

      if (!url) throw new SourceError('INVALID_ARGUMENT', 'TaoSect image URL is invalid');

      return url;
    };
    const search = async (page: number, query: string, categoryId: string | undefined, options?: OperationOptions): Promise<MangasPage> => {
      const body = await fetchHtml(
        {
          url: API,
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
            Origin: SITE,
            Referer: READER,
          },
          body: searchBody(page, query, categoryId),
        },
        options,
      );

      if (/<(?:!doctype|html|body)[\s>]/i.test(body.slice(0, 2048))) {
        throw new SourceError('INVALID_RESPONSE', 'TaoSect search returned a full page instead of results', { url: API });
      }

      const items = selectAll(parseHtml(body), '.manga_item').map((element) => {
        const link = selectFirst(element, '.titulo_manga_item a');
        const slug = projectSlug(htmlAttribute(link, 'href'));
        const cover = styleImage(selectFirst(element, '.container_imagem'));
        const details = selectFirst(element, '.conteudo_manga_item p.detalhes');
        // Listings carry an excerpt followed by a "Ver Mais" link.
        const description = details ? excerpt(details) : '';
        const genres = genresOf(element);

        return reference(slug, htmlText(link) || titleFromSlug(slug), {
          ...(cover ? { coverUrl: cover } : {}),
          ...(description ? { description } : {}),
          ...(genres.length ? { genres } : {}),
        });
      });

      return { items, page, hasNextPage: items.length === PAGE_LIMIT };
    };

    return {
      upstreamIdentity: taoSectIdentity(),
      async getPopularManga(page, options) {
        positivePage(page);

        // The reader page lists one fixed set of popular works.
        if (page > 1) return { items: [], page, hasNextPage: false };
        const root = await document(READER, '.container-obras-populares', options);
        const items = selectAll(root, '.container-obras-populares .manga_item').map((element) => {
          const image = selectFirst(element, '.container_imagem');
          const slug = projectSlug(image ? htmlAttribute(selectFirst(image, '.link-img'), 'href') : undefined);
          const cover = styleImage(image);

          return reference(slug, titleFromSlug(slug), cover ? { coverUrl: cover } : {});
        });

        return { items, page, hasNextPage: false };
      },
      async getSearchManga(input, options) {
        const page = positivePage(input.page);
        const category = String(resolveFilters(filters, input.filters).category ?? '');

        if (category && !/^\d+$/.test(category)) throw new SourceError('INVALID_FILTER', 'TaoSect category must be a term ID');

        return search(page, input.query?.trim() ?? '', category || undefined, options);
      },
      async getFilters() {
        return structuredClone(filters);
      },
      async getMangaUpdate(input, options) {
        check(input.manga);

        if (!input.fetchDetails && !input.fetchChapters) {
          return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
        }

        const slug = mangaSlug(input.manga);
        const root = await document(projectUrl(slug), '.cabelho-projeto', options);
        const project = selectFirst(root, '.cabelho-projeto')!;
        const rows = selectAll(project, '.detalhes-projeto .tabela-projeto tr');
        const original = htmlText(selectFirst(project, '.titulo-original'));
        const cover = httpImage(htmlAttribute(selectFirst(project, '.imagens-projeto img'), 'src'));
        const description = selectAll(project, '.tabela-projeto-conteudo p').map(htmlText).filter(Boolean).join('\n\n');
        const manga = input.fetchDetails
          ? reference(slug, htmlText(selectFirst(project, '.detalhes-projeto .titulo-projeto')) || input.manga.title, {
              ...(original ? { alternateTitles: [original] } : {}),
              ...(cover ? { coverUrl: cover } : {}),
              ...(description ? { description } : {}),
              authors: splitPeople(tableValue(rows, 'Roteiro')),
              artists: splitPeople(tableValue(rows, 'Arte')),
              genres: genresOf(project),
              status: status(tableValue(rows, 'Situação no País de Origem')),
            })
          : input.manga;

        if (!input.fetchChapters) return { manga };
        const seen = new Set<string>();
        const chapters: Chapter[] = [];

        for (const row of selectAll(root, '.tabela-volumes tr')) {
          const link = selectFirst(row, 'td[align=left] a');

          if (!link) continue;
          const href = htmlAttribute(link, 'href');
          const slugs = readerSlugs(href);

          if (!slugs) throw new SourceError('INVALID_RESPONSE', 'TaoSect chapter link changed', { url: href ?? '' });
          const id = slugs.chapter;

          if (seen.has(id)) continue;
          seen.add(id);
          const name = htmlText(link) || slugs.chapter;
          const number = chapterNumber(name);
          const uploadedAt = chapterDate(htmlText(selectFirst(row, 'td[align=right] i')));

          chapters.push({
            sourceId: manifest.id,
            id,
            mangaId: input.manga.id,
            name,
            url: readerUrl(slugs.project, slugs.chapter),
            metadata: { projectSlug: slugs.project, chapterSlug: slugs.chapter },
            ...(number ? { number } : {}),
            ...(uploadedAt ? { uploadedAt } : {}),
          });
        }

        // Upstream order: highest chapter number first, then the newest date.
        chapters.sort((a, b) => Number(b.number ?? 0) - Number(a.number ?? 0) || (b.uploadedAt ?? '').localeCompare(a.uploadedAt ?? ''));

        return { manga, chapters };
      },
      async getPageList(chapter, options): Promise<Page[]> {
        check(chapter);
        const url = chapterIdentity(chapter);
        const root = parseHtml(await fetchHtml({ url }, options));
        const images = selectAll(root, '#leitor_pagina_projeto option').map((option) => httpImage(htmlAttribute(option, 'value')?.trim()));

        if (!images.length) throw new SourceError('INVALID_RESPONSE', 'TaoSect returned no chapter images', { url });
        if (images.some((image) => !image)) throw new SourceError('INVALID_RESPONSE', 'TaoSect chapter image URL is invalid', { url });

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

        return fetchImage(context, page, options, async () => ({
          url,
          headers: { Referer: `${SITE}/`, Accept: 'image/avif,image/webp,image/*', 'Accept-Language': LANGUAGE },
        }));
      },
    };
  })(context);
};
