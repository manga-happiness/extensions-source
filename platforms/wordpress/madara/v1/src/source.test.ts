import { describe, expect, it } from 'vitest';
import { createDefaultContext, SourceError } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, Manga, SourceManifest } from '@manga-happiness/extractor-sdk';
import archive from '../fixtures/archive.html?raw';
import chapterLogin from '../fixtures/chapter-login.html?raw';
import chapterPaged from '../fixtures/chapter-paged.html?raw';
import chapterPage from '../fixtures/chapter.html?raw';
import chaptersLocked from '../fixtures/chapters-locked.html?raw';
import chaptersMonthDay from '../fixtures/chapters-month-day.html?raw';
import chapters from '../fixtures/chapters.html?raw';
import detailsShortlink from '../fixtures/details-shortlink.html?raw';
import details from '../fixtures/details.html?raw';
import directory from '../fixtures/directory.html?raw';
import getChapters from '../fixtures/get-chapters.json?raw';
import { md5 } from './protector.js';
import { createMadaraSource } from './source.js';
import { withoutWordPressSize } from './thumbnails.js';
import type { MadaraOptions } from './source.js';

const manifest: SourceManifest = {
  id: 'en.madarafixture',
  name: 'Madara Fixture',
  language: 'en',
  version: '1.0.0',
  manifestVersion: 1,
  entrypoint: 'index.mjs',
  capabilities: {
    popular: true,
    latestUpdates: true,
    filters: true,
    dynamicFilters: true,
    preferences: false,
    browserVerification: false,
    imageUrlResolution: true,
    upstreamIdentity: 'offline',
  },
};
const NOW = Date.UTC(2025, 2, 10, 15, 30);
const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=UTF-8' } });
const image = () =>
  new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(0)]), { headers: { 'content-type': 'image/jpeg' } });

type Responder = (request: HttpRequest, url: URL) => Response | undefined;

function fixture(options: Partial<MadaraOptions> = {}, respond?: Responder) {
  const requests: HttpRequest[] = [];
  let now = NOW;
  const context = createDefaultContext({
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
        input.signal?.throwIfAborted();
        const url = new URL(input.url);
        const custom = respond?.(input, url);

        if (custom) return custom;
        if (url.pathname === '/wp-admin/admin-ajax.php') return html(archive);
        if (url.pathname === '/manga/first-fixture/' && !url.search) return html(details);
        if (url.pathname === '/manga/first-fixture/ajax/chapters/') return html(chapters);
        if (url.pathname === '/manga/') return html(directory);
        if (url.pathname === '/manga/first-fixture/chapter-3/') return html(chapterPage);
        if (url.hostname === 'cdn.madara.test') return image();

        throw new Error(`Unexpected controlled request: ${input.method ?? 'GET'} ${input.url}`);
      },
    },
  });
  const source = createMadaraSource(manifest, { baseUrl: 'https://madara.test', language: 'en', ...options })(context);

  return { source, requests, now: () => now };
}

const form = (request: HttpRequest) => new URLSearchParams(String(request.body));
const work = (extra: Partial<Manga> = {}): Manga => ({
  sourceId: manifest.id,
  id: 'first-fixture',
  title: 'First Fixture',
  url: 'https://madara.test/manga/first-fixture/',
  metadata: { slug: 'first-fixture' },
  ...extra,
});
const chapter = (extra: Partial<Chapter> = {}): Chapter => ({
  sourceId: manifest.id,
  id: 'chapter-3',
  mangaId: 'first-fixture',
  name: 'Chapter 3',
  url: 'https://madara.test/manga/first-fixture/chapter-3/',
  metadata: { mangaPath: '/manga/first-fixture/' },
  ...extra,
});
const failure = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );

  expect(error).toBeInstanceOf(SourceError);

  return error as SourceError;
};

