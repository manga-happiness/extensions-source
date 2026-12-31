import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, JsonValue, Manga } from '@manga-happiness/extractor-sdk';
import chapterPage from '../fixtures/chapter.html?raw';
import premiumPage from '../fixtures/chapter-premium.html?raw';
import tiledPage from '../fixtures/chapter-tiled.html?raw';
import details from '../fixtures/details.html?raw';
import { createSource } from './index.js';

const html = (body: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

const manga: Manga = {
  sourceId: 'en.asurascans',
  id: 'fixture-series-one',
  title: 'Listing title',
  url: 'https://asurascans.com/comics/fixture-series-one-99999999',
  metadata: { slug: 'fixture-series-one-99999999' },
};
const chapter: Chapter = {
  sourceId: 'en.asurascans',
  id: '2',
  mangaId: 'fixture-series-one',
  name: 'Chapter 2 - The Second',
  number: '2',
  url: 'https://asurascans.com/comics/fixture-series-one-a1b2c3d4/chapter/2',
  metadata: { mangaSlug: 'fixture-series-one-a1b2c3d4' },
};

function fixture(options: { routes?: Record<string, () => Response>; preferences?: Record<string, JsonValue> } = {}) {
  const requests: HttpRequest[] = [];
  let now = Date.parse('2026-12-04T00:00:00Z');
  const routes: Record<string, () => Response> = {
    // The stored random slug is stale: the site answers 404 and the retry without the suffix redirects.
    'https://asurascans.com/comics/fixture-series-one-99999999': () => html('missing', 404),
    'https://asurascans.com/comics/fixture-series-one': () => html(details),
    'https://asurascans.com/comics/fixture-series-one-a1b2c3d4/chapter/2': () => html(chapterPage),
    'https://cdn.asurascans.com/chapters/fixture/002/001.webp': () => new Response(PNG, { headers: { 'Content-Type': 'image/png' } }),
    ...options.routes,
  };
  const context = createDefaultContext({
    preferences: options.preferences ?? {},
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
        const route = routes[input.url];

        if (!route) throw new Error(`Unexpected controlled request: ${input.url}`);

        return route();
      },
    },
  });

  return { source: createSource(context), requests };
}

