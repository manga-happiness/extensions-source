// SPDX-License-Identifier: MIT
import { fetchImage, readImageResponse, SourceError } from '@manga-happiness/extractor-sdk';
import type { ImageResponse, OperationOptions, Page, SourceContext } from '@manga-happiness/extractor-sdk';
import { normalizeChapterImage } from './pages.js';
import {
  authorizationForPage,
  checkReaderScope,
  invalidReader,
  protectedToken,
  readReaderJson,
  record,
  PROTECTED_EDGE,
  READER_API,
  READER_PAGES,
  READER_SITE,
} from './reader-data.js';
import type { ReaderAuthorization, ReaderImage, ReaderScope } from './reader-data.js';

type Resolution = { image: ReaderImage; response?: Response };

const FORMATS = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

export class ReaderImages {
  private locks = new Map<string, Promise<void>>();

  constructor(
    private context: SourceContext,
    private scope: () => ReaderScope,
  ) {}

  private check(auth: ReaderAuthorization): void {
    checkReaderScope(auth, this.scope(), this.context.clock.now());
  }

  private headers(auth: ReaderAuthorization): Record<string, string> {
    return {
      Origin: READER_SITE,
      Referer: auth.readerUrl,
      'Accept-Language': 'pt-BR',
      Accept: 'application/json,image/*',
    };
  }

  private async request(
    auth: ReaderAuthorization,
    url: string,
    options: OperationOptions,
    extra: Record<string, string> = {},
  ): Promise<Response> {
    this.check(auth);
    const response = await this.context.http.request({
      url,
      headers: { ...this.headers(auth), ...extra },
      redirect: 'error',
      ...(options.signal ? { signal: options.signal } : {}),
    });

    try {
      this.check(auth);

      if (!response.ok) {
        throw new SourceError(
          [404, 410].includes(response.status) ? 'OPERATION_RESULT_EXPIRED' : 'HTTP_ERROR',
          'Reader page authorization was rejected',
          { status: response.status },
        );
      }

      return response;
    } catch (error) {
      await response.body?.cancel();

      throw error;
    }
  }

  private imageUrl(value: unknown, edge: boolean, auth: ReaderAuthorization): string {
    if (typeof value !== 'string') return invalidReader();
    if (!edge) return normalizeChapterImage(value, auth.mangaId, auth.chapterNumber) ?? invalidReader();
    let url: URL;

    try {
      url = new URL(value);
    } catch {
      return invalidReader();
    }

    if (
      url.origin !== PROTECTED_EDGE ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/reader\/image\/[A-Za-z0-9_-]{43}$/.test(url.pathname)
    ) {
      return invalidReader();
    }

    return url.href;
  }

  private checkChapter(data: Record<string, unknown>, auth: ReaderAuthorization): void {
    const chapter = record(data.chapter);

    if (
      (chapter.id !== undefined && chapter.id !== auth.chapterId) ||
      (chapter.mangaId !== undefined && chapter.mangaId !== auth.mangaId)
    ) {
      return invalidReader();
    }
  }

  private next(auth: ReaderAuthorization, number: number, token: unknown, nextPage: unknown, count: unknown): void {
    if (number === auth.pageCount) {
      if (token) return invalidReader();
      auth.cursor.nextPage = number + 1;
      auth.cursor.nextToken = null;

      return;
    }

    if (nextPage !== number + 1 || count !== auth.pageCount) return invalidReader();
    auth.cursor.nextToken = protectedToken(token);
    auth.cursor.nextPage = number + 1;
  }

  private async protectedPage(auth: ReaderAuthorization, number: number, token: string, options: OperationOptions): Promise<Resolution> {
    const url = `${READER_PAGES}/${protectedToken(token)}`;
    const response = await this.request(auth, url, options);
    const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();

    try {
      if (type === 'application/json') {
        const data = record(await readReaderJson(response));

        this.checkChapter(data, auth);

        if (data.directImage !== true || (data.pageNumber ?? number) !== number || (data.pageCount ?? auth.pageCount) !== auth.pageCount) {
          return invalidReader();
        }

        const handle = record(data.nextHandle);

        this.next(auth, number, handle.token, handle.pageNumber, handle.pageCount ?? auth.pageCount);
        const image: ReaderImage = {
          url: this.imageUrl(data.imageUrl, data.protectedEdge === true, auth),
          binary: false,
          edge: data.protectedEdge === true,
        };

        return { image };
      }

      if (
        !FORMATS.has(type) ||
        Number(response.headers.get('x-tl-reader-page')) !== number ||
        Number(response.headers.get('x-tl-reader-page-count')) !== auth.pageCount
      ) {
        return invalidReader();
      }

      this.next(
        auth,
        number,
        response.headers.get('x-tl-reader-next-handle'),
        Number(response.headers.get('x-tl-reader-next-page')),
        auth.pageCount,
      );

      return { image: { url, binary: true, edge: false }, response };
    } catch (error) {
      await response.body?.cancel().catch(() => {});

      throw error;
    }
  }