describe('madara platform catalogue', () => {
  it('lists popular works through madara_load_more and keeps only cards with a post ID on the site', async () => {
    const { source, requests } = fixture();
    const result = await source.getPopularManga(1);

    expect(result).toEqual({
      page: 1,
      hasNextPage: false,
      items: [
        {
          sourceId: manifest.id,
          id: 'first-fixture',
          title: 'First Fixture',
          url: 'https://madara.test/manga/first-fixture/',
          metadata: { slug: 'first-fixture', postId: '101' },
          coverUrl: 'https://madara.test/wp-content/uploads/first-175x238.jpg',
        },
        {
          sourceId: manifest.id,
          id: 'second-fixture',
          title: 'Second & Fixture',
          url: 'https://madara.test/manga/second-fixture/',
          metadata: { slug: 'second-fixture', postId: '102' },
          coverUrl: 'https://madara.test/wp-content/uploads/second-175x238.jpg',
        },
      ],
    });
    const request = requests[0]!;
    const body = form(request);

    expect(request).toMatchObject({ url: 'https://madara.test/wp-admin/admin-ajax.php', method: 'POST' });
    expect(request.headers).toMatchObject({
      'X-Requested-With': 'XMLHttpRequest',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    });
    expect(Object.fromEntries(body)).toEqual({
      action: 'madara_load_more',
      page: '0',
      template: 'madara-core/content/content-archive',
      'vars[paged]': '1',
      'vars[template]': 'archive',
      'vars[posts_per_page]': '25',
      'vars[post_type]': 'wp-manga',
      'vars[post_status]': 'publish',
      'vars[manga_archives_item_layout]': 'big_thumbnail',
      'vars[meta_query][0][key]': '_wp_manga_chapter_type',
      'vars[meta_query][0][value]': 'manga',
      'vars[orderby]': 'meta_value_num',
      'vars[meta_key]': '_wp_manga_views',
      'vars[order]': 'DESC',
    });
  });

  it('sorts latest updates and reports a next page when the page is full', async () => {
    const { source, requests } = fixture({ pageSize: 2, filterNonMangaItems: false });
    const result = await source.getLatestUpdates(3);

    expect(result.hasNextPage).toBe(true);
    expect(form(requests[0]!).get('page')).toBe('2');
    expect(form(requests[0]!).get('vars[posts_per_page]')).toBe('2');
    expect(form(requests[0]!).get('vars[meta_key]')).toBe('_latest_update');
    expect(form(requests[0]!).has('vars[meta_query][0][key]')).toBe(false);
  });

  it('searches titles and alternative names, merging both pages', async () => {
    const { source, requests } = fixture({}, (request, url) =>
      url.pathname === '/wp-admin/admin-ajax.php' && form(request).has('vars[meta_query][alternative][key]')
        ? html(
            '<div class="c-tabs-item__content" data-post-id="200"><div class="post-title"><a href="/manga/alt-only/">Alt only</a></div></div>' +
              archive,
          )
        : undefined,
    );
    const result = await source.getSearchManga({ page: 1, query: '  fixture  ' });

    expect(result.items.map((item) => item.id)).toEqual(['first-fixture', 'second-fixture', 'alt-only']);
    expect(requests).toHaveLength(2);
    expect(form(requests[0]!).get('vars[s]')).toBe('fixture');
    expect(form(requests[1]!).has('vars[s]')).toBe(false);
    expect(form(requests[1]!).get('vars[meta_query][alternative][value]')).toBe('fixture');
    expect(form(requests[1]!).get('vars[meta_query][alternative][compare]')).toBe('LIKE');
  });

  it('turns filters into the upstream WP Manga query', async () => {
    const { source, requests } = fixture();

    await source.getSearchManga({
      page: 1,
      filters: {
        author: 'Ana',
        year: '2024',
        status: ['on-going', 'end'],
        orderBy: 'alphabet',
        adult: 'none',
        genreCondition: 'and',
        genres: ['action', 'fantasy'],
      },
    });
    const body = [...form(requests[0]!)].filter(([key]) => key.includes('query') || key.includes('order'));

    expect(requests).toHaveLength(1);
    expect(body).toEqual([
      ['vars[meta_query][0][key]', '_wp_manga_chapter_type'],
      ['vars[meta_query][0][value]', 'manga'],
      ['vars[tax_query][0][taxonomy]', 'wp-manga-author'],
      ['vars[tax_query][0][field]', 'name'],
      ['vars[tax_query][0][terms]', 'Ana'],
      ['vars[tax_query][1][taxonomy]', 'wp-manga-release'],
      ['vars[tax_query][1][field]', 'name'],
      ['vars[tax_query][1][terms]', '2024'],
      ['vars[meta_query][status][key]', '_wp_manga_status'],
      ['vars[meta_query][status][compare]', 'IN'],
      ['vars[meta_query][status][value][0]', 'on-going'],
      ['vars[meta_query][status][value][1]', 'end'],
      ['vars[orderby]', 'post_title'],
      ['vars[order]', 'ASC'],
      ['vars[meta_query][adult][relation]', 'OR'],
      ['vars[meta_query][adult][0][key]', 'manga_adult_content'],
      ['vars[meta_query][adult][0][compare]', 'NOT EXISTS'],
      ['vars[meta_query][adult][1][key]', 'manga_adult_content'],
      ['vars[meta_query][adult][1][value]', 'yes'],
      ['vars[meta_query][adult][1][compare]', 'NOT LIKE'],
      ['vars[tax_query][2][operator]', 'AND'],
      ['vars[tax_query][2][taxonomy]', 'wp-manga-genre'],
      ['vars[tax_query][2][field]', 'slug'],
      ['vars[tax_query][2][terms][0]', 'action'],
      ['vars[tax_query][2][terms][1]', 'fantasy'],
    ]);
  });

  it('asks for adult works by the value of their flag', async () => {
    const { source, requests } = fixture();

    await source.getSearchManga({ page: 1, filters: { adult: 'only' } });
    expect([...form(requests[0]!)].filter(([key]) => key.startsWith('vars[meta_query][adult]'))).toEqual([
      ['vars[meta_query][adult][key]', 'manga_adult_content'],
      ['vars[meta_query][adult][value]', 'yes'],
      ['vars[meta_query][adult][compare]', 'LIKE'],
    ]);
  });

  it('rejects invalid filters and refused AJAX answers with typed errors', async () => {
    const { source, requests } = fixture({}, (_, url) => (url.pathname === '/wp-admin/admin-ajax.php' ? html('0') : undefined));

    expect((await failure(source.getSearchManga({ page: 1, filters: { orderBy: 'random' } }))).code).toBe('INVALID_FILTER');
    expect((await failure(source.getSearchManga({ page: 1, filters: { genres: ['a/b'] } }))).code).toBe('INVALID_FILTER');
    expect((await failure(source.getSearchManga({ page: 1, filters: { unknown: '' } }))).code).toBe('INVALID_FILTER');
    expect(requests).toHaveLength(0);
    expect((await failure(source.getPopularManga(1))).code).toBe('INVALID_RESPONSE');
    expect((await failure(source.getPopularManga(0))).code).toBe('INVALID_ARGUMENT');
  });

  it('loads the genre filter from the archive page', async () => {
    const { source, requests } = fixture();
    const filters = await source.getFilters();

    expect(requests[0]?.url).toBe('https://madara.test/manga/');
    expect(filters.map((filter) => filter.id)).toEqual([
      'author',
      'artist',
      'year',
      'status',
      'orderBy',
      'adult',
      'genreCondition',
      'genres',
    ]);
    expect(filters.find((filter) => filter.id === 'status')).toMatchObject({
      choices: [
        { value: 'end', label: 'Completed' },
        { value: 'on-going', label: 'Ongoing' },
        { value: 'canceled', label: 'Canceled' },
        { value: 'on-hold', label: 'On Hold' },
        { value: 'upcoming', label: 'Upcoming' },
      ],
    });
    expect(filters.at(-1)).toMatchObject({
      type: 'multi-select',
      dynamic: true,
      choices: [
        { value: 'action', label: 'Action' },
        { value: 'fantasy', label: 'Fantasy' },
      ],
    });
    expect(createMadaraSource(manifest, { baseUrl: 'https://madara.test', language: 'pt-BR' })).toBeTypeOf('function');
  });
});