describe('Asura Scans details, chapters and pages', () => {
  it('reads details from the Astro props and retries without the stale random suffix', async () => {
    const { source, requests } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false });

    expect(requests.map((request) => request.url)).toEqual([
      'https://asurascans.com/comics/fixture-series-one-99999999',
      'https://asurascans.com/comics/fixture-series-one',
    ]);
    expect(result.chapters).toBeUndefined();
    expect(result.manga).toEqual({
      sourceId: 'en.asurascans',
      id: 'fixture-series-one',
      title: 'Fixture Series One',
      url: 'https://asurascans.com/comics/fixture-series-one-a1b2c3d4',
      metadata: { slug: 'fixture-series-one-a1b2c3d4' },
      coverUrl: 'https://cdn.asurascans.com/covers/fixture-series-one.webp',
      alternateTitles: ['Alt One', 'Alt Two'],
      description: 'Rank: #7 • Rating: 9.46 • Bookmarks: 12.3K\n\nFirst synthetic paragraph & more.\n\nSecond paragraph.',
      authors: ['Fixture Author'],
      artists: ['Fixture Artist'],
      genres: ['Manhwa', 'Action', 'Fantasy'],
      status: 'hiatus',
    });
  });

  // The site closes some paragraphs it never opened, which upstream's Jsoup reads and a plain fragment parse rejects.
  it.each([
    ['Only text.&lt;/p&gt;', 'Only text.'],
    ['First.&lt;/p&gt;&lt;p class=x&gt;Second &lt;em&gt;one&lt;/em&gt;.', 'First.\n\nSecond one.'],
    ['Plain &lt;pre&gt;text&lt;/pre&gt;', 'Plain text'],
  ])('reads the description %s', async (description, expected) => {
    const page = details.replace(/("description":\[0,")[^"]*(")/, (_, before: string, after: string) => before + description + after);
    const { source } = fixture({ routes: { 'https://asurascans.com/comics/fixture-series-one': () => html(page) } });
    const { manga: updated } = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false });

    expect(updated.description).toBe(`Rank: #7 • Rating: 9.46 • Bookmarks: 12.3K\n\n${expected}`);
  });

  it('hides premium and early access chapters by default', async () => {
    const { source } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true });

    expect(result.manga).toMatchObject({ title: 'Listing title', metadata: { slug: 'fixture-series-one-a1b2c3d4' } });
    expect(result.chapters).toEqual([
      {
        sourceId: 'en.asurascans',
        id: '2',
        mangaId: 'fixture-series-one',
        name: 'Chapter 2 - The Second',
        number: '2',
        url: 'https://asurascans.com/comics/fixture-series-one-a1b2c3d4/chapter/2',
        metadata: { mangaSlug: 'fixture-series-one-a1b2c3d4' },
        uploadedAt: '2026-11-01T10:00:00.000Z',
      },
      {
        sourceId: 'en.asurascans',
        id: '1',
        mangaId: 'fixture-series-one',
        name: 'Chapter 1 - The Start',
        number: '1',
        url: 'https://asurascans.com/comics/fixture-series-one-a1b2c3d4/chapter/1',
        metadata: { mangaSlug: 'fixture-series-one-a1b2c3d4' },
      },
    ]);
  });

  it('lists locked chapters with a lock marker when the preference is off', async () => {
    const { source } = fixture({ preferences: { hidePremiumChapters: false } });
    const result = await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true });

    expect(result.chapters?.map((value) => [value.id, value.name])).toEqual([
      ['3', '🔒 Chapter 3 - Members Only'],
      ['2.5', '🔒 Chapter 2.5'],
      ['2', 'Chapter 2 - The Second'],
      ['1', 'Chapter 1 - The Start'],
    ]);
    expect(() => createSource(createDefaultContext({ preferences: { hidePremiumChapters: 'yes' } }))).toThrow(
      expect.objectContaining({ code: 'INVALID_PREFERENCE' }),
    );
  });

  it('fails with typed errors for other works, failed pages and changed layouts', async () => {
    const other = fixture({ routes: { 'https://asurascans.com/comics/another-series': () => html(details) } });

    await expect(
      other.source.getMangaUpdate({ manga: { ...manga, id: 'another-series', metadata: {} }, fetchDetails: true, fetchChapters: true }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    const down = fixture({ routes: { 'https://asurascans.com/comics/fixture-series-one': () => html('down', 503) } });

    await expect(down.source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true })).rejects.toMatchObject({
      code: 'HTTP_ERROR',
      details: { status: 503 },
    });
    const changed = fixture({ routes: { 'https://asurascans.com/comics/fixture-series-one': () => html('<html><body></body></html>') } });

    await expect(changed.source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    await expect(
      fixture().source.getMangaUpdate({ manga: { ...manga, sourceId: 'pt.mangaflix' }, fetchDetails: true, fetchChapters: true }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it('lists reader pages and streams images with the site referer', async () => {
    const { source, requests } = fixture();
    const pages = await source.getPageList(chapter);

    expect(pages).toEqual(
      ['001', '002', '003'].map((name, index) => ({
        sourceId: 'en.asurascans',
        id: `fixture-series-one:2:${index}`,
        chapterId: '2',
        index,
        url: 'https://asurascans.com/comics/fixture-series-one-a1b2c3d4/chapter/2',
        imageUrl: `https://cdn.asurascans.com/chapters/fixture/002/${name}.webp`,
        metadata: {},
      })),
    );
    const image = await source.getImage(pages[0]!);

    expect(image.contentType).toBe('image/png');
    await image.cancel();
    expect(requests.at(-1)?.headers?.Referer).toBe('https://asurascans.com/');
  });

  it('refuses challenge HTML as an image', async () => {
    const { source } = fixture({
      routes: { 'https://cdn.asurascans.com/chapters/fixture/002/001.webp': () => html('<html><title>Just a moment...</title></html>') },
    });
    const pages = await source.getPageList(chapter);

    await expect(source.getImage(pages[0]!)).rejects.toMatchObject({ code: expect.stringMatching(/^(CHALLENGE|INVALID_IMAGE)$/) });
  });

  it('refuses subscriber-only and scrambled chapters instead of returning empty or scrambled pages', async () => {
    const premium = fixture({ routes: { 'https://asurascans.com/comics/fixture-series-one-a1b2c3d4/chapter/2': () => html(premiumPage) } });

    await expect(premium.source.getPageList(chapter)).rejects.toMatchObject({
      code: 'UNSUPPORTED_CAPABILITY',
      details: { capability: 'premiumChapters' },
    });
    const tiled = fixture({ routes: { 'https://asurascans.com/comics/fixture-series-one-a1b2c3d4/chapter/2': () => html(tiledPage) } });

    await expect(tiled.source.getPageList(chapter)).rejects.toMatchObject({
      code: 'UNSUPPORTED_CAPABILITY',
      details: { capability: 'scrambledImages' },
    });
    await expect(fixture().source.getPageList({ ...chapter, metadata: {} })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it('honours cancellation', async () => {
    const { source, requests } = fixture();
    const controller = new AbortController();

    controller.abort();
    await expect(source.getPageList(chapter, { signal: controller.signal })).rejects.toThrow();
    expect(requests.every((request) => request.signal === controller.signal)).toBe(true);
  });
});
