import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import { createSource } from './index.js';
import { manifest } from './manifest.js';

/** Tachiyomi source ID: first 8 bytes of an MD5 digest, sign bit cleared (the source sandbox has no node:crypto). */
const tachiyomiSourceId = (md5Hex: string) => String(BigInt('0x' + md5Hex.slice(0, 16)) & 0x7fffffffffffffffn);

const offline = () =>
  createSource(
    createDefaultContext({
      http: {
        request: async () => {
          throw new Error('Offline identity must not use the network');
        },
      },
    }),
  ).upstreamIdentity!;

describe('Yomu Mangás upstream identity', () => {
  it('declares the Tachiyomi ID of Yomu Mangás pt-BR versionId 1', () => {
    expect(manifest.upstream?.sourceId).toBe(tachiyomiSourceId('16b7a119a1f6c35683dda67d2ce8f70d'));
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  // URL forms taken from a real Komikku backup.
  it('converts the current `<id>#<slug>` work form and its chapters', async () => {
    const { works } = await offline().toLocal({
      works: [
        {
          key: 'w1',
          url: '87#o-figurante-da-novel',
          title: 'O Figurante da Novel',
          chapters: [{ url: '/mangas/87/o-figurante-da-novel/175', number: '175' }, { url: '/mangas/87/o-figurante-da-novel/174' }],
        },
      ],
    });

    expect(works[0]).toEqual({
      key: 'w1',
      manga: {
        id: '87',
        url: 'https://yomumangas.com/mangas/87/o-figurante-da-novel',
        metadata: { slug: 'o-figurante-da-novel' },
        title: 'O Figurante da Novel',
      },
      chapters: [
        { url: '/mangas/87/o-figurante-da-novel/175', chapter: { id: '175' } },
        { url: '/mangas/87/o-figurante-da-novel/174', chapter: { id: '174' } },
      ],
    });
  });

  it('converts the site path work form of earlier backups', async () => {
    const { works } = await offline().toLocal({
      works: [
        {
          key: 'w2',
          url: '/mangas/90/bireomeogeul-hwansaeng',
          chapters: [
            { url: '/mangas/90/bireomeogeul-hwansaeng/81.0' },
            { url: '/mangas/91/outra-obra/1', number: '1' },
            { url: 'https://example.com/mangas/90/bireomeogeul-hwansaeng/80' },
            { url: '/leitor/90/80', number: '80' },
          ],
        },
      ],
    });

    expect(works[0]!.manga).toEqual({
      id: '90',
      url: 'https://yomumangas.com/mangas/90/bireomeogeul-hwansaeng',
      metadata: { slug: 'bireomeogeul-hwansaeng' },
    });
    expect(works[0]!.chapters).toEqual([
      { url: '/mangas/90/bireomeogeul-hwansaeng/81.0', chapter: { id: '81.0' } },
      { url: '/mangas/91/outra-obra/1', unmatched: true },
      { url: 'https://example.com/mangas/90/bireomeogeul-hwansaeng/80', unmatched: true },
      { url: '/leitor/90/80', number: '80' },
    ]);
  });

  it('returns other URL forms unrecognized', async () => {
    const { works } = await offline().toLocal({
      works: [
        { key: 'a', url: '/manga/o-figurante-da-novel', chapters: [{ url: '/mangas/87/o-figurante-da-novel/175' }] },
        { key: 'b', url: 'abc#slug', chapters: [] },
        { key: 'c', url: 'https://example.com/mangas/87/o-figurante-da-novel', chapters: [] },
      ],
    });

    expect(works).toEqual([
      { key: 'a', manga: null, chapters: [{ url: '/mangas/87/o-figurante-da-novel/175', unmatched: true }] },
      { key: 'b', manga: null, chapters: [] },
      { key: 'c', manga: null, chapters: [] },
    ]);
  });

  it('exports the current upstream form and round-trips the backup URLs', async () => {
    const identity = offline();
    const local = await identity.toLocal({
      works: [
        { key: 'w1', url: '87#o-figurante-da-novel', chapters: [{ url: '/mangas/87/o-figurante-da-novel/175' }] },
        { key: 'w2', url: '/mangas/90/bireomeogeul-hwansaeng', chapters: [{ url: '/mangas/90/bireomeogeul-hwansaeng/81.0' }] },
      ],
    });
    const back = await identity.toUpstream({
      works: local.works.map((work) => ({
        key: work.key,
        manga: { sourceId: 'pt.yomumangas', title: 'Title', url: '', metadata: {}, ...work.manga! },
        chapters: work.chapters.map((chapter) => ({
          sourceId: 'pt.yomumangas',
          id: 'chapter' in chapter ? chapter.chapter.id : '',
          mangaId: work.manga!.id,
          name: 'Capítulo',
          url: '',
          metadata: {},
        })),
      })),
    });

    expect(back.works).toEqual([
      { key: 'w1', url: '87#o-figurante-da-novel', chapters: [{ id: '175', url: '/mangas/87/o-figurante-da-novel/175' }] },
      { key: 'w2', url: '90#bireomeogeul-hwansaeng', chapters: [{ id: '81.0', url: '/mangas/90/bireomeogeul-hwansaeng/81.0' }] },
    ]);
  });

  it('exports nothing it cannot rebuild exactly', async () => {
    const back = await offline().toUpstream({
      works: [
        {
          key: 'w1',
          manga: { sourceId: 'pt.yomumangas', id: '87', title: 'Title', url: 'https://yomumangas.com/mangas/87', metadata: {} },
          chapters: [{ sourceId: 'pt.yomumangas', id: '1', mangaId: '87', name: 'Capítulo 1', url: '', metadata: {} }],
        },
        {
          key: 'w2',
          manga: { sourceId: 'pt.yomumangas', id: '87', title: 'Title', url: 'https://yomumangas.com/mangas/87/slug', metadata: {} },
          chapters: [{ sourceId: 'pt.yomumangas', id: '1', mangaId: '88', name: 'Capítulo 1', url: '', metadata: {} }],
        },
      ],
    });

    expect(back.works).toEqual([
      { key: 'w1', url: null, chapters: [{ id: '1', url: null }] },
      { key: 'w2', url: '87#slug', chapters: [{ id: '1', url: null }] },
    ]);
  });
});
