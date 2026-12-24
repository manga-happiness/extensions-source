import { describe, expect, it } from 'vitest';
import { createDefaultContext, SourceError } from '@manga-happiness/extractor-sdk';
import type {
  BrowserCapability,
  BrowserPage,
  BrowserRequest,
  BrowserResponseObservation,
  HttpRequest,
  JsonValue,
  Manga,
} from '@manga-happiness/extractor-sdk';
import titles from '../fixtures/titles.json' with { type: 'json' };
import tags from '../fixtures/tags.json' with { type: 'json' };
import details from '../fixtures/details.json' with { type: 'json' };
import detailsWithoutLinks from '../fixtures/details-without-links.json' with { type: 'json' };
import chaptersFirst from '../fixtures/chapters-page1.json' with { type: 'json' };
import chaptersSecond from '../fixtures/chapters-page2.json' with { type: 'json' };
import volumes from '../fixtures/volumes.json' with { type: 'json' };
import pages from '../fixtures/pages.json' with { type: 'json' };
import captcha from '../fixtures/captcha.json' with { type: 'json' };
import keyRetired from '../fixtures/key-retired.json' with { type: 'json' };
import { sources } from './index.js';
import { PINNED_KEYS, signVrf } from './vrf.js';
import type { SiteKeys } from './vrf.js';

const SITE = 'https://mangafire.to';

type Route = (url: URL) => Response | undefined;

interface Harness {
  id?: string;
  preferences?: Record<string, JsonValue>;
  route: Route;
  browser?: BrowserCapability;
  onSleep?: () => void;
  /** Answer successful API responses as the site does: `x-enc: 1`, AES-GCM over raw deflate. */
  encrypt?: boolean;
  /** Keys requests may be signed with, told apart by their `vrf` prefix; the pinned keys by default. */
  keys?: SiteKeys[];
}

const DATA_KEY = 'b60ceae8b003f9d2e44e28cd96bc90b041c675b05a2062bbad46032ee2783ec7';

async function encrypted(response: Response): Promise<Response> {
  const compressed = new Uint8Array(await new Response(response.body!.pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  const keyBytes = Uint8Array.from(DATA_KEY.match(/../g)!, (pair) => parseInt(pair, 16));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, compressed));
  const body = new Uint8Array(iv.length + sealed.length);

  body.set(iv);
  body.set(sealed, iv.length);

  return new Response(body, { status: response.status, headers: { 'content-type': 'application/octet-stream', 'x-enc': '1' } });
}

/** Every API request carries the vrf of its own encoded path and query, for the period the vrf names. */
async function expectSigned(raw: string, keys: SiteKeys[] = [PINNED_KEYS]) {
  const at = raw.search(/[?&]vrf=/);

  expect(at).toBeGreaterThan(0);
  const target = raw.slice(new URL(raw).origin.length, at);
  const vrf = decodeURIComponent(raw.slice(at + '?vrf='.length));
  const [, prefix, period] = /^([A-Za-z0-9]+)\.([0-9a-z]+)\./.exec(vrf) ?? [];
  const used = keys.find((candidate) => candidate.prefix === prefix);

  expect(period).toBeDefined();
  expect(used).toBeDefined();
  expect(vrf).toBe(await signVrf(target, parseInt(period!, 36) * 600000, used));
}

function harness({ id = 'en.mangafire', preferences = {}, route, browser, onSleep, encrypt = false, keys }: Harness) {
  const requests: HttpRequest[] = [];
  let now = 0;
  const context = createDefaultContext({
    preferences,
    clock: {
      now: () => now,
      async sleep(ms, signal) {
        signal?.throwIfAborted();
        now += ms;
        onSleep?.();
      },
    },
    http: {
      async request(input) {
        requests.push(input);
        const url = new URL(input.url);

        if (url.pathname.startsWith('/api/')) {
          await expectSigned(input.url, keys);
          expect(input.headers?.Accept).toBe('application/json');
        }

        const response = route(url);

        if (!response) throw new Error(`Unexpected controlled request: ${input.url}`);

        return encrypt && response.ok && url.pathname.startsWith('/api/') ? encrypted(response) : response;
      },
    },
    ...(browser ? { browser } : {}),
  });

  return { source: sources[id]!.createSource(context), requests };
}

const params = (request: HttpRequest | undefined) => [...new URL(request!.url).searchParams].filter(([key]) => key !== 'vrf');

