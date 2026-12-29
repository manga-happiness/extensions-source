// SPDX-License-Identifier: Apache-2.0
// Tests of the port of Keiyoushi extensions-source, lib-multisrc/iken, 8ca05b73ada878e8619bd9ed342171bffda107f4; Keiyoushi/Tachiyomi contributors.
// Changes: deterministic synthetic fixtures through an injected transport; no network.
import { describe, expect, it } from 'vitest';
import { createDefaultContext, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { HttpRequest, JsonValue, Manga, SourceManifest } from '@manga-happiness/extractor-sdk';
import chapterFixture from '../fixtures/chapter.json' with { type: 'json' };
import chapterPage from '../fixtures/chapter-page.html?raw';
import chapterLocked from '../fixtures/chapter-locked.json' with { type: 'json' };
import chapters from '../fixtures/chapters.json' with { type: 'json' };
import genres from '../fixtures/genres.json' with { type: 'json' };
import post from '../fixtures/post.json' with { type: 'json' };
import posts from '../fixtures/posts.json' with { type: 'json' };
import query from '../fixtures/query.json' with { type: 'json' };
import queryLast from '../fixtures/query-last.json' with { type: 'json' };
import queryNovels from '../fixtures/query-novels-only.json' with { type: 'json' };
import { createIkenSource, SHOW_LOCKED_CHAPTERS } from './index.js';

const SITE = 'https://example.test';
const manifest: SourceManifest = {
  id: 'en.ikentest',
  name: 'Iken Test',
  language: 'en',
  version: '1.0.0',
  manifestVersion: 1,
  entrypoint: 'index.mjs',
  capabilities: {
    popular: true,
    latestUpdates: true,
    filters: true,
    dynamicFilters: true,
    preferences: true,
    browserVerification: false,
    imageUrlResolution: true,
    upstreamIdentity: 'offline',
  },
};
const manga: Manga = {
  sourceId: manifest.id,
  id: '101',
  title: 'Synthetic Comic',
  url: `${SITE}/series/synthetic-comic`,
  metadata: { id: '101', slug: 'synthetic-comic' },
};
const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);

interface Setup {
  hideNovels?: boolean;
  sortPagesByFilename?: boolean;
  chapterPagesFromHtml?: boolean;
  site?: Record<string, () => Response>;
  preferences?: Record<string, JsonValue>;
  routes?: Record<string, () => Response>;
}

function fixture(setup: Setup = {}) {
  const requests: HttpRequest[] = [];
  const routes: Record<string, () => Response> = {
    '/api/posts': () => Response.json(posts),
    '/api/genres': () => Response.json(genres),
    '/api/post': () => Response.json(post),
    '/api/chapters': () => Response.json(chapters),
    '/api/chapter': () => Response.json(chapterFixture),
    ...setup.routes,
  };
  const source = createIkenSource({
    manifest,
    baseUrl: SITE,
    ...(setup.hideNovels ? { hideNovelsListedAsComics: true } : {}),
    ...(setup.sortPagesByFilename ? { sortPagesByFilename: true } : {}),
    ...(setup.chapterPagesFromHtml ? { chapterPagesFromHtml: true } : {}),
  })(
    createDefaultContext({
      preferences: setup.preferences ?? {},
      http: {
        async request(input) {
          requests.push(input);
          const url = new URL(input.url);

          if (url.hostname === 'cdn.example.test') return new Response(png, { headers: { 'content-type': 'image/png' } });

          if (url.hostname === 'example.test') {
            const page = setup.site?.[url.pathname];

            if (!page) throw new Error('Unexpected controlled request');

            return page();
          }

          if (url.hostname !== 'api.example.test') throw new Error('Unexpected controlled host');

          if (url.pathname === '/api/query') {
            const page = url.searchParams.get('page');

            return Response.json(page === '1' ? query : page === '2' ? queryNovels : queryLast);
          }

          const route = routes[url.pathname];

          if (!route) throw new Error('Unexpected controlled request');

          return route();
        },
      },
    }),
  );

  return { source, requests, url: (index: number) => new URL(requests[index]!.url) };
}

