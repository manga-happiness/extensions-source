import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import archive from '../fixtures/archive.html?raw';
import chapterPage from '../fixtures/chapter.html?raw';
import details from '../fixtures/details.html?raw';
import { createSource } from './index.js';
import { manifest } from './manifest.js';

const NOW = Date.UTC(2025, 2, 10, 12);
const SLUG = 'solo-leveling-ragnarok';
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
          if (url.pathname === `/manga/${SLUG}/capitulo-68/`) return html(chapterPage);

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
  title: 'Obra Fixture',
  url: `https://mangalivre.to/manga/${SLUG}/`,
  metadata: { slug: SLUG },
};

describe('Manga Livre.to port', () => {
  it('declares the implemented capabilities', () => {
    expect(manifest.capabilities).toMatchObject({
      popular: true,
      latestUpdates: true,
      filters: true,
      dynamicFilters: true,
      imageUrlResolution: true,
    });
  });

  it('lists latest updates and keeps the upstream limit of two requests per second', async () => {
    const { source, requests, now } = fixture();
    const result = await source.getLatestUpdates(1);

    await source.getLatestUpdates(2);
    await source.getLatestUpdates(3);

    expect(result.items.map((item) => [item.id, item.title, item.coverUrl])).toEqual([
      [SLUG, 'Obra Fixture', 'https://mangalivre.to/wp-content/uploads/fixture-175x238.webp'],
    ]);
    expect(new URLSearchParams(String(requests[0]!.body)).get('vars[meta_key]')).toBe('_latest_update');
    expect(now() - NOW).toBeGreaterThanOrEqual(500);
  });

  it('searches with the platform filters', async () => {
    const { source, requests } = fixture();
    const result = await source.getSearchManga({ page: 1, filters: { status: ['on-going'] } });

    expect(result.items).toHaveLength(1);
    expect(new URLSearchParams(String(requests[0]!.body)).get('vars[meta_query][status][value][0]')).toBe('on-going');
  });

  it('reads the chapter boxes and Portuguese dates of the work page', async () => {
    const { source, requests } = fixture();
    const update = await source.getMangaUpdate({ manga: work, fetchDetails: true, fetchChapters: true });

    expect(requests.map((request) => request.url)).toEqual([`https://mangalivre.to/manga/${SLUG}/`]);
    expect(update.manga).toMatchObject({
      title: 'Obra Fixture',
      authors: ['Autora Fixture'],
      status: 'ongoing',
      description: 'Sinopse sintética.',
    });
    expect(update.chapters?.map((chapter) => [chapter.id, chapter.name, chapter.url, chapter.uploadedAt])).toEqual([
      ['capitulo-68', 'Capítulo 68', `https://mangalivre.to/manga/${SLUG}/capitulo-68/`, '2025-03-05T00:00:00.000Z'],
      ['capitulo-67', 'Capítulo 67', `https://mangalivre.to/manga/${SLUG}/capitulo-67/`, '2025-03-07T12:00:00.000Z'],
    ]);
  });

  it('lists the chapter pages', async () => {
    const { source } = fixture();
    const pages = await source.getPageList({
      sourceId: manifest.id,
      id: 'capitulo-68',
      mangaId: SLUG,
      name: 'Capítulo 68',
      url: `https://mangalivre.to/manga/${SLUG}/capitulo-68/`,
      metadata: {},
    });

    expect(pages.map((page) => page.imageUrl)).toEqual(['https://cdn.mangalivre.to/fixture/68/01.webp']);
  });
});
