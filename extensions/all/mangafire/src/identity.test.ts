import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { Chapter, Manga } from '@manga-happiness/extractor-sdk';
import { sources } from './index.js';

const SITE = 'https://mangafire.to';

const offline = (id: string) =>
  sources[id]!.createSource(
    createDefaultContext({
      http: {
        request: async () => {
          throw new Error('Offline identity must not use the network');
        },
      },
    }),
  );

/** Tachiyomi source ID: first 8 bytes of an MD5 digest, sign bit cleared (the source sandbox has no node:crypto). */
const tachiyomiSourceId = (md5Hex: string) => String(BigInt('0x' + md5Hex.slice(0, 16)) & 0x7fffffffffffffffn);

describe('MangaFire upstream identity', () => {
  it('declares the Tachiyomi ID of MangaFire en versionId 1', () => {
    expect(sources['en.mangafire']!.manifest.upstream?.sourceId).toBe(tachiyomiSourceId('5471ef7e093c4ff3329d666081e31056'));
  });

  it('declares the Tachiyomi ID of MangaFire es versionId 1', () => {
    expect(sources['es.mangafire']!.manifest.upstream?.sourceId).toBe(tachiyomiSourceId('f063cb2ae4f0c0b69e34189bf886af21'));
  });

  it('declares the Tachiyomi ID of MangaFire es-419 versionId 1', () => {
    expect(sources['es-419.mangafire']!.manifest.upstream?.sourceId).toBe(tachiyomiSourceId('b56b8c7bd96fb0832057fb4f8a439b05'));
  });

  it('declares the Tachiyomi ID of MangaFire fr versionId 1', () => {
    expect(sources['fr.mangafire']!.manifest.upstream?.sourceId).toBe(tachiyomiSourceId('566e60f5668fda7eb7dbcb1f4538fe44'));
  });

  it('declares the Tachiyomi ID of MangaFire ja versionId 1', () => {
    expect(sources['ja.mangafire']!.manifest.upstream?.sourceId).toBe(tachiyomiSourceId('8746041d7fee7f3c8d46897060dc7532'));
  });

  it('declares the Tachiyomi ID of MangaFire pt versionId 1', () => {
    expect(sources['pt.mangafire']!.manifest.upstream?.sourceId).toBe(tachiyomiSourceId('8a866193e95ec25beaed27c28f52571f'));
  });

  it('declares the Tachiyomi ID of MangaFire pt-BR versionId 1', () => {
    expect(sources['pt-br.mangafire']!.manifest.upstream?.sourceId).toBe(tachiyomiSourceId('6cd4de43ce93c401da2cccbeaa04469d'));
  });

  it('declares offline identity conversion for every language', () => {
    for (const source of Object.values(sources)) expect(source.manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  // URL samples of a real Komikku backup (older `/manga/{slug}.{hid}` site form, still read by the pinned getHid).
  it('converts the pt-BR backup works and chapters', async () => {
    const { works } = await offline('pt-br.mangafire').upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: '/manga/gachiakutaa.1n2xq',
          title: 'Gachiakuta',
          chapters: [
            { url: '/manga/gachiakutaa.1n2xq/7433683-chapter-169-pt-br' },
            { url: '/manga/gachiakutaa.1n2xq/7343360-chapter-167.2-pt-br' },
            { url: '/manga/gachiakutaa.1n2xq/7433684-chapter-170-en' },
            { url: '/manga/other-work.zz9/7433685-chapter-171-pt-br' },
            { url: '/read/gachiakutaa.1n2xq/pt-br/chapter-169' },
          ],
        },
        {
          key: 'w2',
          url: '/manga/tate-no-yuusha-no-nariagarii.9o8',
          chapters: [{ url: '/manga/tate-no-yuusha-no-nariagarii.9o8/4822455-chapter-107-pt-br' }],
        },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        manga: { id: '1n2xq', url: `${SITE}/title/1n2xq`, metadata: { hid: '1n2xq' }, title: 'Gachiakuta' },
        chapters: [
          { url: '/manga/gachiakutaa.1n2xq/7433683-chapter-169-pt-br', chapter: { id: '7433683' } },
          { url: '/manga/gachiakutaa.1n2xq/7343360-chapter-167.2-pt-br', chapter: { id: '7343360' } },
          { url: '/manga/gachiakutaa.1n2xq/7433684-chapter-170-en', unmatched: true },
          { url: '/manga/other-work.zz9/7433685-chapter-171-pt-br', unmatched: true },
          { url: '/read/gachiakutaa.1n2xq/pt-br/chapter-169', unmatched: true },
        ],
      },
      {
        key: 'w2',
        manga: { id: '9o8', url: `${SITE}/title/9o8`, metadata: { hid: '9o8' } },
        chapters: [{ url: '/manga/tate-no-yuusha-no-nariagarii.9o8/4822455-chapter-107-pt-br', chapter: { id: '4822455' } }],
      },
    ]);
  });

  it('converts the en backup work and the pinned revision URL forms', async () => {
    const { works } = await offline('en.mangafire').upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: '/manga/mizu-zokusei-no-mahoutsukaii.xrkv3',
          chapters: [{ url: '/manga/mizu-zokusei-no-mahoutsukaii.xrkv3/7050839-chapter-40-en' }],
        },
        {
          key: 'w2',
          url: `${SITE}/title/abc12-synthetic-title`,
          chapters: [{ url: '/title/abc12-synthetic-title/9003-chapter-12.5-en' }, { url: '/title/abc12-synthetic-title/volume/501' }],
        },
      ],
    });

    expect(works[0]).toEqual({
      key: 'w1',
      manga: { id: 'xrkv3', url: `${SITE}/title/xrkv3`, metadata: { hid: 'xrkv3' } },
      chapters: [{ url: '/manga/mizu-zokusei-no-mahoutsukaii.xrkv3/7050839-chapter-40-en', chapter: { id: '7050839' } }],
    });
    expect(works[1]!.manga?.id).toBe('abc12');
    expect(works[1]!.chapters).toEqual([
      { url: '/title/abc12-synthetic-title/9003-chapter-12.5-en', chapter: { id: '9003' } },
      { url: '/title/abc12-synthetic-title/volume/501', chapter: { id: 'volume-501' } },
    ]);
  });

  it('returns unrecognized works as unmatched', async () => {
    const { works } = await offline('en.mangafire').upstreamIdentity!.toLocal({
      works: [
        { key: 'a', url: '/manga/no-hid-here', chapters: [{ url: '/manga/no-hid-here/1-chapter-1-en' }] },
        { key: 'b', url: 'https://example.com/manga/gachiakutaa.1n2xq', chapters: [] },
        { key: 'c', url: '/filter?keyword=x', chapters: [] },
      ],
    });

    expect(works).toEqual([
      { key: 'a', manga: null, chapters: [{ url: '/manga/no-hid-here/1-chapter-1-en', unmatched: true }] },
      { key: 'b', manga: null, chapters: [] },
      { key: 'c', manga: null, chapters: [] },
    ]);
  });

  it('converts local references back to the URLs upstream writes', async () => {
    const manga = (overrides: Partial<Manga>): Manga => ({
      sourceId: 'pt-br.mangafire',
      id: '1n2xq',
      title: 'Gachiakuta',
      url: `${SITE}/title/1n2xq`,
      metadata: { hid: '1n2xq' },
      ...overrides,
    });
    const chapter = (id: string, metadata: Chapter['metadata'] = {}, mangaId = '1n2xq'): Chapter => ({
      sourceId: 'pt-br.mangafire',
      id,
      mangaId,
      name: 'Ch.',
      url: '',
      metadata,
    });
    const { works } = await offline('pt-br.mangafire').upstreamIdentity!.toUpstream({
      works: [
        {
          key: 'w1',
          manga: manga({}),
          chapters: [
            chapter('7433683', { kind: 'chapter', chapterId: '7433683', urlNumber: '169' }),
            chapter('7343360', { kind: 'chapter', chapterId: '7343360', urlNumber: '167.2' }),
            chapter('4822455'),
            chapter('volume-601', { kind: 'volume', volumeId: '601' }),
            chapter('7433683', { urlNumber: '169' }, 'other'),
          ],
        },
        {
          key: 'w2',
          manga: manga({ url: `${SITE}/title/1n2xq-gachiakutaa`, metadata: { hid: '1n2xq', slug: 'gachiakutaa' } }),
          chapters: [chapter('7433683', { urlNumber: '169' })],
        },
        { key: 'w3', manga: manga({ id: 'bad/id' }), chapters: [chapter('1', { urlNumber: '1' }, 'bad/id')] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        url: '/title/1n2xq',
        chapters: [
          { id: '7433683', url: '/title/1n2xq/7433683-chapter-169-pt-br' },
          { id: '7343360', url: '/title/1n2xq/7343360-chapter-167.2-pt-br' },
          { id: '4822455', url: null },
          { id: 'volume-601', url: '/title/1n2xq/volume/601' },
          { id: '7433683', url: null },
        ],
      },
      {
        key: 'w2',
        url: '/title/1n2xq-gachiakutaa',
        chapters: [{ id: '7433683', url: '/title/1n2xq-gachiakutaa/7433683-chapter-169-pt-br' }],
      },
      { key: 'w3', url: null, chapters: [{ id: '1', url: null }] },
    ]);

    const { works: roundTrip } = await offline('pt-br.mangafire').upstreamIdentity!.toLocal({
      works: [{ key: 'w1', url: works[0]!.url!, chapters: works[0]!.chapters.flatMap((entry) => (entry.url ? [{ url: entry.url }] : [])) }],
    });

    expect(roundTrip[0]!.manga?.id).toBe('1n2xq');
    expect(roundTrip[0]!.chapters.map((entry) => ('chapter' in entry ? entry.chapter.id : null))).toEqual([
      '7433683',
      '7343360',
      'volume-601',
    ]);
  });
});
