import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { Chapter } from '@manga-happiness/extractor-sdk';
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
  );

const chapter = (mangaId: string, id: string): Chapter => ({
  sourceId: manifest.id,
  id,
  mangaId,
  name: `Chapter ${id}`,
  number: id,
  url: `https://asurascans.com/comics/${mangaId}-a1b2c3d4/chapter/${id}`,
  metadata: { mangaSlug: `${mangaId}-a1b2c3d4` },
});

describe('Asura Scans upstream identity', () => {
  it('declares the Tachiyomi ID of Asura Scans en versionId 1', () => {
    expect(manifest.upstream?.sourceId).toBe(tachiyomiSourceId('d6b4bb1f89c84db65c118bd8529043fc'));
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  it('converts the backup URL forms to local works and chapters without the network', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: '/series/pick-me-up-infinite-gacha',
          title: 'Pick Me Up',
          chapters: [
            { url: '/series/pick-me-up-infinite-gacha/chapter/177', number: '177' },
            { url: '/series/pick-me-up-infinite-gacha/chapter/176', number: '176' },
          ],
        },
        {
          key: 'w2',
          url: '/series/the-novels-extra-remake',
          chapters: [{ url: '/series/the-novels-extra-remake/chapter/143', number: '143' }],
        },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        manga: {
          id: 'pick-me-up-infinite-gacha',
          url: 'https://asurascans.com/comics/pick-me-up-infinite-gacha',
          metadata: {},
          title: 'Pick Me Up',
        },
        chapters: [
          { url: '/series/pick-me-up-infinite-gacha/chapter/177', chapter: { id: '177' } },
          { url: '/series/pick-me-up-infinite-gacha/chapter/176', chapter: { id: '176' } },
        ],
      },
      {
        key: 'w2',
        manga: { id: 'the-novels-extra-remake', url: 'https://asurascans.com/comics/the-novels-extra-remake', metadata: {} },
        chapters: [{ url: '/series/the-novels-extra-remake/chapter/143', chapter: { id: '143' } }],
      },
    ]);
  });

  it('returns other URL forms as unmatched', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: '/series/pick-me-up-infinite-gacha',
          chapters: [
            { url: '/series/the-novels-extra-remake/chapter/143', number: '143' },
            { url: '/comics/pick-me-up-infinite-gacha-a1b2c3d4/chapter/177', number: '177' },
            { url: '/series/pick-me-up-infinite-gacha/chapter/', number: '1' },
          ],
        },
        { key: 'w2', url: 'https://asurascans.com/series/the-novels-extra-remake', chapters: [] },
        { key: 'w3', url: '/comics/the-novels-extra-remake-a1b2c3d4', chapters: [{ url: '/series/x/chapter/1' }] },
        { key: 'w4', url: '/manga/123-old-series/', chapters: [] },
      ],
    });

    expect(works[0]!.chapters).toEqual([
      { url: '/series/the-novels-extra-remake/chapter/143', unmatched: true },
      { url: '/comics/pick-me-up-infinite-gacha-a1b2c3d4/chapter/177', unmatched: true },
      { url: '/series/pick-me-up-infinite-gacha/chapter/', unmatched: true },
    ]);
    expect(works.slice(1)).toEqual([
      { key: 'w2', manga: null, chapters: [] },
      { key: 'w3', manga: null, chapters: [{ url: '/series/x/chapter/1', unmatched: true }] },
      { key: 'w4', manga: null, chapters: [] },
    ]);
  });

  it('converts local works and chapters back to the upstream URL forms', async () => {
    const work = (id: string, chapters: Chapter[]) => ({
      key: id,
      manga: {
        sourceId: manifest.id,
        id,
        title: id,
        url: `https://asurascans.com/comics/${id}-a1b2c3d4`,
        metadata: { slug: `${id}-a1b2c3d4` },
      },
      chapters,
    });
    const { works } = await offline().upstreamIdentity!.toUpstream({
      works: [
        work('pick-me-up-infinite-gacha', [chapter('pick-me-up-infinite-gacha', '177'), chapter('pick-me-up-infinite-gacha', '176')]),
        work('the-novels-extra-remake', [chapter('the-novels-extra-remake', '143'), chapter('pick-me-up-infinite-gacha', '1')]),
      ],
    });

    expect(works).toEqual([
      {
        key: 'pick-me-up-infinite-gacha',
        url: '/series/pick-me-up-infinite-gacha',
        chapters: [
          { id: '177', url: '/series/pick-me-up-infinite-gacha/chapter/177' },
          { id: '176', url: '/series/pick-me-up-infinite-gacha/chapter/176' },
        ],
      },
      {
        key: 'the-novels-extra-remake',
        url: '/series/the-novels-extra-remake',
        chapters: [
          { id: '143', url: '/series/the-novels-extra-remake/chapter/143' },
          { id: '1', url: null },
        ],
      },
    ]);
  });
});