describe('madara platform details and chapters', () => {
  it('parses details and the inline chapter list of the work page', async () => {
    const { source, requests } = fixture();
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: true, fetchChapters: true });

    expect(requests.map((request) => request.url)).toEqual(['https://madara.test/manga/first-fixture/']);
    expect(update.manga).toEqual({
      sourceId: manifest.id,
      id: 'first-fixture',
      title: 'First Fixture',
      url: 'https://madara.test/manga/first-fixture/',
      metadata: { slug: 'first-fixture', postId: '101' },
      authors: ['Ana Example', 'Bruno Example'],
      artists: [],
      status: 'ongoing',
      genres: ['Action', 'Fantasy', 'Regression', 'Manhwa'],
      alternateTitles: ['Primeira Fixture'],
      description: 'First paragraph & more.\n\nSecond paragraph.',
      coverUrl: 'https://madara.test/wp-content/uploads/first-193x278.jpg',
    });
    expect(update.chapters).toEqual([
      {
        sourceId: manifest.id,
        id: 'chapter-3',
        mangaId: 'first-fixture',
        name: 'Chapter 3',
        url: 'https://madara.test/manga/first-fixture/chapter-3/',
        metadata: { mangaPath: '/manga/first-fixture/' },
        uploadedAt: new Date(NOW - 2 * 86_400_000).toISOString(),
      },
      {
        sourceId: manifest.id,
        id: 'chapter-2',
        mangaId: 'first-fixture',
        name: 'Chapter 2',
        url: 'https://madara.test/manga/first-fixture/chapter-2/',
        metadata: { mangaPath: '/manga/first-fixture/' },
        uploadedAt: '2024-01-05T00:00:00.000Z',
      },
      {
        sourceId: manifest.id,
        id: 'chapter-1',
        mangaId: 'first-fixture',
        name: 'Chapter 1',
        url: 'https://madara.test/manga/first-fixture/chapter-1/',
        metadata: { mangaPath: '/manga/first-fixture/' },
      },
    ]);
  });

  it('keeps the work and skips the network when nothing is requested', async () => {
    const { source, requests } = fixture();
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: false, chapters: [chapter()] });

    expect(update).toEqual({ manga: work(), chapters: [chapter()] });
    expect(requests).toHaveLength(0);
  });

  it('reads the AJAX chapter endpoint without the work page when only chapters are requested', async () => {
    const { source, requests } = fixture({ chapterMode: 'manga-ajax' });
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true });

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ url: 'https://madara.test/manga/first-fixture/ajax/chapters/', method: 'POST' });
    expect(requests[0]!.headers).toMatchObject({
      Referer: 'https://madara.test/manga/first-fixture/',
      'X-Requested-With': 'XMLHttpRequest',
    });
    expect(update.manga).toEqual(work());
    expect(update.chapters?.map((value) => [value.id, value.uploadedAt])).toEqual([
      ['chapter-101-s3-start', '2025-03-02T00:00:00.000Z'],
      ['chapter-100', '2025-02-28T00:00:00.000Z'],
    ]);

    const both = await source.getMangaUpdate({ manga: work(), fetchDetails: true, fetchChapters: true });

    expect(both.manga.title).toBe('First Fixture');
    expect(both.chapters).toHaveLength(2);
  });

  it('posts manga_get_chapters with the post ID of the work page in admin-ajax mode', async () => {
    const { source, requests } = fixture({ chapterMode: 'admin-ajax' }, (request, url) =>
      url.pathname === '/wp-admin/admin-ajax.php' && form(request).get('action') === 'manga_get_chapters' ? html(chapters) : undefined,
    );
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true });

    expect(requests.map((request) => request.url)).toEqual([
      'https://madara.test/manga/first-fixture/',
      'https://madara.test/wp-admin/admin-ajax.php',
    ]);
    expect(Object.fromEntries(form(requests[1]!))).toEqual({ action: 'manga_get_chapters', manga: '101' });
    expect(update.chapters).toHaveLength(2);

    await source.getMangaUpdate({
      manga: work({ metadata: { slug: 'first-fixture', postId: '101' } }),
      fetchDetails: false,
      fetchChapters: true,
    });
    expect(requests).toHaveLength(3);
  });

  it('pages the paginated chapter endpoint until a 404', async () => {
    const { source, requests } = fixture({ chapterMode: 'manga-ajax-paginated' }, (_, url) => {
      if (url.pathname !== '/manga/first-fixture/ajax/chapters/') return undefined;
      if (url.search === '?t=1') return html(chapters);
      if (url.search === '?t=2') {
        return html('<li class="wp-manga-chapter"><a href="https://madara.test/manga/first-fixture/chapter-99/">Chapter 99</a></li>');
      }

      return html('', 404);
    });
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true });

    expect(update.chapters?.map((value) => value.id)).toEqual(['chapter-101-s3-start', 'chapter-100', 'chapter-99']);
    expect(requests.map((request) => new URL(request.url).search)).toEqual(['?t=1', '?t=2', '?t=3']);
  });

  it('posts the chapter query in manga-ajax-query mode', async () => {
    const { source, requests } = fixture({ chapterMode: 'manga-ajax-query' }, (_, url) =>
      url.pathname === '/index.php' ? html(chapters) : undefined,
    );
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true });

    expect(Object.fromEntries(form(requests[0]!))).toEqual({ 'manga-core': 'first-fixture', manga_ajax: '1', maction: 'get_chapters' });
    expect(update.chapters).toHaveLength(2);
  });

  it('reports HTTP failures, pages without a title and foreign references as typed errors', async () => {
    const missing = fixture({}, () => html('<html><body>Not found</body></html>', 404));

    expect(await failure(missing.source.getMangaUpdate({ manga: work(), fetchDetails: true, fetchChapters: true }))).toMatchObject({
      code: 'HTTP_ERROR',
      details: { status: 404 },
    });

    const blank = fixture({}, () => html('<html><body><div class="post-title"><h1></h1></div></body></html>'));

    expect((await failure(blank.source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true }))).code).toBe(
      'INVALID_RESPONSE',
    );
    expect(
      (await failure(blank.source.getMangaUpdate({ manga: work({ sourceId: 'other' }), fetchDetails: true, fetchChapters: false }))).code,
    ).toBe('INVALID_ARGUMENT');
    expect(
      (await failure(blank.source.getMangaUpdate({ manga: work({ id: 'a/b' }), fetchDetails: true, fetchChapters: false }))).code,
    ).toBe('INVALID_ARGUMENT');
  });

  it('classifies a Cloudflare interstitial as a challenge', async () => {
    const { source } = fixture({}, () => html('<html><head><script>window._cf_chl_opt = {};</script></head></html>', 403));

    expect((await failure(source.getMangaUpdate({ manga: work(), fetchDetails: true, fetchChapters: false }))).code).toBe('CHALLENGE');
  });
});

