import { describe, expect, it } from 'vitest';
import { createDefaultContext, parseChapter, serializeChapter } from '@manga-happiness/extractor-sdk';
import type { Chapter, HttpRequest, Manga } from '@manga-happiness/extractor-sdk';
import release from '../fixtures/release.json' with { type: 'json' };
import story from '../fixtures/story.json' with { type: 'json' };
import { createSource } from './index.js';

const manga: Manga = {
  sourceId: 'pt.saikaiscan',
  id: 'fixture-story-one',
  title: 'Listing title',
  url: 'https://housesaikai.net/comics/fixture-story-one',
  metadata: { slug: 'fixture-story-one' },
};
const chapter: Chapter = {
  sourceId: 'pt.saikaiscan',
  id: '69552',
  mangaId: 'fixture-story-one',
  name: 'Capítulo 10.5 - Interlúdio',
  number: '10.5',
  scanlator: 'Saikai Scan',
  url: 'https://housesaikai.net/ler/comics/fixture-story-one/69552/capitulo-105',
  metadata: { releaseSlug: 'capitulo-105' },
  uploadedAt: '2024-03-08T12:00:00.000Z',
};
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVZkAAAAASUVORK5CYII='), (value) =>
  value.charCodeAt(0),
);

function fixture(options: { release?: unknown; story?: unknown; image?: Response } = {}) {
  const requests: HttpRequest[] = [];
  let now = 0;
  const source = createSource(
    createDefaultContext({
      clock: {
        now: () => now,
        async sleep(ms) {
          now += ms;
        },
      },
      http: {
        async request(input) {
          requests.push(input);
          const url = new URL(input.url);

          if (url.hostname === 's3-beta.housesaikai.net') {
            return options.image ?? new Response(png, { headers: { 'content-type': 'image/png' } });
          }

          if (url.pathname === '/api/stories') return Response.json(options.story ?? story);
          if (url.pathname === '/api/releases/69552') return Response.json(options.release ?? release);

          throw new Error(`Unexpected controlled request: ${input.url}`);
        },
      },
    }),
  );

  return { source, requests, now: () => now };
}

describe('Saikai Scan details, chapters, pages and images', () => {
  it('reads the story by slug with its details', async () => {
    const { source, requests } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: false });

    expect(Object.fromEntries(new URL(requests[0]!.url).searchParams)).toEqual({
      format: '2',
      slug: 'fixture-story-one',
      per_page: '1',
      relationships: 'releases,language,type,format,artists,status',
    });
    expect(result.chapters).toBeUndefined();
    expect(result.manga).toMatchObject({
      id: 'fixture-story-one',
      title: 'Fixture Story One',
      authors: ['Writer A', 'Writer B'],
      artists: ['Artist A'],
      genres: ['Ação', 'Fantasia'],
      status: 'unknown',
      description: 'Primeiro parágrafo.\n\nSegundo & último.',
    });
  });

  it('lists active releases by number, highest first, with release IDs and zoned dates', async () => {
    const { source } = fixture();
    const result = await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: true });

    expect(result.manga).toBe(manga);
    expect(result.chapters?.map((value) => [value.id, value.name, value.number, value.uploadedAt])).toEqual([
      ['69552', 'Capítulo 10.5 - Interlúdio', '10.5', '2024-03-08T12:00:00.000Z'],
      ['69417', 'Capítulo 9', '9', '2024-03-01T12:00:00.000Z'],
      ['69300', 'Capítulo Extra', 'Extra', undefined],
    ]);
    expect(result.chapters![0]).toEqual(chapter);
    expect(parseChapter(serializeChapter(chapter))).toEqual(chapter);
  });

  it('fails instead of returning an empty work when the story is missing', async () => {
    await expect(
      fixture({ story: { data: [], meta: null } }).source.getMangaUpdate({ manga, fetchDetails: true, fetchChapters: true }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('avoids network work without update flags and rejects foreign or mismatched references', async () => {
    const { source, requests } = fixture();

    expect(await source.getMangaUpdate({ manga, fetchDetails: false, fetchChapters: false })).toEqual({ manga });
    await expect(
      source.getMangaUpdate({ manga: { ...manga, sourceId: 'pt.other' }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    await expect(
      source.getMangaUpdate({ manga: { ...manga, id: 'a/b', metadata: {} }, fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    await expect(source.getPageList({ ...chapter, id: '69417' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(
      source.getPageList({ ...chapter, url: 'https://evil.test/ler/comics/fixture-story-one/69552/capitulo-105' }),
    ).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    expect(requests).toHaveLength(0);
  });

  it('lists release images in API order from the storage host', async () => {
    const { source, requests } = fixture();
    const pages = await source.getPageList(chapter);

    expect(requests[0]!.url).toBe('https://api.housesaikai.net/api/releases/69552?relationships=releaseImages');
    expect(pages.map((page) => [page.id, page.index, page.imageUrl])).toEqual([
      ['69552:0', 0, 'https://s3-beta.housesaikai.net/releases/69552/01.jpg'],
      ['69552:1', 1, 'https://s3-beta.housesaikai.net/releases/69552/02.jpg'],
    ]);
    expect(await source.getImageUrl(pages[1]!)).toBe('https://s3-beta.housesaikai.net/releases/69552/02.jpg');
  });

  it('fails when a release has no images', async () => {
    await expect(fixture({ release: { data: { release_images: [] } } }).source.getPageList(chapter)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('streams binary images at one storage request per second and rejects markup served as an image', async () => {
    const { source, requests, now } = fixture();
    const pages = await source.getPageList(chapter);
    const before = now();
    const image = await source.getImage(pages[0]!);

    await source.getImage(pages[1]!);
    expect(image.contentType).toBe('image/png');
    expect(new Uint8Array(await new Response(image.body).arrayBuffer())).toEqual(png);
    expect(requests.at(-1)?.headers?.Referer).toBe('https://housesaikai.net/');
    expect(now() - before).toBeGreaterThanOrEqual(1000);

    const challenged = fixture({
      image: new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', {
        headers: { 'content-type': 'image/jpeg' },
      }),
    });

    await expect(challenged.source.getImage(pages[0]!)).rejects.toMatchObject({ code: 'CHALLENGE' });
    await expect(source.getImage({ ...pages[0]!, imageUrl: 'https://evil.test/a.jpg' })).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
  });
});
