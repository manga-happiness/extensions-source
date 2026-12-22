// SPDX-License-Identifier: Apache-2.0
// Tests of the port of Keiyoushi extensions-source, src/en/vortexscans and lib-multisrc/iken, 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa.
import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import chapterPage from '../fixtures/chapter.html?raw';
import post from '../fixtures/post.json' with { type: 'json' };
import posts from '../fixtures/posts.json' with { type: 'json' };
import query from '../fixtures/query.json' with { type: 'json' };
import { createSource } from './index.js';
import { manifest } from './manifest.js';

const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);
const routes: Record<string, unknown> = { '/api/query': query, '/api/posts': posts, '/api/post': post };

function fixture() {
  const requests: HttpRequest[] = [];
  const source = createSource(
    createDefaultContext({
      http: {
        async request(input) {
          requests.push(input);
          const url = new URL(input.url);

          if (url.hostname === 'storage.example.test') return new Response(png, { headers: { 'content-type': 'image/png' } });

          if (url.href === 'https://vortexscans.org/series/tog-urek-mazino/chapter-28') {
            return new Response(chapterPage, { headers: { 'content-type': 'text/html; charset=utf-8' } });
          }

          if (url.hostname !== 'api.vortexscans.org' || !(url.pathname in routes)) throw new Error('Unexpected controlled request');

          return Response.json(routes[url.pathname]);
        },
      },
    }),
  );

  return { source, requests };
}

describe('Vortex Scans', () => {
  it('searches the Iken API and hides novels listed as comics', async () => {
    const { source, requests } = fixture();
    const result = await source.getSearchManga({ page: 1, query: 'tower' });

    expect(new URL(requests[0]!.url).origin).toBe('https://api.vortexscans.org');
    expect(requests.map((request) => new URL(request.url).pathname)).toEqual(['/api/query', '/api/posts']);
    expect(result).toMatchObject({ page: 1, hasNextPage: false });
    expect(result.items.map((item) => [item.id, item.url])).toEqual([['352', 'https://vortexscans.org/series/tog-urek-mazino']]);
    expect(requests[0]?.headers?.Referer).toBe('https://vortexscans.org/');
  });

  it('reads details, unlocked chapters, pages from the chapter HTML and images', async () => {
    const { source, requests } = fixture();
    const manga: Manga = {
      sourceId: manifest.id,
      id: '352',
      title: 'Synthetic Tower Side Story',
      url: 'https://vortexscans.org/series/tog-urek-mazino',
      metadata: { id: '352', slug: 'tog-urek-mazino' },
    };
    const update = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true });

    expect(update.manga).toMatchObject({ id: '352', genres: ['Manhwa', 'Fantasy'], status: 'ongoing' });
    expect(update.chapters?.map((value) => [value.id, value.name, value.url])).toEqual([
      ['21853', 'Chapter 28', 'https://vortexscans.org/series/tog-urek-mazino/chapter-28'],
      ['21760', 'Chapter 27 - Synthetic title', 'https://vortexscans.org/series/tog-urek-mazino/chapter-27'],
    ]);

    const pages = await source.getPageList(update.chapters![0]!);

    // The pages API answers 401 on this site, so the reader images come from the chapter page instead.
    expect(requests.some((request) => new URL(request.url).pathname === '/api/chapter')).toBe(false);
    expect(requests.at(-1)).toMatchObject({ url: 'https://vortexscans.org/series/tog-urek-mazino/chapter-28', destination: 'document' });
    expect(pages.map((page) => page.imageUrl?.split('/').at(-1))).toEqual(['01.webp', '02.webp']);
    const image = await source.getImage(pages[0]!);

    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)?.headers?.Referer).toBe('https://vortexscans.org/');
  });
});