describe('madara platform pages and images', () => {
  it('reads the list reader in page order with lazy attributes', async () => {
    const { source } = fixture();
    const pages = await source.getPageList(chapter());

    expect(pages.map((page) => page.imageUrl)).toEqual([
      'https://cdn.madara.test/first-fixture/3/01.jpg',
      'https://madara.test/wp-content/uploads/first-fixture/3/02.webp',
      'https://cdn.madara.test/first-fixture/3/03.png',
      'https://cdn.madara.test/first-fixture/3/04.png',
    ]);
    expect(pages[0]).toEqual({
      sourceId: manifest.id,
      id: 'chapter-3:0',
      chapterId: 'chapter-3',
      index: 0,
      url: 'https://madara.test/manga/first-fixture/chapter-3/',
      imageUrl: 'https://cdn.madara.test/first-fixture/3/01.jpg',
      metadata: {},
    });
  });

  it('switches a paged reader to ?style=list', async () => {
    const { source, requests } = fixture({}, (_, url) =>
      url.pathname === '/manga/first-fixture/chapter-3/' && !url.search ? html(chapterPaged) : undefined,
    );
    const pages = await source.getPageList(chapter());

    expect(requests.map((request) => request.url)).toEqual([
      'https://madara.test/manga/first-fixture/chapter-3/',
      'https://madara.test/manga/first-fixture/chapter-3/?style=list',
    ]);
    expect(pages).toHaveLength(4);
    expect(pages[0]!.url).toBe('https://madara.test/manga/first-fixture/chapter-3/?style=list');
  });

  it('rejects chapters without images and references that do not match their URL', async () => {
    const empty = fixture({}, () => html('<html><body><div class="reading-content"></div></body></html>'));

    expect((await failure(empty.source.getPageList(chapter()))).code).toBe('INVALID_RESPONSE');
    expect((await failure(empty.source.getPageList(chapter({ id: 'chapter-4' })))).code).toBe('INVALID_ARGUMENT');
    expect((await failure(empty.source.getPageList(chapter({ url: 'https://elsewhere.test/manga/first-fixture/chapter-3/' })))).code).toBe(
      'INVALID_ARGUMENT',
    );
  });

  it('decrypts the WP Manga chapter protector', async () => {
    const images = ['https://cdn.madara.test/protected/01.jpg', 'https://cdn.madara.test/protected/02.jpg'];
    const password = 'fixture-nonce';
    const salt = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
    const secret = new TextEncoder().encode(password);
    let material = new Uint8Array(0);
    let previous = new Uint8Array(0);

    while (material.length < 48) {
      previous = Uint8Array.from(md5(Uint8Array.from([...previous, ...secret, ...salt])));
      material = Uint8Array.from([...material, ...previous]);
    }

    const key = await crypto.subtle.importKey('raw', material.slice(0, 32), { name: 'AES-CBC' }, false, ['encrypt']);
    const plain = new TextEncoder().encode(JSON.stringify(JSON.stringify(images)));
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: material.slice(32, 48) }, key, plain));
    const data = JSON.stringify({
      ct: btoa(String.fromCharCode(...encrypted)),
      s: [...salt].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
    });
    const script = `var wpmangaprotectornonce='${password}';var chapter_data='${data.replaceAll('/', '\\/')}';`;
    const inline = fixture({}, () => html(`<html><body><script id="chapter-protector-data">${script}</script></body></html>`));
    const encoded = fixture({}, () =>
      html(`<html><body><script id="chapter-protector-data" src="data:text/javascript;base64,${btoa(script)}"></script></body></html>`),
    );

    expect((await inline.source.getPageList(chapter())).map((page) => page.imageUrl)).toEqual(images);
    expect((await encoded.source.getPageList(chapter())).map((page) => page.imageUrl)).toEqual(images);

    const broken = fixture({}, () => html(`<html><body><script id="chapter-protector-data">var chapter_data='{}';</script></body></html>`));

    expect((await failure(broken.source.getPageList(chapter()))).code).toBe('INVALID_RESPONSE');
  });

  it('acquires images with the chapter as referer and refuses HTML as an image', async () => {
    const { source, requests } = fixture({}, (_, url) =>
      url.pathname === '/blocked.jpg' ? html('<!doctype html><html><body>Blocked</body></html>') : undefined,
    );
    const [page] = await source.getPageList(chapter());
    const result = await source.getImage(page!);

    expect(result.contentType).toBe('image/jpeg');
    await result.cancel?.();
    expect(requests.at(-1)!.headers).toMatchObject({ Referer: 'https://madara.test/manga/first-fixture/chapter-3/' });
    expect(await source.getImageUrl(page!)).toBe('https://cdn.madara.test/first-fixture/3/01.jpg');
    expect((await failure(source.getImage({ ...page!, imageUrl: 'https://madara.test/blocked.jpg' }))).code).toBe('INVALID_IMAGE');
    expect((await failure(source.getImage({ ...page!, sourceId: 'other' }))).code).toBe('INVALID_ARGUMENT');
  });

  it('reads the image type of a generic content type from the file signature, as upstream ignores it', async () => {
    const octet = (bytes: number[]) => new Response(new Uint8Array(bytes), { headers: { 'content-type': 'application/octet-stream' } });
    const webp = [
      ...Array.from('RIFF', (char) => char.charCodeAt(0)),
      0x40,
      0x27,
      0x06,
      0x00,
      ...Array.from('WEBPVP8 ', (char) => char.charCodeAt(0)),
    ];
    const { source } = fixture({}, (_, url) => {
      if (url.pathname === '/octet.webp') return octet([...webp, ...new Array(40).fill(0)]);
      if (url.pathname === '/octet.html') {
        return octet(Array.from('<!doctype html><html><body>Blocked</body></html>', (char) => char.charCodeAt(0)));
      }

      if (url.pathname === '/octet.bin') return octet(new Array(40).fill(7));

      return undefined;
    });
    const [page] = await source.getPageList(chapter());
    const result = await source.getImage({ ...page!, imageUrl: 'https://cdn.madara.test/octet.webp' });
    const bytes = new Uint8Array(await new Response(result.body).arrayBuffer());

    expect(result.contentType).toBe('image/webp');
    expect(bytes.byteLength).toBe(webp.length + 40);
    expect([...bytes.subarray(0, webp.length)]).toEqual(webp);
    expect((await failure(source.getImage({ ...page!, imageUrl: 'https://cdn.madara.test/octet.html' }))).code).toBe('INVALID_IMAGE');
    expect((await failure(source.getImage({ ...page!, imageUrl: 'https://cdn.madara.test/octet.bin' }))).code).toBe('INVALID_IMAGE');
  });

  it('applies the configured rate limit and forwards cancellation', async () => {
    const { source, requests, now } = fixture({ requestsPerSecond: 2 });

    await source.getPopularManga(1);
    await source.getPopularManga(2);
    await source.getPopularManga(3);
    expect(now() - NOW).toBeGreaterThanOrEqual(500);

    const controller = new AbortController();

    controller.abort();
    await expect(source.getPageList(chapter(), { signal: controller.signal })).rejects.toThrow();
    expect(requests.filter((request) => request.signal === controller.signal).length).toBeLessThanOrEqual(1);
  });
});

