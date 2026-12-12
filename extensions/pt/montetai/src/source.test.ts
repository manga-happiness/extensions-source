import { describe, expect, it } from 'vitest';
import { createDefaultContext, SourceError } from '@manga-happiness/extractor-sdk';
import type { HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import archive from '../fixtures/archive.html?raw';
import chapterPage from '../fixtures/chapter.html?raw';
import chapters from '../fixtures/chapters.json?raw';
import details from '../fixtures/details.html?raw';
import { createSource } from './index.js';
import { manifest } from './manifest.js';

const NOW = Date.UTC(2025, 2, 10, 12);
const SLUG = 'o-cavaleiro-em-eterna-regressao';
const SITE = 'https://montetaiscanlator.xyz';
const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=UTF-8' } });
/** A WebP signature labelled `application/octet-stream`, as the site's image CDN answers. */
const WEBP = [
  ...Array.from('RIFF', (char) => char.charCodeAt(0)),
  0x40,
  0x27,
  0x06,
  0x00,
  ...Array.from('WEBPVP8 ', (char) => char.charCodeAt(0)),
];
const octetWebp = () =>
  new Response(new Uint8Array([...WEBP, ...new Array(40).fill(0)]), { headers: { 'content-type': 'application/octet-stream' } });

function fixture(
  summary: () => Response = () => new Response(chapters, { headers: { 'content-type': 'application/json' } }),
  page = details,
) {
  const requests: HttpRequest[] = [];
  let now = NOW;
  const source = createSource(
    createDefaultContext({
      clock: {
        now: () => now,
        async sleep(ms, signal) {
          signal?.throwIfAborted();
          now += ms;
        },
      },
      http: {
        async request(input) {
          requests.push(input);
          const url = new URL(input.url);

          if (url.pathname === '/wp-admin/admin-ajax.php') {
            return new URLSearchParams(String(input.body)).get('action') === 'mt_get_summary_chapters' ? summary() : html(archive);
          }

          if (url.pathname === `/manga/${SLUG}/`) return html(page);
          if (url.pathname === `/manga/${SLUG}/capitulo-112/`) return html(chapterPage);
          if (url.pathname.startsWith('/wp-content/uploads/WP-manga/')) return octetWebp();

          throw new Error(`Unexpected controlled request: ${input.url}`);
        },
      },
    }),
  );

  return { source, requests, now: () => now };
}

const work: Manga = {
  sourceId: manifest.id,
  id: SLUG,
  title: 'Cavaleiro Fixture',
  url: `${SITE}/manga/${SLUG}/`,
  metadata: { slug: SLUG },
};
const failure = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );

  expect(error).toBeInstanceOf(SourceError);

  return error as SourceError;
};