describe('Iken catalog', () => {
  it('lists popular and latest through api/query with only the sort key, hiding novels', async () => {
    const { source, url } = fixture();
    const popular = await source.getPopularManga(1);

    expect([...url(0).searchParams]).toEqual([
      ['perPage', '18'],
      ['searchTerm', ''],
      ['orderBy', 'totalViews'],
      ['page', '1'],
    ]);
    expect(popular.hasNextPage).toBe(true);
    expect(popular.items.map((item) => item.id)).toEqual(['101', '502']);
    expect(popular.items[0]).toEqual({
      sourceId: manifest.id,
      id: '101',
      title: 'Synthetic Comic',
      url: `${SITE}/series/synthetic-comic`,
      metadata: { id: '101', slug: 'synthetic-comic' },
      genres: ['Manhwa', 'Action'],
      status: 'ongoing',
      coverUrl: 'https://cdn.example.test/covers/101.webp',
      authors: ['Author A'],
      alternateTitles: ['Comic Alt', '合成漫画', 'Fate/Comic'],
      description: 'First line. Second & last line.',
    });

    await source.getLatestUpdates(1);
    expect(url(1).searchParams.get('orderBy')).toBe('lastChapterAddedAt');
  });

  it('hides novels listed as comics and skips server pages holding only novels', async () => {
    const { source, url, requests } = fixture({ hideNovels: true });
    const first = await source.getSearchManga({ page: 1, query: '  comic ' });

    expect(first.items.map((item) => item.id)).toEqual(['101']);
    expect(url(0).searchParams.get('searchTerm')).toBe('comic');
    expect(requests.filter((request) => new URL(request.url).pathname === '/api/posts')).toHaveLength(1);

    const second = await source.getSearchManga({ page: 2, query: 'comic' });

    expect(second).toMatchObject({ page: 2, hasNextPage: false });
    expect(second.items.map((item) => item.id)).toEqual(['102']);
    expect(second.items[0]).toMatchObject({ genres: ['Manga'], status: 'cancelled' });
    const pages = requests
      .filter((request) => new URL(request.url).pathname === '/api/query')
      .map((request) => new URL(request.url).searchParams.get('page'));

    expect(pages).toEqual(['1', '2', '3']);
    // The novel ID list is cached for an hour.
    expect(requests.filter((request) => new URL(request.url).pathname === '/api/posts')).toHaveLength(1);
  });

  it('builds search parameters from filters in the upstream order and loads genres dynamically', async () => {
    const { source, url } = fixture();
    const filters = await source.getFilters();

    expect(filters.map((filter) => [filter.id, filter.type])).toEqual([
      ['status', 'select'],
      ['type', 'select'],
      ['sort', 'sort'],
      ['genres', 'multi-select'],
    ]);
    expect(filters[3]?.choices).toEqual([
      { value: '1', label: 'Action' },
      { value: '7', label: 'Fantasy' },
    ]);

    await source.getSearchManga({
      page: 1,
      query: 'x',
      filters: { status: 'ONGOING', sort: { key: 'postTitle', direction: 'asc' }, genres: ['1', '7'] },
    });
    expect([...url(1).searchParams]).toEqual([
      ['perPage', '18'],
      ['searchTerm', 'x'],
      ['seriesStatus', 'ONGOING'],
      ['seriesType', ''],
      ['orderBy', 'postTitle'],
      ['orderDirection', 'asc'],
      ['genreIds', '1,7'],
      ['page', '1'],
    ]);

    await expect(source.getSearchManga({ page: 1, filters: { status: 'NOPE' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 1, filters: { genres: ['x'] } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 0 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it('reports HTTP failures, challenges and changed responses as typed errors', async () => {
    const failing = fixture({ routes: { '/api/genres': () => new Response('nope', { status: 500 }) } }).source;

    await expect(failing.getFilters()).rejects.toMatchObject({ code: 'HTTP_ERROR' });
    const challenged = fixture({
      routes: { '/api/genres': () => new Response('<html>Just a moment... challenge-platform</html>', { status: 403 }) },
    }).source;

    await expect(challenged.getFilters()).rejects.toMatchObject({ code: 'CHALLENGE' });
    const changed = fixture({ routes: { '/api/genres': () => Response.json({ genres: [] }) } }).source;

    await expect(changed.getFilters()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('honors cancellation', async () => {
    const { source } = fixture();
    const controller = new AbortController();

    controller.abort();
    await expect(source.getPopularManga(1, { signal: controller.signal })).rejects.toThrow();
  });
});

describe('Iken details and chapters', () => {
  it('reads details and falls back to api/chapters when the post embeds fewer chapters, hiding locked ones', async () => {
    const { source, url } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true });

    expect(url(0).pathname).toBe('/api/post');
    expect(url(0).searchParams.get('postSlug')).toBe('synthetic-comic');
    expect(url(1).pathname).toBe('/api/chapters');
    expect(url(1).searchParams.get('postId')).toBe('101');
    expect(result.manga).toMatchObject({
      id: '101',
      genres: ['Manga', 'Fantasy'],
      status: 'completed',
      authors: ['Author A'],
      artists: ['Artist B'],
      description: 'Line one Line two',
    });
    expect(result.chapters?.map((chapter) => chapter.id)).toEqual(['9003', '9002', '9001']);
    expect(result.chapters?.[0]).toEqual({
      sourceId: manifest.id,
      id: '9003',
      mangaId: '101',
      name: 'Chapter 3 - The Third',
      number: '3',
      url: `${SITE}/series/synthetic-comic/chapter-3`,
      metadata: { id: '9003', seriesSlug: 'synthetic-comic', slug: 'chapter-3' },
      uploadedAt: '2026-11-21T10:30:00.000Z',
      thumbnailUrl: 'https://cdn.iken.test/chapters/9003.webp',
    });
    // An empty `featuredImage` is no thumbnail, as upstream `takeUnless { it.isEmpty() }`; a missing one neither.
    expect(result.chapters?.[1]?.thumbnailUrl).toBeUndefined();
    expect(result.chapters?.[2]?.thumbnailUrl).toBeUndefined();
    expect(result.chapters?.[2]?.uploadedAt).toBeUndefined();
    expect(parseChapter(serializeChapter(result.chapters![0]!))).toEqual(result.chapters?.[0]);
  });

  it('shows locked chapters flagged when the preference asks for them', async () => {
    const { source } = fixture({ preferences: { [SHOW_LOCKED_CHAPTERS]: true } });
    const result = await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true });

    expect(result.manga).toBe(manga);
    expect(result.chapters?.[0]).toMatchObject({
      id: '9004',
      name: '🔒 Chapter 3.5 - Paid extra',
      number: '3.5',
      metadata: { locked: true },
    });
    expect(await source.getPreferences()).toEqual([
      { id: SHOW_LOCKED_CHAPTERS, label: 'Show inaccessible chapters', type: 'boolean', defaultValue: false },
    ]);
  });

  it('honors update flags and refuses novels, foreign references and reassigned slugs', async () => {
    const { source, requests } = fixture();

    expect(await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: false })).toEqual({ manga });
    expect(requests).toHaveLength(0);
    const onlyDetails = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false });

    expect(onlyDetails.chapters).toBeUndefined();
    expect(requests).toHaveLength(1);
    await expect(
      source.getMangaUpdate({ manga: { ...manga, sourceId: 'other' }, fetchDetails: true, fetchChapters: true }),
    ).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    await expect(source.getMangaUpdate({ manga: { ...manga, id: '999' }, fetchDetails: true, fetchChapters: false })).rejects.toMatchObject(
      {
        code: 'IDENTITY_CONFLICT',
      },
    );
    const novel = fixture({ routes: { '/api/post': () => Response.json({ post: { ...post.post, seriesType: 'NOVEL' } }) } }).source;

    await expect(novel.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true })).rejects.toMatchObject({
      code: 'UNSUPPORTED_CAPABILITY',
    });
  });
});