describe('madara platform chapter loader', () => {
  it('delegates chapters to a source loader with the work page, helpers and path-preserving references', async () => {
    const seen: Array<{ postId: string | undefined; hasDocument: boolean; mangaPath: string }> = [];
    const { source, requests } = fixture(
      {
        chapterLoader: {
          needsDocument: true,
          async load(request) {
            seen.push({ postId: request.postId, hasDocument: Boolean(request.document), mangaPath: request.mangaPath });
            const body = await request.fetchText(
              { url: `${request.baseUrl}/custom`, method: 'POST', headers: request.xhrHeaders(request.mangaPath), body: 'x=1' },
              request.options,
            );

            return [
              request.chapter({ url: '/reader/first-fixture/chapter-9/', name: body, date: 'January 5, 2024', keepPath: true }),
              request.chapter({ url: 'https://madara.test/manga/first-fixture/chapter-8/', name: 'Chapter 8' }),
              request.chapter({ url: 'https://elsewhere.test/manga/first-fixture/chapter-7/', name: 'Foreign' }),
            ].filter((value): value is Chapter => value !== undefined);
          },
        },
      },
      (_, url) => (url.pathname === '/custom' ? html('Chapter 9') : undefined),
    );
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true });

    expect(seen).toEqual([{ postId: '101', hasDocument: true, mangaPath: '/manga/first-fixture/' }]);
    expect(requests[1]!.headers).toMatchObject({ Referer: 'https://madara.test/manga/first-fixture/' });
    expect(update.chapters).toEqual([
      {
        sourceId: manifest.id,
        id: 'chapter-9',
        mangaId: 'first-fixture',
        name: 'Chapter 9',
        url: 'https://madara.test/reader/first-fixture/chapter-9/',
        metadata: { mangaPath: '/manga/first-fixture/' },
        uploadedAt: '2024-01-05T00:00:00.000Z',
      },
      {
        sourceId: manifest.id,
        id: 'chapter-8',
        mangaId: 'first-fixture',
        name: 'Chapter 8',
        url: 'https://madara.test/manga/first-fixture/chapter-8/',
        metadata: { mangaPath: '/manga/first-fixture/' },
      },
    ]);
  });
});

