import protectedFixture from '../fixtures/published-protected-sequence.json' with { type: 'json' };
import currentGrant from '../fixtures/current-access-grant.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { createDefaultContext, SourceError } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, BrowserPage, BrowserResponseObservation, JsonValue } from '@manga-happiness/extractor-sdk';
import { createSource } from './index.js';

const chapter: Chapter = {
  sourceId: 'pt.toonlivre',
  id: 'chapter-1',
  mangaId: 'manga-one',
  name: '12',
  url: 'https://toonlivre.net/controlled/12',
  metadata: { mangaId: 'manga-one', chapterId: 'chapter-1', chapterNumber: '12' },
};
const png = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 11, 73,
  68, 65, 84, 120, 156, 99, 96, 0, 2, 0, 0, 5, 0, 1, 165, 246, 69, 64, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

/** A request of a protected page descriptor (`/api/<handle token>`). */
const protectedPage = (request: HttpRequest) => /^https:\/\/toonlivre\.net\/api\/[A-Za-z0-9_-]{43}$/.test(request.url);

function fixture() {
  let now = 1000;
  let generation = 1;
  let access = structuredClone(protectedFixture.access);
  const descriptors = structuredClone(protectedFixture.pages);
  const requests: HttpRequest[] = [];
  let descriptorStatus = 200;
  let imageStatus = 200;
  let accessStatus = 200;
  let override: ((request: HttpRequest) => Promise<Response | undefined>) | undefined;
  const context = createDefaultContext({
    sourceId: 'pt.toonlivre',
    sessionScope: {
      id: 'controlled-session',
      get generation() {
        return generation;
      },
    },
    clock: {
      now: () => now,
      async sleep(ms, signal) {
        signal?.throwIfAborted();
        now += ms;
      },
    },
    http: {
      async request(request) {
        request.signal?.throwIfAborted();
        requests.push(request);
        const overridden = await override?.(request);

        if (overridden) return overridden;
        if (request.url.endsWith('/chapter/access')) return Response.json(access, { status: accessStatus });
        const tokens = ['Z', 'M', 'A'].map((letter) => letter.repeat(43));
        const index = tokens.findIndex((token) => request.url === `https://toonlivre.net/api/${token}`);

        if (index >= 0) return Response.json(descriptors[index], { status: descriptorStatus });
        if (request.url.includes('/reader/chapter/')) {
          return Response.json({
            page: 'https://cdn.toonlivre.net/obras/manga-one/12/page_001.png',
            pageNumber: 1,
            pageCount: 3,
          });
        }

        return new Response(png.slice(), {
          status: imageStatus,
          headers: { 'content-type': 'image/png' },
        });
      },
    },
  });

  return {
    context,
    source: createSource(context),
    requests,
    descriptors,
    setAccess(value: unknown) {
      access = value;
    },
    advance(ms: number) {
      now += ms;
    },
    newGeneration() {
      generation++;
    },
    descriptorStatus(value: number) {
      descriptorStatus = value;
    },
    imageStatus(value: number) {
      imageStatus = value;
    },
    accessStatus(value: number) {
      accessStatus = value;
    },
    override(handler: typeof override) {
      override = handler;
    },
  };
}