describe('Iken pages and images', () => {
  const chapter = {
    sourceId: manifest.id,
    id: '9003',
    mangaId: '101',
    name: 'Chapter 3',
    url: `${SITE}/series/synthetic-comic/chapter-3`,
    metadata: { id: '9003', seriesSlug: 'synthetic-comic', slug: 'chapter-3' },
  };

  it('orders pages by `order`, escapes spaces and streams images with the site Referer', async () => {
    const { source, requests, url } = fixture();
    const pages = await source.getPageList(chapter);

    expect(url(0).searchParams.get('chapterId')).toBe('9003');
    expect(pages.map((page) => page.imageUrl)).toEqual([
      'https://cdn.example.test/101/9003/page%2010.webp',
      'https://cdn.example.test/101/9003/page%2002.webp',
      'https://cdn.example.test/101/9003/page%2001.webp',
    ]);
    expect(pages.map((page) => page.index)).toEqual([0, 1, 2]);
    expect(await source.getImageUrl(pages[1]!)).toBe(pages[1]!.imageUrl);
    const image = await source.getImage(pages[0]!);

    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)?.headers?.Referer).toBe(`${SITE}/`);
  });

  it('orders pages by file name number when configured', async () => {
    const pages = await fixture({ sortPagesByFilename: true }).source.getPageList(chapter);

    expect(pages.map((page) => page.imageUrl?.split('/').at(-1))).toEqual(['page%2001.webp', 'page%2002.webp', 'page%2010.webp']);
  });

  it('refuses locked chapters and empty page lists without inventing pages', async () => {
    const locked = fixture({ routes: { '/api/chapter': () => Response.json(chapterLocked) } }).source;

    await expect(locked.getPageList(chapter)).rejects.toMatchObject({ code: 'UNSUPPORTED_CAPABILITY', details: { locked: 'coins' } });
    const empty = fixture({ routes: { '/api/chapter': () => Response.json({ chapter: { images: [] } }) } }).source;

    await expect(empty.getPageList(chapter)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(empty.getPageList({ ...chapter, id: 'chapter-3' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it('reads pages from the API by default, never from the chapter HTML', async () => {
    const { source, requests } = fixture({ site: { '/series/synthetic-comic/chapter-3': () => html(chapterPage) } });

    expect(await source.getPageList(chapter)).toHaveLength(3);
    expect(requests.map((request) => new URL(request.url).href)).toEqual([`https://api.example.test/api/chapter?chapterId=9003`]);
  });

  it('reads pages from the chapter HTML when configured, in document order with resolved URLs', async () => {
    const { source, requests } = fixture({
      chapterPagesFromHtml: true,
      site: { '/series/synthetic-comic/chapter-3': () => html(chapterPage) },
    });
    const pages = await source.getPageList(chapter);

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ url: `${SITE}/series/synthetic-comic/chapter-3`, destination: 'document' });
    expect(pages.map((page) => [page.id, page.index, page.imageUrl])).toEqual([
      ['9003:0', 0, 'https://cdn.example.test/101/9003/page%2001.webp'],
      ['9003:1', 1, `${SITE}/storage/101/9003/page%2002.webp`],
      ['9003:2', 2, 'https://cdn.example.test/101/9003/page%2003.webp'],
    ]);
    const image = await source.getImage(pages[0]!);

    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
  });

  it('builds the chapter HTML address from the chapter URL when metadata lacks the slugs', async () => {
    const { source, requests } = fixture({
      chapterPagesFromHtml: true,
      site: { '/series/synthetic-comic/chapter-3': () => html(chapterPage) },
    });

    expect(await source.getPageList({ ...chapter, metadata: {} })).toHaveLength(3);
    expect(requests[0]?.url).toBe(`${SITE}/series/synthetic-comic/chapter-3`);
    await expect(source.getPageList({ ...chapter, url: 'https://elsewhere.test/x', metadata: {} })).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
  });

  it('fails chapter HTML without reader images, with broken images or with HTTP errors, never with an empty list', async () => {
    const empty = fixture({
      chapterPagesFromHtml: true,
      site: { '/series/synthetic-comic/chapter-3': () => html('<html><body><img src="/logo.webp" /></body></html>') },
    }).source;

    await expect(empty.getPageList(chapter)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    const broken = fixture({
      chapterPagesFromHtml: true,
      site: { '/series/synthetic-comic/chapter-3': () => html('<div class="comic-images-wrapper"><img alt="lazy" /></div>') },
    }).source;

    await expect(broken.getPageList(chapter)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    const missing = fixture({
      chapterPagesFromHtml: true,
      site: { '/series/synthetic-comic/chapter-3': () => new Response('Not found', { status: 404 }) },
    }).source;

    await expect(missing.getPageList(chapter)).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 404 } });
  });

  it('never treats challenge HTML as an image', async () => {
    const { source } = fixture();
    const pages = await source.getPageList(chapter);
    const challenged = createIkenSource({ manifest, baseUrl: SITE })(
      createDefaultContext({
        http: {
          request: async () =>
            new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', {
              headers: { 'content-type': 'image/jpeg' },
            }),
        },
      }),
    );

    await expect(challenged.getImage(pages[0]!)).rejects.toMatchObject({ code: 'CHALLENGE' });
  });
});