const json = (body: string) => new Response(body, { headers: { 'content-type': 'application/json; charset=UTF-8' } });

describe('madara platform at the newer upstream revision', () => {
  it('skips locked premium chapters that link to # or javascript:', async () => {
    const { source } = fixture({ chapterMode: 'manga-ajax' }, (_, url) =>
      url.pathname === '/manga/first-fixture/ajax/chapters/' ? html(chaptersLocked) : undefined,
    );
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true });

    expect(update.chapters?.map((value) => [value.id, value.name])).toEqual([['chapter-3', 'Chapter 3']]);
  });

  it('reads the post ID from the p parameter of a relative shortlink and strips the title type suffix', async () => {
    const { source, requests } = fixture({ chapterMode: 'admin-ajax', titleHasTypeSuffix: true }, (request, url) => {
      if (url.pathname === '/manga/first-fixture/') return html(detailsShortlink);
      if (url.pathname === '/wp-admin/admin-ajax.php') return html(chapters);

      return undefined;
    });
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: true, fetchChapters: true });

    expect(Object.fromEntries(form(requests[1]!))).toEqual({ action: 'manga_get_chapters', manga: '303' });
    expect(update.manga).toMatchObject({ title: 'Shortlink Fixture', metadata: { slug: 'first-fixture', postId: '303' } });

    const plain = fixture({}, (_, url) => (url.pathname === '/manga/first-fixture/' ? html(detailsShortlink) : undefined));

    expect((await plain.source.getMangaUpdate({ manga: work(), fetchDetails: true, fetchChapters: false })).manga.title).toBe(
      'Shortlink Fixture >> MANHWA',
    );
  });

  it('reads the post ID from the reading navigation head and strips a bare type separator', async () => {
    const page = detailsShortlink
      .replace('<link rel="shortlink" href="/?post_type=wp-manga&amp;p=303" />', '')
      .replace('&gt;&gt; MANHWA', '&gt;&gt;')
      .replace('<body class="manga-page">', '<body class="manga-page"><div id="manga-reading-nav-head" data-id="404"></div>');
    const { source, requests } = fixture({ chapterMode: 'admin-ajax', titleHasTypeSuffix: true }, (request, url) => {
      if (url.pathname === '/manga/first-fixture/') return html(page);
      if (url.pathname === '/wp-admin/admin-ajax.php') return html(chapters);

      return undefined;
    });
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: true, fetchChapters: true });

    expect(Object.fromEntries(form(requests[1]!))).toEqual({ action: 'manga_get_chapters', manga: '404' });
    expect(update.manga).toMatchObject({ title: 'Shortlink Fixture', metadata: { slug: 'first-fixture', postId: '404' } });
  });

  it('posts wp-manga-get-chapters and parses the HTML of its JSON answer', async () => {
    const { source, requests } = fixture({ chapterMode: 'admin-ajax-get-chapters' }, (request, url) =>
      url.pathname === '/wp-admin/admin-ajax.php' && form(request).get('action') === 'wp-manga-get-chapters'
        ? json(getChapters)
        : undefined,
    );
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true });

    expect(requests.map((request) => request.url)).toEqual([
      'https://madara.test/manga/first-fixture/',
      'https://madara.test/wp-admin/admin-ajax.php',
    ]);
    expect(requests[1]).toMatchObject({ method: 'POST' });
    expect(requests[1]!.headers).toMatchObject({
      'X-Requested-With': 'XMLHttpRequest',
      Referer: 'https://madara.test/manga/first-fixture/',
    });
    expect(Object.fromEntries(form(requests[1]!))).toEqual({ action: 'wp-manga-get-chapters', manga_id: '101', offset: '0' });
    expect(update.chapters?.map((value) => [value.id, value.url, value.uploadedAt])).toEqual([
      ['chapter-2', 'https://madara.test/manga/first-fixture/chapter-2/', '2024-01-05T00:00:00.000Z'],
      ['chapter-1', 'https://madara.test/manga/first-fixture/chapter-1/', undefined],
    ]);

    // A known post ID skips the work page, as the other endpoints that need only the work path.
    await source.getMangaUpdate({
      manga: work({ metadata: { slug: 'first-fixture', postId: '101' } }),
      fetchDetails: false,
      fetchChapters: true,
    });
    expect(requests).toHaveLength(3);
  });

  it('fails wp-manga-get-chapters answers without HTML or JSON instead of returning no chapters', async () => {
    const manga = work({ metadata: { slug: 'first-fixture', postId: '101' } });
    const refused = fixture({ chapterMode: 'admin-ajax-get-chapters' }, (_, url) =>
      url.pathname === '/wp-admin/admin-ajax.php' ? json('{"success":false,"data":{"html":null,"message":"Invalid manga"}}') : undefined,
    );
    const broken = fixture({ chapterMode: 'admin-ajax-get-chapters' }, (_, url) =>
      url.pathname === '/wp-admin/admin-ajax.php' ? html('0') : undefined,
    );
    const garbage = fixture({ chapterMode: 'admin-ajax-get-chapters' }, (_, url) =>
      url.pathname === '/wp-admin/admin-ajax.php' ? html('<html>not json</html>') : undefined,
    );

    for (const { source } of [refused, broken, garbage]) {
      const error = await failure(source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true }));

      expect(error.code).toBe('INVALID_RESPONSE');
      expect(error.message).not.toContain('Invalid manga');
    }
  });

  it('uses the configured page parameter of the paginated chapter endpoint', async () => {
    const { source, requests } = fixture(
      { chapterMode: 'manga-ajax-paginated', chapterAjaxPaginatedParam: 'mdxr_chapter_page' },
      (_, url) => {
        if (url.pathname !== '/manga/first-fixture/ajax/chapters/') return undefined;

        return url.search === '?mdxr_chapter_page=1' ? html(chapters) : html('', 404);
      },
    );
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true });

    expect(update.chapters).toHaveLength(2);
    expect(requests.map((request) => new URL(request.url).search)).toEqual(['?mdxr_chapter_page=1', '?mdxr_chapter_page=2']);
  });

  it('places MM/dd chapter dates in years from the newest chapter down', async () => {
    const { source } = fixture({ chapterMode: 'manga-ajax', chapterDatesWithoutYear: true }, (_, url) =>
      url.pathname === '/manga/first-fixture/ajax/chapters/' ? html(chaptersMonthDay) : undefined,
    );
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true });

    expect(update.chapters?.map((value) => [value.id, value.uploadedAt])).toEqual([
      ['chapter-5', '2025-03-10T00:00:00.000Z'],
      ['chapter-4', '2025-03-02T00:00:00.000Z'],
      ['chapter-3', '2024-12-30T00:00:00.000Z'],
      ['chapter-2', '2024-02-28T00:00:00.000Z'],
      ['chapter-1', undefined],
    ]);

    const plain = fixture({ chapterMode: 'manga-ajax' }, (_, url) =>
      url.pathname === '/manga/first-fixture/ajax/chapters/' ? html(chaptersMonthDay) : undefined,
    );
    const dates = (await plain.source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true })).chapters?.map(
      (value) => value.uploadedAt,
    );

    expect(dates).toEqual(['2025-03-10T12:30:00.000Z', undefined, undefined, undefined, undefined]);
  });

  it('rewrites archive and details covers through processThumbnail', async () => {
    const seen: Array<[string, boolean]> = [];
    const processThumbnail = (url: string, fromSearch: boolean) => {
      seen.push([url, fromSearch]);

      return withoutWordPressSize(url);
    };
    const { source } = fixture({ processThumbnail });
    const popular = await source.getPopularManga(1);
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: true, fetchChapters: false });

    expect(popular.items.map((item) => item.coverUrl)).toEqual([
      'https://madara.test/wp-content/uploads/first.jpg',
      'https://madara.test/wp-content/uploads/second.jpg',
    ]);
    expect(update.manga.coverUrl).toBe('https://madara.test/wp-content/uploads/first.jpg');
    expect(seen.map(([, fromSearch]) => fromSearch)).toEqual([true, true, false]);
    expect(withoutWordPressSize('https://madara.test/a-1x2/cover-175x238.webp')).toBe('https://madara.test/a-1x2/cover.webp');
    expect(withoutWordPressSize('https://madara.test/cover-175x238.jpg?ver=2')).toBe('https://madara.test/cover-175x238.jpg?ver=2');
  });

  it('reports the login notice of a chapter as an unsupported login instead of an empty page list', async () => {
    const { source } = fixture({}, (_, url) => (url.pathname === '/manga/first-fixture/chapter-3/' ? html(chapterLogin) : undefined));

    expect(await failure(source.getPageList(chapter()))).toMatchObject({
      code: 'UNSUPPORTED_CAPABILITY',
      details: { url: 'https://madara.test/manga/first-fixture/chapter-3/', reason: 'login_required' },
    });
  });
});