  private async resolve(page: Page, auth: ReaderAuthorization, options: OperationOptions): Promise<Resolution> {
    const number = page.index + 1;

    if (auth.kind === 'grant') {
      const response = await this.request(
        auth,
        `${READER_API}/chapter/${encodeURIComponent(auth.mangaId)}/${encodeURIComponent(auth.chapterId)}/page/${number}`,
        options,
        { 'x-tl-reader-grant': auth.token },
      );
      const data = record(await readReaderJson(response));

      this.checkChapter(data, auth);

      if ((data.pageNumber ?? number) !== number || (data.pageCount ?? auth.pageCount) !== auth.pageCount) return invalidReader();

      return { image: { url: this.imageUrl(data.page, false, auth), binary: false, edge: false } };
    }

    const existing = auth.cursor.pages[String(number)];

    if (existing) {
      if (!existing.binary) return { image: existing };
      const response = await this.request(auth, existing.url, options);

      if (
        Number(response.headers.get('x-tl-reader-page')) !== number ||
        Number(response.headers.get('x-tl-reader-page-count')) !== auth.pageCount
      ) {
        await response.body?.cancel();

        return invalidReader();
      }

      return { image: existing, response };
    }

    while (auth.cursor.nextToken && auth.cursor.nextPage <= number) {
      options.signal?.throwIfAborted();
      const current = auth.cursor.nextPage;
      const resolved = await this.protectedPage(auth, current, auth.cursor.nextToken, options);

      this.check(auth);
      auth.cursor.pages[String(current)] = resolved.image;

      try {
        this.context.references!.update(page.metadata.readerRef as string, auth);
      } catch (error) {
        await resolved.response?.body?.cancel();

        throw error;
      }

      if (current === number) return resolved;
      // Skipped binary responses are not retained as image buffers. A later replay
      // must still be authorized upstream, or explicitly re-resolve the chapter.
      await resolved.response?.body?.cancel();
    }

    return invalidReader();
  }

  private async resolved(page: Page, options: OperationOptions): Promise<Resolution> {
    const id = page.metadata.readerRef as string;
    const previous = this.locks.get(id) ?? Promise.resolve();
    const running = previous.then(() => {
      options.signal?.throwIfAborted();
      const auth = authorizationForPage(this.context, page, this.scope(), this.context.clock.now());

      if (!auth) return invalidReader();

      return this.resolve(page, auth, options);
    });
    const settled = running.then(
      () => {},
      () => {},
    );

    this.locks.set(id, settled);
    void settled.then(() => {
      if (this.locks.get(id) === settled) this.locks.delete(id);
    });

    if (!options.signal) return running;
    const signal = options.signal;

    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);

      signal.addEventListener('abort', abort, { once: true });

      if (signal.aborted) abort();
      running.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    });
  }

  private failure(error: unknown, page: Page, options: OperationOptions): never {
    options.signal?.throwIfAborted();

    if (error instanceof SourceError) {
      const status = error.details.status;
      const code = [404, 410].includes(Number(status)) ? 'OPERATION_RESULT_EXPIRED' : error.code;

      throw new SourceError(code, 'ToonLivre reader image acquisition failed', {
        ...(typeof status === 'number' ? { status } : {}),
        ...(code === 'CHALLENGE' ? { url: page.url } : {}),
      });
    }

    throw new SourceError('HTTP_ERROR', 'ToonLivre reader image acquisition failed');
  }

  async image(page: Page, options: OperationOptions = {}): Promise<ImageResponse> {
    try {
      const result = await this.resolved(page, options);
      const image = result.response
        ? await readImageResponse(result.response, page.url)
        : await fetchImage(this.context, page, options, async () => ({
            url: result.image.url,
            redirect: 'error',
            headers: result.image.edge
              ? { Origin: READER_SITE, Accept: 'image/*' }
              : {
                  Origin: READER_SITE,
                  Referer: page.url,
                  Accept: 'image/*',
                  'Accept-Language': 'pt-BR',
                },
          }));

      try {
        authorizationForPage(this.context, page, this.scope(), this.context.clock.now());
      } catch (error) {
        await image.cancel(error).catch(() => {});

        throw error;
      }

      return { ...image, url: page.url };
    } catch (error) {
      return this.failure(error, page, options);
    }
  }

  async url(page: Page, options: OperationOptions = {}): Promise<string> {
    try {
      const result = await this.resolved(page, options);

      authorizationForPage(this.context, page, this.scope(), this.context.clock.now());

      if (result.response) {
        await result.response.body?.cancel();

        throw new SourceError('UNSUPPORTED_CAPABILITY', 'A one-use binary reader page requires getImage');
      }

      return result.image.url;
    } catch (error) {
      return this.failure(error, page, options);
    }
  }
}