describe('current ToonLivre reader contract', () => {
  it.each(['chapter', 'partial', 'expired', 'cancel'])(
    'cleans canvas observers and rejects %s instead of accepting a viewport subset',
    async (mode) => {
      const f = fixture();

      f.setAccess({ error: 'Reader verification required', requiresTurnstile: true });
      f.accessStatus(403);
      let listener: ((value: BrowserResponseObservation) => void) | undefined;
      let stopped = 0;
      const abort = new AbortController();
      const payload = structuredClone(protectedFixture.access);

      if (mode === 'chapter') payload.chapter.id = 'other-chapter';
      if (mode === 'partial') payload.chapter.pages = ['https://cdn.toonlivre.net/obras/manga-one/12/page_001.png'];
      const expired = {
        chapter: protectedFixture.access.chapter,
        grant: { token: 'expired', expiresAt: 1 },
      };
      const page: BrowserPage = {
        async goto() {
          listener!({
            url: 'https://toonlivre.net/api/reader/chapter/access',
            requestUrl: 'https://toonlivre.net/api/reader/chapter/access',
            requestMethod: 'POST',
            requestJson: { mangaId: 'manga-one', chapterId: 'chapter-1' },
            status: 200,
            json: mode === 'expired' ? expired : payload,
          });

          if (mode === 'cancel') abort.abort();
        },
        observeResponses(_filter, value) {
          listener = value;

          return () => {
            stopped++;
          };
        },
        observeResources() {
          return () => {
            stopped++;
          };
        },
        async imageUrls() {
          return ['https://cdn.toonlivre.net/obras/manga-one/12/page_001.png'];
        },
      };

      f.context.browser = {
        async resolve(request) {
          return request.collect(page, request.signal ?? new AbortController().signal);
        },
      };
      const source = createSource(f.context);
      const pending = source.getPageList(chapter, { signal: abort.signal });

      if (mode === 'cancel') await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      else {
        await expect(pending).rejects.toMatchObject({
          code: mode === 'expired' ? 'OPERATION_RESULT_EXPIRED' : 'INVALID_RESPONSE',
        });
      }
      expect(stopped).toBe(2);
      expect(f.requests).toHaveLength(1);
    },
  );
  it('accepts the sanitized current grant response with its complete twelve-page CDN manifest', async () => {
    const f = fixture();

    f.setAccess(currentGrant);
    const selected: Chapter = {
      ...chapter,
      id: currentGrant.chapter.id,
      mangaId: currentGrant.chapter.mangaId,
      url: 'https://toonlivre.net/o-retorno-do-cao-de-caca-dos-baskerville/189',
      metadata: {
        mangaId: currentGrant.chapter.mangaId,
        chapterId: currentGrant.chapter.id,
        chapterNumber: '189',
      },
    };
    const pages = await f.source.getPageList(selected);

    expect(pages).toHaveLength(12);
    expect(pages[0]!.imageUrl).toBe(currentGrant.chapter.pages[0]);
    expect(pages[11]!.index).toBe(11);
  });

  it('returns all logical pages from the authorized manifest and resolves an out-of-order page without leaking tokens', async () => {
    const f = fixture();
    const pages = JSON.parse(JSON.stringify(await f.source.getPageList(chapter)));

    expect(pages.map((p: { index: number }) => p.index)).toEqual([0, 1, 2]);
    expect(f.requests).toHaveLength(1);
    expect(JSON.stringify(pages)).not.toMatch(/[ZMA]{43}|edgecompute|firstHandle/);
    const image = await f.source.getImage(pages[2]);

    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    const first = await createSource(f.context).getImage(pages[0]);

    expect(new Uint8Array(await new Response(first.body).arrayBuffer())).toEqual(png);
    expect(f.requests.filter(protectedPage).map((r) => r.url.at(-1))).toEqual(['Z', 'M', 'A']);
    expect(f.requests.filter((r) => r.method === 'POST')).toHaveLength(1);
    expect(
      f.requests
        .filter(protectedPage)
        .every((r) => r.headers?.Origin === 'https://toonlivre.net' && r.headers?.Referer === chapter.url && r.redirect === 'error'),
    ).toBe(true);
  });

  it('serializes handle discovery for concurrent pages without repeating their access POST', async () => {
    const f = fixture();
    const pages = await f.source.getPageList(chapter);
    const images = await Promise.all([f.source.getImage(pages[1]!), f.source.getImage(pages[0]!)]);

    await Promise.all(images.map((image) => image.cancel()));
    expect(f.requests.filter(protectedPage)).toHaveLength(2);
    expect(f.requests.filter((r) => r.method === 'POST')).toHaveLength(1);
  });

  it('rejects missing private state, another session/generation and expired references before network use', async () => {
    const f = fixture();
    const pages = await f.source.getPageList(chapter);
    const other = createSource(createDefaultContext({ ...f.context, sessionScope: { id: 'other', generation: 1 } }));

    await expect(other.getImage(pages[0]!)).rejects.toMatchObject({ code: 'STALE_SESSION' });
    f.newGeneration();
    await expect(f.source.getImage(pages[0]!)).rejects.toMatchObject({ code: 'STALE_SESSION' });
    f.context.references!.clear();
    await expect(f.source.getImage(pages[0]!)).rejects.toMatchObject({
      code: 'OPERATION_RESULT_EXPIRED',
    });
    expect(f.requests).toHaveLength(1);
    const renewed = await f.source.getPageList(chapter);

    f.advance(300001);
    await expect(f.source.getImage(renewed[0]!)).rejects.toMatchObject({
      code: 'OPERATION_RESULT_EXPIRED',
    });
  });

  it.each(['chapter', 'count', 'order', 'next', 'host', 'query'])(
    'rejects an invalid %s in the authorized descriptor chain',
    async (kind) => {
      const f = fixture();
      const pages = await f.source.getPageList(chapter);
      const data = f.descriptors[0];

      if (kind === 'chapter') data.chapter = { id: 'unrelated' };
      if (kind === 'count') data.pageCount = 9;
      if (kind === 'order') data.pageNumber = 2;
      if (kind === 'next') data.nextHandle.pageNumber = 3;
      if (kind === 'host') data.imageUrl = data.imageUrl.replace('firstly-blessed-phoenix.edgecompute.app', 'evil.test');
      if (kind === 'query') data.imageUrl += '?secret=unexpected';
      await expect(f.source.getImage(pages[0]!)).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
      expect(f.requests).toHaveLength(2);
    },
  );

  it('reports an upstream expired handle without POST retries or sensitive URL details', async () => {
    const f = fixture();
    const pages = await f.source.getPageList(chapter);

    f.descriptorStatus(404);

    try {
      await f.source.getImage(pages[0]!);

      throw new Error('Expected expiration');
    } catch (error) {
      expect(error).toBeInstanceOf(SourceError);
      expect(error).toMatchObject({ code: 'OPERATION_RESULT_EXPIRED', details: { status: 404 } });
      expect(JSON.stringify(error)).not.toContain('Z'.repeat(43));
    }

    expect(f.requests.filter((r) => r.method === 'POST')).toHaveLength(1);
  });

  it('uses a grant header for a manifest without direct page URLs and does not extend its expiry', async () => {
    const f = fixture();

    f.setAccess({
      chapter: { ...protectedFixture.access.chapter },
      grant: { token: 'private-grant', expiresAt: 90000 },
    });
    const pages = await f.source.getPageList(chapter);

    expect(JSON.stringify(pages)).not.toContain('private-grant');
    const image = await f.source.getImage(pages[0]!);

    await image.cancel();
    expect(f.requests[1]!.headers?.['x-tl-reader-grant']).toBe('private-grant');
    f.advance(90000);
    await expect(f.source.getImage(pages[1]!)).rejects.toMatchObject({
      code: 'OPERATION_RESULT_EXPIRED',
    });
  });

  it('validates an already acquired binary reader response without replaying its handle', async () => {
    const f = fixture();

    f.override(async (request) =>
      request.url === `https://toonlivre.net/api/${'Z'.repeat(43)}`
        ? new Response(png.slice(), {
            headers: {
              'content-type': 'image/png',
              'x-tl-reader-page': '1',
              'x-tl-reader-page-count': '3',
              'x-tl-reader-next-handle': 'M'.repeat(43),
              'x-tl-reader-next-page': '2',
            },
          })
        : undefined,
    );
    const pages = await f.source.getPageList(chapter);
    const image = await f.source.getImage(pages[0]!);

    expect(image.url).toBe(chapter.url);
    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(f.requests.filter(protectedPage)).toHaveLength(1);
  });

  it('propagates cancellation during handle resolution without retrying access', async () => {
    const f = fixture();
    const pages = await f.source.getPageList(chapter);

    f.override((request) =>
      protectedPage(request)
        ? new Promise((_resolve, reject) => {
            request.signal!.addEventListener('abort', () => reject(request.signal!.reason), {
              once: true,
            });
          })
        : Promise.resolve(undefined),
    );
    const abort = new AbortController();
    const pending = f.source.getImage(pages[0]!, { signal: abort.signal });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });

    await expect.poll(() => f.requests.some(protectedPage)).toBe(true);
    abort.abort();
    await rejected;
    expect(f.requests.filter((request) => request.method === 'POST')).toHaveLength(1);
  });

  it('rejects HTML returned as an image and preserves ordinary non-JSON access errors', async () => {
    const f = fixture();
    const pages = await f.source.getPageList(chapter);

    f.override(async (request) =>
      request.url.includes('/reader/image/')
        ? new Response('<html>not an image</html>', { headers: { 'content-type': 'image/png' } })
        : undefined,
    );
    await expect(f.source.getImage(pages[0]!)).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
    f.override(async () => new Response('Not Found', { status: 404 }));
    await expect(f.source.getPageList(chapter)).rejects.toMatchObject({
      code: 'HTTP_ERROR',
      details: { status: 404 },
    });
  });

  it('collects a complete canvas manifest, reserves handles for the SDK and resumes the same result without another POST', async () => {
    const f = fixture();

    f.setAccess({ error: 'Reader verification required', requiresTurnstile: true });
    f.accessStatus(403);
    let responseObserver: ((value: BrowserResponseObservation) => void) | undefined;
    let resourceObserver: Parameters<BrowserPage['observeResources']>[0] | undefined;
    let stopped = 0;
    let reserved = false;
    let retained: JsonValue | undefined;
    let navigations = 0;
    const page: BrowserPage = {
      async goto() {
        navigations++;
        // The site's reader asks without a token, then passes Turnstile and asks again with it.
        responseObserver!({
          url: 'https://toonlivre.net/api/reader/chapter/access',
          requestUrl: 'https://toonlivre.net/api/reader/chapter/access',
          requestMethod: 'POST',
          requestJson: { mangaId: 'manga-one', chapterId: 'chapter-1', turnstileToken: null },
          status: 403,
          json: { error: 'Reader verification required', requiresTurnstile: true },
        });
        responseObserver!({
          url: 'https://toonlivre.net/api/reader/chapter/access',
          requestUrl: 'https://toonlivre.net/api/reader/chapter/access',
          requestMethod: 'POST',
          requestJson: { mangaId: 'manga-one', chapterId: 'chapter-1', turnstileToken: 'synthetic-turnstile-token' },
          status: 200,
          json: structuredClone(protectedFixture.access),
        });
        reserved =
          resourceObserver!({
            url: `https://toonlivre.net/api/${'Z'.repeat(43)}`,
            resourceType: 'fetch',
          }) === true;
      },
      observeResponses(_filter, listener) {
        responseObserver = listener;

        return () => {
          responseObserver = undefined;
          stopped++;
        };
      },
      observeResources(listener) {
        resourceObserver = listener;

        return () => {
          resourceObserver = undefined;
          stopped++;
        };
      },
      async imageUrls() {
        return [];
      },
    };

    f.context.browser = {
      async resolve(request) {
        const value = await request.collect(page, request.signal ?? new AbortController().signal);

        if (!(await request.validate(value))) throw new Error('Invalid controlled manifest');
        retained = value;

        return value;
      },
      async getResult<T extends JsonValue>() {
        return retained as T | undefined;
      },
    };
    const source = createSource(f.context);
    const pages = await source.getPageList(chapter, { operationId: 'canvas-operation' });

    expect(pages).toHaveLength(3);
    expect(reserved).toBe(true);
    expect(stopped).toBe(2);
    const image = await source.getImage(pages[0]!);

    await image.cancel();
    const resumed = await source.getPageList(chapter, { operationId: 'canvas-operation' });

    expect(resumed[0]!.metadata.readerRef).toBe(pages[0]!.metadata.readerRef);
    const same = await source.getImage(resumed[0]!);

    await same.cancel();
    expect(f.requests.filter(protectedPage)).toHaveLength(1);
    expect(f.requests.filter((request) => request.method === 'POST')).toHaveLength(1);
    expect(navigations).toBe(1);
  });
});
