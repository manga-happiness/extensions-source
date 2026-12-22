// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/aurora/Aurora.kt, ef952a64df831c33c29c276d9c283b4cd7633ce1;
// Keiyoushi/Tachiyomi contributors.
// Changes: SDK source factory with options for the members sources override; shared context quotas, cancellable
// waits, typed errors instead of empty results, update flags, a catalogue lookup for works restored without type, the
// browser headers of each request's `Fetch` kind from `src/fetch-headers.ts`, and a failure of its own when the reader
// gate asks for its human check.
import {
  createDefaultContext,
  defineSource,
  fetchImage,
  parseHtml,
  positivePage,
  readSourceJson,
  selectAll,
  SourceError,
} from '@manga-happiness/extractor-sdk';
import type {
  Chapter,
  HttpRequest,
  Manga,
  MangasPage,
  OperationOptions,
  Page,
  SourceContext,
  SourceFactory,
  SourceManifest,
  SourceMethods,
  UpstreamIdentity,
} from '@manga-happiness/extractor-sdk';
import { decrypt, payloadParams } from './decrypt.js';
import {
  chapterListPredicate,
  entryUrl,
  readChapterList,
  readManga,
  readPages,
  readSeries,
  seriesPredicate,
  toChapter,
  toManga,
  pagesPredicate,
} from './dto.js';
import type { AuroraManga } from './dto.js';
import { fetchHeaders } from './fetch-headers.js';
import type { FetchKind } from './fetch-headers.js';
import { auroraIdentity } from './identity.js';
import { extractNextJsHtml, extractNextJsResponse, scriptData } from './next-js.js';

export interface AuroraOptions {
  manifest: SourceManifest;
  /** `baseUrl`, without a trailing slash. */
  baseUrl: string;
  /** `configureClient`: `rateLimit(3, 1.seconds)` for every request of the source. */
  requestsPerSecond?: number;
  /** `GATE_WAIT`: callbacks earlier than this after the gate start fail with `too_fast`. */
  gateWaitMs?: number;
  /** `GATE_RETRY_DELAY`. */
  gateRetryDelayMs?: number;
  /** `GATE_ATTEMPTS`. */
  gateAttempts?: number;
  /** Replaces the offline identity of the current URL form, for sources whose backups hold other forms. */
  upstreamIdentity?: UpstreamIdentity;
  /** Hook for sources that override platform members; receives the platform methods and returns replacements. */
  override?: (methods: SourceMethods, context: SourceContext) => Partial<SourceMethods>;
}

interface Key {
  v: number;
  e: number;
  k: string;
}

