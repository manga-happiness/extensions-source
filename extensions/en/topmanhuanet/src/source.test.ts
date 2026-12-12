import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import archive from '../fixtures/archive.html?raw';
import chapterPage from '../fixtures/chapter.html?raw';
import chapters from '../fixtures/chapters.html?raw';
import details from '../fixtures/details.html?raw';
import { createSource } from './index.js';
import { manifest } from './manifest.js';

const NOW = Date.UTC(2025, 11, 10, 12);
const SLUG = 'martial-god-regressed-to-level-2';
const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=UTF-8' } });

function fixture() {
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

          if (url.pathname === '/wp-admin/admin-ajax.php') return html(archive);
          if (url.pathname === `/manga/${SLUG}/`) return html(details);
          if (url.pathname === `/manga/${SLUG}/ajax/chapters/`) return html(chapters);
          if (url.pathname === `/manga/${SLUG}/chapter-101-s3-start/`) return html(chapterPage);
          if (url.hostname === 'img.topmanhua.net') {
            return new Response(new Uint8Array([0xff, 0xd8, 0xff, ...new Array(40).fill(1)]), {
              headers: { 'content-type': 'image/jpeg' },
            });
          }

          throw new Error(`Unexpected controlled request: ${input.url}`);
        },
      },
    }),
  );

  return { source, requests };
}

const work: Manga = {
  sourceId: manifest.id,
  id: SLUG,
  title: 'Fixture Martial Title',
  url: `https://topmanhua.net/manga/${SLUG}/`,
  metadata: { slug: SLUG },
};

describe('TopManhua.net port', () => {
  it('declares the implemented capabilities', () => {
    expect(manifest.capabilities).toEqual({
      popular: true,
      latestUpdates: true,
      filters: true,
      dynamicFilters: true,
      preferences: false,
      browserVerification: false,
      imageUrlResolution: true,
      upstreamIdentity: 'offline',
    });
  });

  it('lists popular works from the site', async () => {
    const { source, requests } = fixture();
    const result = await source.getPopularManga(1);

    expect(requests[0]).toMatchObject({ url: 'https://topmanhua.net/wp-admin/admin-ajax.php', method: 'POST' });
    expect(result.items).toEqual([
      {
        ...work,
        metadata: { slug: SLUG, postId: '9001' },
        coverUrl: 'https://topmanhua.net/wp-content/uploads/fixture-cover-175x238.jpg',
      },
    ]);
  });

  it('reads chapters from the AJAX chapter endpoint (MangaAjax)', async () => {
    const { source, requests } = fixture();
    const update = await source.getMangaUpdate({ manga: work, fetchDetails: true, fetchChapters: true });

    expect(requests.map((request) => `${request.method ?? 'GET'} ${request.url}`).sort()).toEqual([
      `GET https://topmanhua.net/manga/${SLUG}/`,
      `POST https://topmanhua.net/manga/${SLUG}/ajax/chapters/`,
    ]);
    expect(update.manga).toMatchObject({
      title: 'Fixture Martial Title',
      authors: ['Fixture Author'],
      status: 'completed',
      genres: ['Action'],
    });
    expect(update.chapters).toEqual([
      {
        sourceId: manifest.id,
        id: 'chapter-101-s3-start',
        mangaId: SLUG,
        name: 'Chapter 101 - S3 Start',
        url: `https://topmanhua.net/manga/${SLUG}/chapter-101-s3-start/`,
        metadata: { mangaPath: `/manga/${SLUG}/` },
        uploadedAt: '2025-12-10T07:00:00.000Z',
      },
      {
        sourceId: manifest.id,
        id: 'chapter-100',
        mangaId: SLUG,
        name: 'Chapter 100',
        url: `https://topmanhua.net/manga/${SLUG}/chapter-100/`,
        metadata: { mangaPath: `/manga/${SLUG}/` },
        uploadedAt: '2025-12-01T00:00:00.000Z',
      },
    ] satisfies Chapter[]);
  });

  it('lists pages and fetches images with the chapter as referer', async () => {
    const { source, requests } = fixture();
    const pages = await source.getPageList({
      sourceId: manifest.id,
      id: 'chapter-101-s3-start',
      mangaId: SLUG,
      name: 'Chapter 101',
      url: `https://topmanhua.net/manga/${SLUG}/chapter-101-s3-start/`,
      metadata: {},
    });

    expect(pages.map((page) => page.imageUrl)).toEqual([
      'https://img.topmanhua.net/fixture/101/01.jpg',
      'https://img.topmanhua.net/fixture/101/02.jpg',
    ]);
    const image = await source.getImage(pages[1]!);

    expect(image.contentType).toBe('image/jpeg');
    await image.cancel?.();
    expect(requests.at(-1)!.headers).toMatchObject({ Referer: `https://topmanhua.net/manga/${SLUG}/chapter-101-s3-start/` });
  });
});
