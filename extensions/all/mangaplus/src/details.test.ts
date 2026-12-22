import { describe, expect, it } from 'vitest';
import type { Chapter, Manga } from '@manga-happiness/extractor-sdk';
import { fixture } from '../fixtures/context.ts';
import { encrypt, plainImage, respond } from '../fixtures/messages.ts';

const manga = (id = '100001', sourceId = 'en.mangaplus'): Manga => ({
  sourceId,
  id,
  title: 'Ação Hunter',
  url: `https://mangaplus.shueisha.co.jp/titles/${id}`,
  metadata: { titleId: id },
});
const chapter: Chapter = {
  sourceId: 'en.mangaplus',
  id: '5001',
  mangaId: '100001',
  name: '#001 - The Beginning',
  url: 'https://mangaplus.shueisha.co.jp/viewer/5001',
  metadata: { chapterId: '5001' },
};

async function bytes(stream: ReadableStream<Uint8Array>) {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

describe('MANGA Plus details and chapters', () => {
  it('maps details, magazine genre, hiatus text and newest-first readable chapters', async () => {
    const { source, requests } = fixture();
    const update = await source.getMangaUpdate({ manga: manga(), fetchDetails: true, fetchChapters: true });

    expect(update.manga).toMatchObject({
      id: '100001',
      description: 'A hunter story.\n\nLatest three chapters are free.',
      genres: ['Action', 'Weekly Shounen Jump'],
      status: 'hiatus',
      authors: ['Autor A', 'Artista B'],
    });
    expect(update.chapters?.map((value) => [value.id, value.name, value.number, value.uploadedAt])).toEqual([
      ['5011', 'Ex - Extra', undefined, undefined],
      ['5010', '#010 - Latest', '10', '2023-11-25T08:13:20.000Z'],
      ['5001', '#001 - The Beginning', '1', '2023-11-14T22:13:20.000Z'],
    ]);
    expect(update.chapters?.[0]).toMatchObject({ scanlator: 'MANGA Plus', url: 'https://mangaplus.shueisha.co.jp/viewer/5011' });
    expect(update.chapters?.[0]?.commentsUrl).toBe('https://mangaplus.shueisha.co.jp/comments/5011');
    // Field 5 of a chapter is its thumbnail; a chapter without one has none.
    expect(update.chapters?.map((value) => value.thumbnailUrl)).toEqual([
      undefined,
      'https://jumpg-assets.tokyo-cdn.com/secure/title/100001/chapter/5010/thumbnail.jpg',
      undefined,
    ]);

    // Every chapter's comments page uses the same textual ID as its viewer URL.
    for (const chapter of update.chapters ?? []) {
      expect(chapter.url).toBe(`https://mangaplus.shueisha.co.jp/viewer/${chapter.id}`);
      expect(chapter.commentsUrl).toBe(`https://mangaplus.shueisha.co.jp/comments/${chapter.id}`);
    }

    expect(Object.fromEntries(new URL(requests[0]!.url).searchParams)).toEqual({ title_id: '100001', clang: 'eng' });
  });

  it('honours the subtitle-only preference and completed schedules', async () => {
    const { source } = fixture('pt.mangaplus', { subtitleOnly: true });
    const update = await source.getMangaUpdate({ manga: manga('100003', 'pt.mangaplus'), fetchDetails: true, fetchChapters: true });

    expect(update.manga.status).toBe('completed');
    expect(update.chapters?.map((value) => value.name)).toEqual(['Extra', 'Latest', 'The Beginning']);
    expect(update.chapters?.map((value) => [new URL(value.url).pathname, new URL(value.commentsUrl!).pathname])).toEqual(
      update.chapters?.map((value) => [`/viewer/${value.id}`, `/comments/${value.id}`]),
    );
  });

  it('does no network work when no update is requested and rejects other languages or removed titles', async () => {
    const { source, requests } = fixture();
    const input = manga();

    expect(await source.getMangaUpdate({ manga: input, fetchDetails: false, fetchChapters: false })).toEqual({ manga: input });
    expect(requests).toHaveLength(0);
    await expect(source.getMangaUpdate({ manga: manga('100003'), fetchDetails: true, fetchChapters: false })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      message: 'Title not available in this language.',
    });
    await expect(source.getMangaUpdate({ manga: manga('404'), fetchDetails: true, fetchChapters: false })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      details: { subject: 'Not Found' },
    });
    await expect(
      source.getMangaUpdate({ manga: manga('100001', 'pt.mangaplus'), fetchDetails: true, fetchChapters: false }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});

describe('MANGA Plus pages and images', () => {
  it('lists viewer pages with preferences, keeping view tokens and keys private', async () => {
    const { source, requests } = fixture('en.mangaplus', { imageResolution: 'high', splitImage: false });
    const pages = await source.getPageList(chapter);

    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatchObject({
      id: '5001:0',
      index: 0,
      chapterId: '5001',
      metadata: { chapterId: '5001', quality: 'high', split: false },
    });
    expect(JSON.stringify(pages)).not.toMatch(/view-token|0a1b2c3d4e5f|\.jpg/);
    expect(Object.fromEntries(new URL(requests[0]!.url).searchParams)).toEqual({
      chapter_id: '5001',
      split: 'no',
      img_quality: 'high',
      clang: 'eng',
    });
  });

  it('streams XOR-decrypted images with the view token and detects the decrypted type', async () => {
    const { source, requests } = fixture();
    const pages = await source.getPageList(chapter);
    const first = await source.getImage(pages[0]!);

    expect(first.contentType).toBe('image/jpeg');
    expect(first.contentLength).toBeUndefined();
    expect(await bytes(first.body)).toEqual(plainImage());
    expect(requests.at(-1)!.headers).toMatchObject({ 'Plus-Vw-Token': 'view-token-1', Referer: 'https://mangaplus.shueisha.co.jp/' });
    expect(requests.at(-1)!.headers?.['SESSION-TOKEN']).toBeUndefined();
    const second = await source.getImage(pages[1]!);

    expect(await bytes(second.body)).toEqual(plainImage());
  });

  it('re-resolves the chapter explicitly when the private reference has expired', async () => {
    const { source, requests, context } = fixture();
    const pages = await source.getPageList(chapter);

    context.references!.clear();
    const image = await source.getImage(pages[0]!);

    expect(await bytes(image.body)).toEqual(plainImage());
    expect(requests.filter((request) => new URL(request.url).pathname === '/api/manga_viewer_v3')).toHaveLength(2);
  });

  it('rejects images that do not decrypt to a known signature and challenge HTML', async () => {
    const wrongKey = fixture('en.mangaplus', {}, (url, request) =>
      url.pathname.endsWith('/1.jpg') ? new Response(encrypt(plainImage(), 'ffffffff')) : respond(url, request),
    );
    const pages = await wrongKey.source.getPageList(chapter);

    await expect(wrongKey.source.getImage(pages[0]!)).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
    const challenge = fixture('en.mangaplus', {}, (url, request) =>
      url.host === 'jumpg-webapi.tokyo-cdn.com'
        ? new Response('<html><title>Just a moment...</title></html>', { headers: { 'content-type': 'text/html' } })
        : respond(url, request),
    );

    await expect(challenge.source.getPopularManga(1)).rejects.toMatchObject({ code: 'CHALLENGE' });
  });

  it('reports expired chapters and tampered references as errors', async () => {
    const { source } = fixture();

    await expect(source.getPageList({ ...chapter, id: '404' })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      message: 'The chapter reading period has expired.',
    });
    const [page] = await source.getPageList(chapter);

    await expect(source.getImage({ ...page!, metadata: { ...page!.metadata, quality: 'ultra' } })).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    await expect(source.getImage({ ...page!, index: 9 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});