describe('Monte Tai port', () => {
  it('declares the implemented capabilities', () => {
    expect(manifest.capabilities).toMatchObject({
      popular: true,
      latestUpdates: true,
      filters: true,
      dynamicFilters: true,
      imageUrlResolution: true,
    });
  });

  it('lists popular works with pages of 16 and three requests per second', async () => {
    const { source, requests, now } = fixture();
    const result = await source.getPopularManga(1);

    for (let page = 2; page <= 4; page++) await source.getPopularManga(page);

    expect(result.items.map((item) => item.id)).toEqual([SLUG]);
    expect(new URLSearchParams(String(requests[0]!.body)).get('vars[posts_per_page]')).toBe('16');
    expect(now() - NOW).toBeGreaterThanOrEqual(333);
  });

  it('reads the mtx details and the signed chapter summary', async () => {
    const { source, requests } = fixture();
    const update = await source.getMangaUpdate({ manga: work, fetchDetails: true, fetchChapters: true });

    expect(update.manga).toEqual({
      sourceId: manifest.id,
      id: SLUG,
      title: 'Cavaleiro Fixture',
      url: `${SITE}/manga/${SLUG}/`,
      metadata: { slug: SLUG, postId: '77' },
      authors: ['Autor Fixture'],
      artists: ['Artista Fixture'],
      status: 'ongoing',
      genres: ['Ação', 'Fantasia'],
      description: 'Sinopse sintética.',
      coverUrl: `${SITE}/wp-content/uploads/fixture-cover.jpg`,
    });
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({ url: `${SITE}/wp-admin/admin-ajax.php`, method: 'POST' });
    expect(requests[1]!.headers).toMatchObject({ 'X-Requested-With': 'XMLHttpRequest', Referer: `${SITE}/manga/${SLUG}/` });
    expect(Object.fromEntries(new URLSearchParams(String(requests[1]!.body)))).toEqual({
      action: 'mt_get_summary_chapters',
      nonce: 'f1x7ure0n',
      manga_id: '77',
    });
    expect(update.chapters).toEqual([
      {
        sourceId: manifest.id,
        id: 'capitulo-112',
        mangaId: SLUG,
        name: 'Capítulo 112',
        url: `${SITE}/manga/${SLUG}/capitulo-112/`,
        metadata: { mangaPath: `/manga/${SLUG}/` },
        uploadedAt: '2025-03-02T00:00:00.000Z',
      },
      {
        sourceId: manifest.id,
        id: 'capitulo-111',
        mangaId: SLUG,
        name: 'Capítulo 111',
        url: `${SITE}/manga/${SLUG}/capitulo-111/`,
        metadata: { mangaPath: `/manga/${SLUG}/` },
        // Relative to the injected clock, which the rate limit advances between the two requests.
        uploadedAt: expect.stringMatching(/^2025-03-08T12:00:00\.\d{3}Z$/) as unknown as string,
      },
    ]);
  });

  it('reports a missing nonce, malformed JSON and foreign chapter URLs as typed errors', async () => {
    const noNonce = fixture(undefined, details.replace(/"nonce":"[^"]+"/, ''));

    expect((await failure(noNonce.source.getMangaUpdate({ manga: work, fetchDetails: false, fetchChapters: true }))).code).toBe(
      'INVALID_RESPONSE',
    );
    expect(noNonce.requests).toHaveLength(1);

    const malformed = fixture(() => html('<html><body>erro</body></html>'));

    expect((await failure(malformed.source.getMangaUpdate({ manga: work, fetchDetails: false, fetchChapters: true }))).code).toBe(
      'INVALID_RESPONSE',
    );

    const changed = fixture(() => new Response('{"data":{}}'));

    expect((await failure(changed.source.getMangaUpdate({ manga: work, fetchDetails: false, fetchChapters: true }))).code).toBe(
      'INVALID_RESPONSE',
    );

    const foreign = fixture(
      () => new Response('{"data":{"rows":[{"url":"https://example.com/manga/x/capitulo-1/","title":"1","meta":""}]}}'),
    );

    expect((await failure(foreign.source.getMangaUpdate({ manga: work, fetchDetails: false, fetchChapters: true }))).code).toBe(
      'INVALID_RESPONSE',
    );
  });

  it('lists the pages of the chapter path and reads WebP images served as application/octet-stream', async () => {
    const { source, requests } = fixture();
    const pages = await source.getPageList({
      sourceId: manifest.id,
      id: 'capitulo-112',
      mangaId: SLUG,
      name: 'Capítulo 112',
      url: `${SITE}/manga/${SLUG}/capitulo-112/`,
      metadata: {},
    });

    expect(pages.map((page) => page.imageUrl)).toEqual([
      `${SITE}/wp-content/uploads/WP-manga/data/fixture/112/01.jpg`,
      `${SITE}/wp-content/uploads/WP-manga/data/fixture/112/02.jpg`,
    ]);

    const image = await source.getImage(pages[0]!);

    expect(image.contentType).toBe('image/webp');
    expect(new Uint8Array(await new Response(image.body).arrayBuffer()).byteLength).toBe(WEBP.length + 40);
    expect(requests.at(-1)!.headers).toMatchObject({ Referer: `${SITE}/manga/${SLUG}/capitulo-112/` });
  });
});
