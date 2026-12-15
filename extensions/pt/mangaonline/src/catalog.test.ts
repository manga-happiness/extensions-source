import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import list from '../fixtures/list.html?raw';
import { createSource } from './index.js';

const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=UTF-8' } });

function fixture(options: { list?: string; status?: number } = {}) {
  const requests: HttpRequest[] = [];
  let now = 0;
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

          if (new URL(input.url).hostname !== 'mangaonline.love') throw new Error(`Unexpected controlled request: ${input.url}`);

          return html(options.list ?? list, options.status);
        },
      },
    }),
  );

  return { source, requests, now: () => now };
}

describe('Manga Online catalog', () => {
  it('lists popular works with slugs, original covers and the next page link', async () => {
    const { source, requests } = fixture();
    const result = await source.getPopularManga(1);

    expect(requests[0]!.url).toBe('https://mangaonline.love/manga/?ordem=popular');
    expect(result.hasNextPage).toBe(true);
    expect(result.items).toEqual([
      {
        sourceId: 'pt.mangaonline',
        id: 'fixture-work-one',
        title: 'Fixture Work One',
        url: 'https://mangaonline.love/manga/fixture-work-one/',
        metadata: { slug: 'fixture-work-one' },
        coverUrl: 'https://mangaonline.love/wp-content/uploads/fixture-one.jpg',
      },
      {
        sourceId: 'pt.mangaonline',
        id: 'fixture-work-two',
        title: 'Fixture Work & Two',
        url: 'https://mangaonline.love/manga/fixture-work-two/',
        metadata: { slug: 'fixture-work-two' },
        coverUrl: 'https://mangaonline.love/wp-content/uploads/fixture-two.webp',
      },
    ]);
  });

  it('reads work links on the domain the site redirected to, as upstream setUrlWithoutDomain', async () => {
    const { source, requests } = fixture({ list: list.replaceAll('https://mangaonline.love/', 'https://mangaonline.example/') });
    const result = await source.getSearchManga({ page: 1, query: 'Fixture' });

    expect(requests[0]!.url).toBe('https://mangaonline.love/?s=Fixture');
    expect(result.items.map((item) => [item.id, item.url])).toEqual([
      ['fixture-work-one', 'https://mangaonline.love/manga/fixture-work-one/'],
      ['fixture-work-two', 'https://mangaonline.love/manga/fixture-work-two/'],
    ]);
  });

  it('pages latest updates and search through the WordPress paths', async () => {
    const { source, requests } = fixture({ list: list.replace(/<a class="next page-numbers"[^>]*>[^<]*<\/a>/, '') });

    expect((await source.getLatestUpdates(3)).hasNextPage).toBe(false);
    await source.getSearchManga({ page: 1, query: '  Ação & luta ' });
    await source.getSearchManga({ page: 2, query: 'x' });
    expect(requests.map((request) => request.url)).toEqual([
      'https://mangaonline.love/manga/page/3/?ordem=recentes',
      'https://mangaonline.love/?s=A%C3%A7%C3%A3o+%26+luta',
      'https://mangaonline.love/page/2/?s=x',
    ]);
    expect(requests[0]!.headers?.Referer).toBe('https://mangaonline.love/');
  });

  it('keeps the upstream limit of three page requests per second', async () => {
    const { source, now } = fixture();

    for (let page = 1; page <= 4; page++) await source.getPopularManga(page);

    expect(now()).toBeGreaterThanOrEqual(1000);
  });

  it('rejects filters, changed layouts and HTTP failures with typed errors', async () => {
    await expect(fixture().source.getSearchManga({ page: 1, query: 'x', filters: { genre: 'acao' } })).rejects.toMatchObject({
      code: 'INVALID_FILTER',
    });
    await expect(
      fixture({ list: '<article class="home-manga-card"><h3>Sem link</h3></article>' }).source.getPopularManga(1),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    await expect(fixture({ status: 500 }).source.getPopularManga(1)).rejects.toMatchObject({ code: 'HTTP_ERROR' });
    await expect(
      fixture({ list: '<html><head><script>window._cf_chl_opt = {};</script></head></html>', status: 403 }).source.getPopularManga(1),
    ).rejects.toMatchObject({ code: 'CHALLENGE' });
  });
});