const DESCRIPTION = /description":"([^"]+)/;
const GENRE = /genre":([^\]]+])/;
const AUTHOR = /author[^.]+name":"([^"]+)/;
const CLEAN = /\\{2,}/g;

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

/** `error.code` of a refusal of the site's API. */
const refusalCode = (body: string) => {
  try {
    const value = JSON.parse(body) as { error?: { code?: unknown } } | null;

    return text(value?.error?.code);
  } catch {
    return undefined;
  }
};

const imageUrl = (page: Page) => {
  if (!page.imageUrl) throw new SourceError('INVALID_ARGUMENT', 'Page reference lacks its image URL');

  return page.imageUrl;
};

export function createAuroraSource(options: AuroraOptions): SourceFactory {
  const { manifest } = options;
  const base = options.baseUrl.replace(/\/+$/, '');
  const host = new URL(base).host;
  const gateWait = options.gateWaitMs ?? 10_000;
  const gateRetryDelay = options.gateRetryDelayMs ?? 2_000;
  const gateAttempts = options.gateAttempts ?? 3;

  return (provided = createDefaultContext()) => {
    provided = createDefaultContext(provided);
    const limited: SourceContext = {
      ...provided,
      http: provided.httpPolicies!.limit(provided.http, provided.clock, { requestsPerSecond: options.requestsPerSecond ?? 3 }),
    };

    return defineSource(manifest, (context) => {
      let key: Key | undefined;

      /** Upstream `client.get`/`client.post` with a `Fetch`: the browser headers of its kind, from `fetch.from` or the site. */
      const request = async (
        input: HttpRequest,
        fetch: { kind: FetchKind; from?: string },
        operation: OperationOptions = {},
      ): Promise<Response> => {
        const url = new URL(input.url);
        const response = await context.http.request({
          ...input,
          headers: {
            ...(url.host === host ? { 'Alt-Used': host } : {}),
            ...fetchHeaders(fetch.kind, input.url, base, {
              ...(fetch.from ? { from: fetch.from } : {}),
              ...(input.method ? { method: input.method } : {}),
              ...(input.headers ? { headers: input.headers } : {}),
            }),
          },
          ...(operation.signal ? { signal: operation.signal } : {}),
        });

        if (!response.ok) {
          const details = { url: input.url, status: response.status };

          // The gate's Turnstile passes in a person's own browser and rejects the ones a host drives, so opening a
          // verification would not help.
          if (response.status === 403 && refusalCode(await response.text()) === 'captcha_required') {
            throw new SourceError('SERVER_BLOCKED', 'Aurora asks for a human check it only accepts from a personal browser', details);
          }

          await response.body?.cancel().catch(() => undefined);

          throw new SourceError('HTTP_ERROR', 'Aurora request failed', details);
        }

        return response;
      };
      const page = async (url: string, operation?: OperationOptions) => (await request({ url }, { kind: 'document' }, operation)).text();
      const series = async (path: string, operation?: OperationOptions): Promise<AuroraManga[]> => {
        const value = extractNextJsHtml(await page(`${base}${path}`, operation), seriesPredicate);

        if (value === undefined) throw new SourceError('INVALID_RESPONSE', 'Aurora catalogue data is missing', { url: `${base}${path}` });

        return readSeries(value);
      };
      const list = async (path: string, number: number, operation?: OperationOptions): Promise<MangasPage> => {
        positivePage(number);
        // The site sends the whole list at once (`hasNextPage = false` upstream).
        const items = number === 1 ? (await series(path, operation)).map((dto) => toManga(dto, manifest.id, base)) : [];

        return { items, page: number, hasNextPage: false };
      };
      const check = (reference: { sourceId: string }) => {
        if (reference.sourceId !== manifest.id) throw new SourceError('INVALID_ARGUMENT', 'Reference belongs to another source');
      };
      /** Works restored from a backup carry only the slug; the catalogue gives their type. */
      const resolveType = async (slug: string, operation?: OperationOptions): Promise<string> => {
        const type = (await series('/catalogo', operation)).find((dto) => dto.slug === slug)?.type;

        if (!type) throw new SourceError('INVALID_RESPONSE', 'Aurora work is not in the catalogue', { slug });

        return type;
      };
      const details = (markup: string, manga: Manga): Manga | undefined => {
        const document = parseHtml(markup);
        const scripts = selectAll(document, 'script').map((script) => ({
          typed: script.attributes.type !== undefined,
          data: scriptData(script),
        }));
        const ldJson = scripts.find((script) => script.typed && script.data.includes('ComicSeries'));

        if (ldJson) {
          let value: unknown;

          try {
            value = JSON.parse(ldJson.data);
          } catch (error) {
            throw new SourceError('INVALID_RESPONSE', 'Aurora work JSON-LD is malformed', {}, { cause: error });
          }

          const dto = readManga(value);

          return { ...toManga(dto, manifest.id, base), id: manga.id };
        }

        const data = scripts.find((script) => script.data.includes('ComicSeries'))?.data.replace(CLEAN, '');

        if (!data) return undefined;
        const description = DESCRIPTION.exec(data)?.[1];
        const author = AUTHOR.exec(data)?.[1];
        let genres: string[] | undefined;

        try {
          const parsed: unknown = JSON.parse(GENRE.exec(data)?.[1] ?? 'null');

          genres = Array.isArray(parsed) ? parsed.filter((genre): genre is string => typeof genre === 'string') : undefined;
        } catch {
          genres = undefined;
        }

        return {
          ...manga,
          ...(description ? { description } : {}),
          ...(genres ? { genres } : {}),
          ...(author ? { authors: [author] } : {}),
        };
      };
      const getKey = async (payload: string, chapterUrl: string, operation?: OperationOptions): Promise<string> => {
        const { v, e } = payloadParams(payload);

        if (key && key.v === v && key.e === e) return key.k;
        const url = `${base}/api/atfield/key?v=${v}&e=${e}`;
        const result = await readSourceJson<Partial<Key>>(await request({ url }, { kind: 'xhr', from: chapterUrl }, operation), url);

        if (typeof result.v !== 'number' || typeof result.e !== 'number' || !text(result.k)) {
          throw new SourceError('INVALID_RESPONSE', 'Aurora chapter key response changed');
        }

        key = { v: result.v, e: result.e, k: result.k! };

        return key.k;
      };
      // The server only checks that the gate link was requested and that the wait passed since the start.
      const unlock = async (chapterUrl: string, entry: string, rscHeaders: Record<string, string>, operation: OperationOptions = {}) => {
        const startedAt = context.clock.now();
        const startUrl = `${base}/api/gate/start`;
        const gate = await readSourceJson<{ data?: { token?: unknown; gateUrl?: unknown } }>(
          await request(
            {
              url: startUrl,
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ returnTo: new URL(chapterUrl).pathname }),
            },
            { kind: 'xhr', from: chapterUrl },
            operation,
          ),
          startUrl,
        );
        const token = text(gate.data?.token);
        const gateUrl = text(gate.data?.gateUrl);

        if (!token || !gateUrl || !/^https?:\/\//i.test(gateUrl)) {
          throw new SourceError('INVALID_RESPONSE', 'Aurora chapter gate response changed');
        }

        // Following the gate link's redirects (an affiliate chain) failed the chapter upstream: request it only.
        try {
          const response = await context.http.request({
            url: gateUrl,
            redirect: 'error',
            headers: fetchHeaders('document', gateUrl, base, { from: chapterUrl }),
            ...(operation.signal ? { signal: operation.signal } : {}),
          });

          await response.body?.cancel();
        } catch (error) {
          if (operation.signal?.aborted || !(error instanceof SourceError && error.code === 'HTTP_ERROR')) throw error;
        }

        const callback = `${base}/gate/callback?${new URLSearchParams({ token })}`;
        const remaining = gateWait - (context.clock.now() - startedAt);

        if (remaining > 0) await context.clock.sleep(remaining, operation.signal);

        for (let attempt = 0; attempt < gateAttempts; attempt++) {
          if (attempt > 0) await context.clock.sleep(gateRetryDelay, operation.signal);
          const response = await request({ url: callback, headers: rscHeaders }, { kind: 'xhr', from: entry }, operation);
          const error = new URL(response.url || callback).searchParams.get('gate_error');

          if (error === null) return extractNextJsResponse(response, pagesPredicate, callback);
          await response.body?.cancel();

          if (error !== 'too_fast') throw new SourceError('HTTP_ERROR', 'Aurora chapter gate failed', { gateError: error });
        }

        throw new SourceError('HTTP_ERROR', 'Aurora chapter gate failed', { gateError: 'too_fast' });
      };

      const methods: SourceMethods = {
        upstreamIdentity: options.upstreamIdentity ?? auroraIdentity(base),
        getPopularManga: (number, operation) => list('/catalogo', number, operation),
        getLatestUpdates: (number, operation) => list('/novidades', number, operation),
        async getSearchManga(input, operation) {
          const number = positivePage(input.page);
          const query = input.query?.toLowerCase() ?? '';
          const result = await list('/catalogo', number, operation);

          return { ...result, items: result.items.filter((manga) => manga.title.toLowerCase().includes(query)) };
        },
        async getMangaUpdate(input, operation) {
          check(input.manga);

          if (!input.fetchDetails && !input.fetchChapters) {
            return { manga: input.manga, ...(input.chapters ? { chapters: input.chapters } : {}) };
          }

          const slug = text(input.manga.metadata.slug) ?? input.manga.id;
          let type = text(input.manga.metadata.type) ?? (await resolveType(slug, operation));
          const url = entryUrl(base, type, slug);
          const markup = await page(url, operation);
          const found = input.fetchDetails ? details(markup, input.manga) : undefined;

          type = text(found?.metadata.type) ?? type;
          const manga: Manga = {
            ...(found ?? input.manga),
            url: entryUrl(base, type, slug),
            metadata: { ...input.manga.metadata, ...found?.metadata, slug, type },
          };

          if (!input.fetchChapters) return { manga };
          const value = extractNextJsHtml(markup, chapterListPredicate);

          if (value === undefined) throw new SourceError('INVALID_RESPONSE', 'Aurora chapter list data is missing', { url });
          const chapters = readChapterList(value);

          return { manga, chapters: chapters.chapters.map((chapter) => toChapter(chapter, manga, type, chapters.slug, base)) };
        },
        async getPageList(chapter: Chapter, operation): Promise<Page[]> {
          check(chapter);
          const slug = text(chapter.metadata.slug);
          const type = text(chapter.metadata.type);
          const number = text(chapter.metadata.number);

          if (!slug || !type || !number) {
            throw new SourceError('INVALID_ARGUMENT', 'Chapter reference lacks its work address; refresh the chapter list');
          }

          const entry = entryUrl(base, type, slug);
          const chapterUrl = `${entry}/${encodeURIComponent(number)}`;
          const rscHeaders = { rsc: '1', 'next-url': new URL(entry).pathname };
          const response = await request({ url: chapterUrl, headers: rscHeaders }, { kind: 'xhr', from: entry }, operation);
          const value =
            (await extractNextJsResponse(response, pagesPredicate, chapterUrl)) ?? (await unlock(chapterUrl, entry, rscHeaders, operation));

          if (value === undefined) throw new SourceError('INVALID_RESPONSE', 'Aurora chapter pages are missing', { url: chapterUrl });
          const payloads = readPages(value);

          if (!payloads.length) throw new SourceError('INVALID_RESPONSE', 'Aurora returned no chapter images', { url: chapterUrl });
          const pages: Page[] = [];

          for (const [index, payload] of payloads.entries()) {
            const url = decrypt(payload, await getKey(payload, chapterUrl, operation));

            if (!/^https?:\/\//i.test(url)) throw new SourceError('INVALID_RESPONSE', 'Aurora page URL did not decrypt');
            pages.push({
              sourceId: manifest.id,
              id: `${chapter.id}:${index}`,
              chapterId: chapter.id,
              index,
              url: chapterUrl,
              imageUrl: url,
              metadata: {},
            });
          }

          return pages;
        },
        async getImageUrl(reference) {
          check(reference);

          return imageUrl(reference);
        },
        async getImage(reference, operation) {
          check(reference);

          return fetchImage(context, reference, operation, async (resolved) => ({
            url: imageUrl(resolved),
            headers: { Accept: 'image/avif,image/webp,image/*,*/*;q=0.8', Referer: `${base}/` },
          }));
        },
      };

      return { ...methods, ...options.override?.(methods, context) };
    })(limited);
  };
}
