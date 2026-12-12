import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import key from '../fixtures/key.json' with { type: 'json' };
import urls from '../fixtures/urls.json' with { type: 'json' };
import catalog from '../fixtures/catalog.html?raw';
import latest from '../fixtures/latest.html?raw';
import work from '../fixtures/work.html?raw';
import chapterRsc from '../fixtures/chapter.rsc?raw';
import { createSource } from './index.js';

const SITE = 'https://mugiwarasoficial.org';
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);

function fixture() {
  let now = 0;
  const requests: HttpRequest[] = [];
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
          const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });

          if (url.hostname === 'cdn.example.test') return new Response(png, { headers: { 'content-type': 'image/png' } });
          if (url.origin !== SITE) throw new Error('Unexpected controlled request');
          if (url.pathname === '/catalogo') return html(catalog);
          if (url.pathname === '/novidades') return html(latest);
          if (url.pathname === '/manga/obra-sintetica') return html(work);
          if (url.pathname === '/manga/obra-sintetica/12.5') {
            return new Response(chapterRsc, { headers: { 'content-type': 'text/x-component' } });
          }

          if (url.pathname === '/api/atfield/key') return Response.json(key);

          return new Response('Not found', { status: 404 });
        },
      },
    }),
  );

  return { source, requests };
}

describe('Mugiwaras Oficial on the Aurora platform', () => {
  it('declares the capabilities the platform implements', () => {
    const { source } = fixture();

    expect(source.manifest.capabilities).toEqual({
      popular: true,
      latestUpdates: true,
      filters: false,
      dynamicFilters: false,
      preferences: false,
      browserVerification: false,
      imageUrlResolution: true,
      upstreamIdentity: 'offline',
    });
  });

  it('browses, searches and reads a work of the site', async () => {
    const { source, requests } = fixture();

    expect((await source.getPopularManga(1)).items.map((manga) => manga.url)).toEqual([
      `${SITE}/manga/obra-sintetica`,
      `${SITE}/manhwa/outra-historia`,
    ]);
    expect((await source.getLatestUpdates(1)).items[0]).toMatchObject({ id: 'terceira-obra', url: `${SITE}/manhua/terceira-obra` });
    const [manga] = (await source.getSearchManga({ page: 1, query: 'sintética' })).items;

    expect(manga).toMatchObject({ sourceId: 'pt.mugiwarasoficial', id: 'obra-sintetica' });
    const update = await source.getMangaUpdate({ manga: manga!, fetchDetails: true, fetchChapters: true });

    expect(update.manga).toMatchObject({ title: 'Obra Sintética', authors: ['Autora Fictícia'], genres: ['Ação', 'Aventura'] });
    expect(update.chapters?.map((chapter) => [chapter.id, chapter.number, chapter.url])).toEqual([
      ['cap-0b5f', '12.5', `${SITE}/manga/obra-sintetica/12.5`],
      ['cap-0b4e', '12', `${SITE}/manga/obra-sintetica/12`],
      ['cap-0a01', '1', `${SITE}/manga/obra-sintetica/1`],
    ]);
    const pages = await source.getPageList(update.chapters![0]!);

    expect(pages.map((page) => page.imageUrl)).toEqual(urls);
    const image = await source.getImage(pages[1]!);

    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)?.headers?.Referer).toBe(`${SITE}/`);
  });
});