const work = (overrides: Partial<Manga> = {}): Manga => ({
  sourceId: 'en.mangafire',
  id: 'abc12',
  title: 'Synthetic Title',
  url: `${SITE}/title/abc12-synthetic-title`,
  metadata: { hid: 'abc12', slug: 'synthetic-title' },
  ...overrides,
});

describe('MangaFire catalogue port', () => {
  it('lists popular and latest works in the source language with preferred content ratings', async () => {
    const { source, requests } = harness({
      id: 'es-419.mangafire',
      preferences: { contentRatingSafe: true, contentRatingErotica: true },
      encrypt: true,
      route: (url) => (url.pathname === '/api/v2/titles' ? Response.json(titles) : undefined),
    });
    const popular = await source.getPopularManga(2);

    await source.getLatestUpdates(1);

    expect(popular).toEqual({
      page: 2,
      hasNextPage: true,
      items: [
        {
          sourceId: 'es-419.mangafire',
          id: 'abc12',
          title: 'Synthetic Title',
          url: `${SITE}/title/abc12-synthetic-title`,
          metadata: { hid: 'abc12', slug: 'synthetic-title' },
          coverUrl: 'https://static.mangafire.test/abc12-medium.jpg',
        },
        {
          sourceId: 'es-419.mangafire',
          id: 'def34',
          title: 'Second Synthetic Work',
          url: `${SITE}/title/def34`,
          metadata: { hid: 'def34' },
        },
      ],
    });
    expect(params(requests[0])).toEqual([
      ['order[views_30d]', 'desc'],
      ['languages[]', 'es-la'],
      ['page', '2'],
      ['limit', '50'],
      ['content_ratings[]', 'safe'],
      ['content_ratings[]', 'erotica'],
    ]);
    expect(params(requests[1])).toContainEqual(['order[chapter_updated_at]', 'desc']);
    expect(requests[0]!.headers?.Referer).toBe(`${SITE}/`);
  });

  it('searches with the upstream default filters and maps every filter to its query parameter', async () => {
    const { source, requests } = harness({
      id: 'pt-br.mangafire',
      route: (url) => (url.pathname === '/api/v2/titles' ? Response.json(titles) : undefined),
    });

    await source.getSearchManga({ page: 1, query: '  one  ' });
    await source.getSearchManga({
      page: 3,
      query: '   ',
      filters: {
        contentRating: ['pornographic', 'safe'],
        types: ['manhua'],
        genreMode: 'or',
        genresIncluded: ['78', '1'],
        genresExcluded: ['7', '1'],
        themes: ['268963'],
        demographics: ['268920'],
        statuses: ['finished'],
        yearFrom: '2001',
        yearTo: 'soon',
        minChapters: '0',
        sort: 'views_7d:desc',
      },
    });

    expect(params(requests[0])).toEqual([
      ['keyword', 'one'],
      ['languages[]', 'pt-br'],
      ['page', '1'],
      ['limit', '50'],
      ['genres_mode', 'and'],
      ['theme_mode', 'and'],
      ['order[relevance]', 'desc'],
    ]);
    expect(params(requests[1])).toEqual([
      ['languages[]', 'pt-br'],
      ['page', '3'],
      ['limit', '50'],
      ['content_ratings[]', 'safe'],
      ['content_ratings[]', 'pornographic'],
      ['types[]', 'manhua'],
      ['genres_mode', 'or'],
      ['theme_mode', 'or'],
      ['genres_in[]', '1'],
      ['genres_in[]', '78'],
      ['genres_ex[]', '7'],
      ['theme_ids[]', '268963'],
      ['demographics[]', '268920'],
      ['statuses[]', 'finished'],
      ['year_from', '2001'],
      ['order[views_7d]', 'desc'],
    ]);

    // Rank 1 is the best, so its descending choice sends ascending order, as upstream.
    for (const [sort, order] of [
      ['rank:desc', ['order[rank]', 'asc']],
      ['rank:asc', ['order[rank]', 'desc']],
      ['title:asc', ['order[title]', 'asc']],
      ['trending:desc', ['order[trending]', 'desc']],
    ] as const) {
      await source.getSearchManga({ page: 1, filters: { sort } });
      expect(params(requests.at(-1))).toContainEqual(order);
    }

    await expect(source.getSearchManga({ page: 1, filters: { sort: 'nope' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    expect((await source.getFilters()).map((filter) => filter.id)).toEqual([
      'contentRating',
      'types',
      'genreMode',
      'genresIncluded',
      'genresExcluded',
      'themes',
      'demographics',
      'statuses',
      'author',
      'yearFrom',
      'yearTo',
      'minChapters',
      'sort',
    ]);
  });

  it('resolves an author or artist through tags once and answers an unknown name with an empty page', async () => {
    const { source, requests } = harness({
      route: (url) => {
        const keyword = url.searchParams.get('keyword');

        if (url.pathname === '/api/v2/tags') {
          if (keyword === 'Nobody') return Response.json({ data: [] });
          if (keyword === 'Drawer') return Response.json({ data: [tags.data[2]] });

          return Response.json(tags);
        }

        if (url.pathname === '/api/v2/titles') return Response.json(titles);

        return undefined;
      },
    });

    await source.getSearchManga({ page: 1, filters: { author: ' Someone ' } });
    await source.getSearchManga({ page: 2, filters: { author: 'Someone' } });

    expect(requests.map((request) => new URL(request.url).pathname)).toEqual(['/api/v2/tags', '/api/v2/titles', '/api/v2/titles']);
    expect(params(requests[0])).toEqual([['keyword', 'Someone']]);
    expect(params(requests[1])).toContainEqual(['authors[]', '77']);

    await source.getSearchManga({ page: 1, filters: { author: 'Drawer' } });
    expect(params(requests.at(-1))).toContainEqual(['artists[]', '78']);
    expect(params(requests.at(-1))).not.toContainEqual(expect.arrayContaining(['authors[]']));
    expect(await source.getSearchManga({ page: 1, filters: { author: 'Nobody' } })).toEqual({ items: [], page: 1, hasNextPage: false });
  });

  it('reports failures as typed errors instead of empty results', async () => {
    const statuses = [503, 404];
    const { source } = harness({
      route: (url) => {
        if (url.pathname === '/api/v2/titles') {
          return statuses.length ? new Response('busy', { status: statuses.shift()! }) : Response.json({});
        }

        return undefined;
      },
    });

    await expect(source.getPopularManga(1)).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 503 } });
    await expect(source.getPopularManga(1)).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 404 } });
    await expect(source.getPopularManga(1)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(source.getPopularManga(0)).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it('declares the upstream preferences without automatic captcha solving', async () => {
    const { source } = harness({ route: () => undefined });

    expect((await source.getPreferences()).map((preference) => [preference.id, preference.defaultValue])).toEqual([
      ['contentRatingSafe', false],
      ['contentRatingSuggestive', false],
      ['contentRatingErotica', false],
      ['contentRatingPornographic', false],
      ['showAsVolumes', false],
      ['mergeChapters', false],
      ['preferOfficial', true],
    ]);
    expect((await source.getPreferences()).find((preference) => preference.id === 'showAsVolumes')?.description).toBe(
      'Lists only the chapters collected in volumes. Requires Chapter List Refresh to Apply',
    );
    expect(() => harness({ preferences: { solveCaptcha: true }, route: () => undefined })).toThrow(SourceError);
  });
});

describe('MangaFire details, chapters and pages', () => {
  const chapterRoute: Route = (url) => {
    if (url.pathname === '/api/v2/titles/abc12') return Response.json(details);
    if (url.pathname === '/api/v2/titles/abc12/chapters') {
      return Response.json(url.searchParams.get('page') === '2' ? chaptersSecond : chaptersFirst);
    }

    // The API lists only the volumes of the requested language.
    if (url.pathname === '/api/v2/titles/abc12/volumes') {
      return Response.json(url.searchParams.get('language') === 'en' ? volumes : { data: [], meta: { has_more: false, last_page: 1 } });
    }

    if (url.pathname === '/api/v2/chapters/c9003') return Response.json(pages);
    if (url.pathname === '/api/v2/volumes/v501') return Response.json(pages);

    return undefined;
  };
  const v2 = { api: 'v2' };

  it('maps details and every chapter page in API order', async () => {
    const { source, requests } = harness({ encrypt: true, route: chapterRoute });
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: true, fetchChapters: true });

    expect(update.manga).toEqual({
      sourceId: 'en.mangafire',
      id: 'abc12',
      title: 'Synthetic Title',
      url: `${SITE}/title/abc12-synthetic-title`,
      metadata: { hid: 'abc12', slug: 'synthetic-title' },
      coverUrl: 'https://static.mangafire.test/abc12-large.jpg',
      status: 'hiatus',
      authors: ['Author One'],
      artists: ['Artist One', 'Artist Two'],
      alternateTitles: ['Synthetic Alias', 'Second Alias'],
      genres: ['Manhwa', 'Action', 'Seinen', 'Time Travel', 'Long Strip'],
      description: [
        'Rating: 8.13/10 (1234 votes)\nYear: 2021',
        'First & synthetic paragraph.\n\nSecond line.',
        [
          'Links:',
          '- MyAnimeList: https://myanimelist.test/manga/1',
          '- AniList: https://anilist.test/manga/2',
          '- MangaDex: https://mangadex.test/title/3',
          '- MangaBaka: https://mangabaka.test/4',
        ].join('\n'),
      ].join('\n\n'),
    });
    expect(update.chapters).toEqual([
      {
        sourceId: 'en.mangafire',
        id: 'c9003',
        mangaId: 'abc12',
        name: 'Ch. 12.5 - Chapter 99: Extra',
        number: '12.5',
        scanlator: 'official',
        url: `${SITE}/title/abc12-synthetic-title/chapter/c9003`,
        metadata: { kind: 'chapter', chapterId: 'c9003', api: 'v2' },
        uploadedAt: '2023-11-14T22:13:20.000Z',
      },
      {
        sourceId: 'en.mangafire',
        id: 'c9002',
        mangaId: 'abc12',
        name: 'Ch. 12 - Synthetic arc',
        number: '12',
        scanlator: 'group-a',
        url: `${SITE}/title/abc12-synthetic-title/chapter/c9002`,
        metadata: { kind: 'chapter', chapterId: 'c9002', api: 'v2' },
        uploadedAt: '2023-07-22T04:26:40.000Z',
      },
      expect.objectContaining({ id: 'c9012', name: 'Ch. 12', number: '12', scanlator: 'official' }),
      expect.objectContaining({ id: 'c9001', name: 'Ch. 11', number: '11' }),
    ]);
    expect(update.chapters![3]).not.toHaveProperty('uploadedAt');
    expect(update.chapters![3]).not.toHaveProperty('scanlator');
    expect(params(requests.find((request) => request.url.includes('/chapters?')))).toEqual([
      ['language', 'en'],
      ['order', 'desc'],
      ['page', '1'],
      ['limit', '200'],
      ['with_total', '1'],
    ]);
  });

  it('reads details of a title without links or votes', async () => {
    const { source } = harness({
      route: (url) => (url.pathname === '/api/v2/titles/abc12' ? Response.json(detailsWithoutLinks) : undefined),
    });
    const { manga } = await source.getMangaUpdate({ manga: work(), fetchDetails: true, fetchChapters: false });

    expect(manga).toEqual({
      sourceId: 'en.mangafire',
      id: 'abc12',
      title: 'Synthetic Title',
      url: `${SITE}/title/abc12`,
      metadata: { hid: 'abc12' },
      status: 'ongoing',
    });
  });

  it('honours selective update flags', async () => {
    const { source, requests } = harness({ route: chapterRoute });
    const manga = work();

    expect(await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: false })).toEqual({ manga });
    expect(requests).toHaveLength(0);

    const onlyDetails = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false });

    expect(onlyDetails.chapters).toBeUndefined();
    expect(requests.map((request) => new URL(request.url).pathname)).toEqual(['/api/v2/titles/abc12']);
    await expect(
      source.getMangaUpdate({ manga: work({ sourceId: 'pt.mangafire' }), fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
  });

  it('merges duplicate chapters preferring official or unofficial releases', async () => {
    const official = harness({ preferences: { mergeChapters: true }, route: chapterRoute });
    const unofficial = harness({ preferences: { mergeChapters: true, preferOfficial: false }, route: chapterRoute });
    const ids = async (source: typeof official.source) =>
      (await source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true })).chapters!.map((chapter) => chapter.id);

    expect(await ids(official.source)).toEqual(['c9003', 'c9012', 'c9001']);
    expect(await ids(unofficial.source)).toEqual(['c9003', 'c9002', 'c9001']);
  });

  it('lists volumes of the source language when preferred, and falls back to chapters without volumes', async () => {
    const { source } = harness({ preferences: { showAsVolumes: true, mergeChapters: true }, route: chapterRoute });
    const { chapters } = await source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true });

    expect(chapters).toEqual([
      {
        sourceId: 'en.mangafire',
        id: 'volume-v501',
        mangaId: 'abc12',
        name: 'Vol. 2 - Second synthetic volume',
        number: '2',
        url: `${SITE}/title/abc12-synthetic-title/volume/v501`,
        thumbnailUrl: 'https://static.mangafire.test/v501.jpg',
        metadata: { kind: 'volume', volumeId: 'v501', api: 'v2' },
      },
      expect.objectContaining({ id: 'volume-v502', name: 'Vol. 1', number: '1' }),
    ]);
    expect(chapters!.some((chapter) => 'scanlator' in chapter)).toBe(false);

    const empty = harness({
      preferences: { showAsVolumes: true },
      route: (url) => (url.pathname === '/api/v2/titles/abc12/volumes' ? Response.json({ data: [] }) : chapterRoute(url)),
    });
    const fallback = await empty.source.getMangaUpdate({ manga: work(), fetchDetails: false, fetchChapters: true });

    expect(fallback.chapters!.map((chapter) => chapter.id)).toEqual(['c9003', 'c9002', 'c9012', 'c9001']);

    // A language without volumes falls back to its chapters too.
    const french = harness({ id: 'fr.mangafire', preferences: { showAsVolumes: true }, route: chapterRoute });
    const other = await french.source.getMangaUpdate({
      manga: work({ sourceId: 'fr.mangafire' }),
      fetchDetails: false,
      fetchChapters: true,
    });

    expect(other.chapters!.map((chapter) => chapter.id)).toEqual(['c9003', 'c9002', 'c9012', 'c9001']);
    expect(other.chapters![0]!.url).toBe(`${SITE}/title/abc12-synthetic-title/chapter/c9003`);
    expect(french.requests.map((request) => new URL(request.url).pathname)).toEqual([
      '/api/v2/titles/abc12/volumes',
      '/api/v2/titles/abc12/chapters',
      '/api/v2/titles/abc12/chapters',
    ]);
    expect(params(french.requests[0])).toEqual([
      ['language', 'fr'],
      ['order', 'desc'],
      ['page', '1'],
      ['limit', '200'],
      ['with_total', '1'],
    ]);
  });

  it('reads pages of chapters and volumes and streams images with the site referer', async () => {
    const { source, requests } = harness({
      route: (url) => {
        if (url.hostname === 'images.mangafire.test') {
          return new Response(
            new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]),
            { headers: { 'content-type': 'image/jpeg' } },
          );
        }

        return chapterRoute(url);
      },
    });
    const chapter = {
      sourceId: 'en.mangafire',
      id: 'c9003',
      mangaId: 'abc12',
      name: 'Chapter 12.5',
      url: `${SITE}/title/abc12-synthetic-title/chapter/c9003`,
      metadata: { kind: 'chapter', chapterId: 'c9003', api: 'v2' },
    };
    const list = await source.getPageList(chapter);

    expect(list).toEqual([
      {
        sourceId: 'en.mangafire',
        id: 'c9003:0',
        chapterId: 'c9003',
        index: 0,
        url: chapter.url,
        imageUrl: 'https://images.mangafire.test/c9003/1.jpg',
        metadata: {},
      },
      expect.objectContaining({ id: 'c9003:1', index: 1, imageUrl: 'https://images.mangafire.test/c9003/2.jpg' }),
    ]);
    expect(
      await source.getPageList({ ...chapter, id: 'volume-v501', metadata: { kind: 'volume', volumeId: 'v501', api: 'v2' } }),
    ).toHaveLength(2);

    const image = await source.getImage(list[0]!);

    expect(image.contentType).toBe('image/jpeg');
    await image.cancel();
    expect(requests.at(-1)!.headers?.Referer).toBe(`${SITE}/`);
    expect(requests.at(-1)!.url).toBe('https://images.mangafire.test/c9003/1.jpg');
    await expect(source.getPageList({ ...chapter, id: 'chapter-abc' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it('asks to refresh the work for references of earlier API generations without querying the site', async () => {
    const { source, requests } = harness({ route: chapterRoute });
    const old = { sourceId: 'en.mangafire', mangaId: 'abc12', name: 'Ch. 12.5', url: `${SITE}/` };

    for (const reference of [
      { ...old, id: '9003', metadata: { kind: 'chapter', chapterId: '9003', urlNumber: '12.5' } },
      { ...old, id: 'volume-501', metadata: { kind: 'volume', volumeId: '501' } },
      { ...old, id: 'c9003', metadata: {} },
    ]) {
      await expect(source.getPageList(reference)).rejects.toMatchObject({
        code: 'INVALID_ARGUMENT',
        message: 'MangaFire chapter reference is outdated; refresh the work',
      });
    }

    expect(requests).toHaveLength(0);
  });

  it('throttles only requests to the site host, like the host-scoped upstream rate limit', async () => {
    let sleeps = 0;
    const { source } = harness({
      onSleep: () => sleeps++,
      route: (url) => {
        if (url.hostname === 'images.mangafire.test') {
          return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 0xff, 0xd9]), {
            headers: { 'content-type': 'image/jpeg' },
          });
        }

        return chapterRoute(url);
      },
    });
    const chapter = { sourceId: 'en.mangafire', id: 'c9003', mangaId: 'abc12', name: 'Ch. 12.5', url: `${SITE}/`, metadata: v2 };
    const list = await source.getPageList(chapter);

    for (let round = 0; round < 3; round++) {
      for (const page of list) await (await source.getImage(page)).cancel();
    }

    expect(sleeps).toBe(0);
    await source.getPageList(chapter);
    await source.getPageList(chapter);
    expect(sleeps).toBeGreaterThan(0);
  });

  it('refuses a chapter without pages', async () => {
    const { source } = harness({
      route: (url) => (url.pathname === '/api/v2/chapters/c1' ? Response.json({ data: { pages: { items: [] } } }) : undefined),
    });

    await expect(
      source.getPageList({ sourceId: 'en.mangafire', id: 'c1', mangaId: 'abc12', name: 'Ch. 1', url: `${SITE}/`, metadata: v2 }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('cancels through the operation signal', async () => {
    const { source, requests } = harness({ route: () => Response.json(titles) });
    const aborted = new AbortController();

    aborted.abort(new DOMException('stop', 'AbortError'));
    await expect(source.getPopularManga(1, { signal: aborted.signal })).rejects.toThrow();

    const controller = new AbortController();

    await source.getPopularManga(1, { signal: controller.signal });
    expect(requests.at(-1)!.signal?.aborted).toBe(false);
    controller.abort();
    expect(requests.at(-1)!.signal?.aborted).toBe(true);
  });
});

/** A managed page fake: it records navigation and lets the test emit the site's own `/api/` responses. */
function fakeBrowser(onCollect: (emit: (status: number) => void) => void) {
  const calls: Array<BrowserRequest<JsonValue>> = [];
  const visited: string[] = [];
  let unsubscribed = 0;
  const browser: BrowserCapability = {
    async resolve<T extends JsonValue>(request: BrowserRequest<T>): Promise<T> {
      calls.push(request as unknown as BrowserRequest<JsonValue>);
      let listener: ((response: BrowserResponseObservation) => void) | undefined;
      const emit = (status: number) =>
        listener?.({ url: `${SITE}/api/v2/titles/abc12`, requestUrl: `${SITE}/api/v2/titles/abc12`, requestMethod: 'GET', status });
      const page: BrowserPage = {
        async goto(url) {
          visited.push(url);
          onCollect(emit);
        },
        observeResources: () => () => undefined,
        imageUrls: async () => [],
        observeResponses(filter, callback) {
          expect(filter.urlPrefix).toBe(`${SITE}/api/`);
          listener = callback;

          return () => {
            unsubscribed++;
            listener = undefined;
          };
        },
      };
      const result = await request.collect(page, request.signal ?? new AbortController().signal);

      if (!(await request.validate(result))) throw new SourceError('INVALID_RESPONSE', 'rejected');

      return result;
    },
  };

  return { browser, calls, visited, unsubscribed: () => unsubscribed };
}

describe('MangaFire captcha through SDK browser verification', () => {
  it('asks the SDK browser verification on captcha_required and retries the request once', async () => {
    let solved = false;
    let emitLater: ((status: number) => void) | undefined;
    const fake = fakeBrowser((emit) => {
      // The site first answers the browser with the captcha too; a person solves it while the source waits.
      emit(403);
      emitLater = emit;
    });
    const { source, requests } = harness({
      browser: fake.browser,
      onSleep: () => {
        if (emitLater) {
          solved = true;
          emitLater(200);
          emitLater = undefined;
        }
      },
      route: (url) =>
        url.pathname === '/api/v2/titles/abc12' ? (solved ? Response.json(details) : Response.json(captcha, { status: 403 })) : undefined,
    });
    const update = await source.getMangaUpdate({ manga: work(), fetchDetails: true, fetchChapters: false });

    expect(update.manga.title).toBe('Synthetic Title');
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]).toMatchObject({
      url: `${SITE}/title/abc12-synthetic-title`,
      origin: SITE,
      reason: 'MangaFire captcha verification required',
      timeoutMs: 120000,
    });
    expect(fake.visited).toEqual([`${SITE}/title/abc12-synthetic-title`]);
    expect(fake.unsubscribed()).toBe(1);
    expect(requests.map((request) => new URL(request.url).pathname)).toEqual(['/api/v2/titles/abc12', '/api/v2/titles/abc12']);
  });

  it('shares one verification between concurrent requests', async () => {
    let solved = false;
    const fake = fakeBrowser((emit) => {
      solved = true;
      emit(200);
    });
    const { source } = harness({
      browser: fake.browser,
      route: (url) =>
        url.pathname === '/api/v2/titles' ? (solved ? Response.json(titles) : Response.json(captcha, { status: 403 })) : undefined,
    });
    const results = await Promise.all([source.getPopularManga(1), source.getLatestUpdates(1)]);

    expect(results.map((result) => result.items.length)).toEqual([2, 2]);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]!.url).toBe(`${SITE}/`);
  });

  it('requires an intervention without a browser and never treats the captcha body as a result', async () => {
    const { source } = harness({ route: () => Response.json(captcha, { status: 403 }) });

    await expect(source.getPopularManga(1)).rejects.toMatchObject({
      code: 'INTERVENTION_REQUIRED',
      details: { url: `${SITE}/`, reason: 'captcha_required' },
    });
  });

  it('does not loop when the captcha persists after verification', async () => {
    const fake = fakeBrowser((emit) => emit(200));
    const { source, requests } = harness({ browser: fake.browser, route: () => Response.json(captcha, { status: 403 }) });

    await expect(source.getPopularManga(1)).rejects.toMatchObject({ code: 'INTERVENTION_REQUIRED' });
    expect(fake.calls).toHaveLength(1);
    expect(requests).toHaveLength(2);
  });

  it('expires the verification when the site never lets the browser through', async () => {
    const fake = fakeBrowser((emit) => emit(403));
    const { source } = harness({ browser: fake.browser, route: () => Response.json(captcha, { status: 403 }) });

    await expect(source.getPopularManga(1)).rejects.toMatchObject({ code: 'INTERVENTION_EXPIRED' });
    expect(fake.unsubscribed()).toBe(1);
  });

  it('reports retired keys as a gap on a host without browser tasks, without verification or a second request', async () => {
    const fake = fakeBrowser(() => undefined);
    const { source, requests } = harness({ browser: fake.browser, route: () => Response.json(keyRetired, { status: 403 }) });

    await expect(source.getPopularManga(1)).rejects.toMatchObject({
      code: 'UNSUPPORTED_CAPABILITY',
      details: { url: `${SITE}/api/v2/titles`, status: 403, reason: 'key_retired' },
    });
    expect(fake.calls).toHaveLength(0);
    expect(requests).toHaveLength(1);

    // Keys retired while a person solved the captcha end the same way, after the one verification.
    let solved = false;
    const verified = fakeBrowser((emit) => {
      solved = true;
      emit(200);
    });
    const afterCaptcha = harness({
      browser: verified.browser,
      route: () => (solved ? Response.json(keyRetired, { status: 403 }) : Response.json(captcha, { status: 403 })),
    });

    await expect(afterCaptcha.source.getPopularManga(1)).rejects.toMatchObject({ code: 'UNSUPPORTED_CAPABILITY' });
    expect(verified.calls).toHaveLength(1);
    expect(afterCaptcha.requests).toHaveLength(2);
  });

  it('keeps other 403 responses as HTTP errors without verification', async () => {
    const fake = fakeBrowser(() => undefined);
    const { source } = harness({
      browser: fake.browser,
      route: () => new Response('<html>Forbidden</html>', { status: 403, headers: { 'content-type': 'text/html' } }),
    });

    await expect(source.getPopularManga(1)).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 403 } });
    expect(fake.calls).toHaveLength(0);
  });
});
