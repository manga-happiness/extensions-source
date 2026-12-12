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

describe('TopManhua.net upstream identity', () => {
  it('declares the Tachiyomi ID of TopManhua.net en versionId 1', () => {
    expect(manifest.upstream?.sourceId).toBe(tachiyomiSourceId('591e36b925991351d6dbb5d70284879e'));
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  // URL forms of a real Komikku backup.
  it('converts upstream work and chapter URLs offline', async () => {
    const { works } = await offline().toLocal({
      works: [
        {
          key: 'w1',
          url: '/manga/martial-god-regressed-to-level-2/',
          title: 'Martial God Regressed to Level 2',
          chapters: [
            { url: 'https://topmanhua.net/manga/martial-god-regressed-to-level-2/chapter-101-s3-start/?style=list', number: '101' },
            { url: 'https://topmanhua.net/manga/martial-god-regressed-to-level-2/chapter-100/?style=list' },
            { url: 'https://topmanhua.net/manga/another-work/chapter-1/?style=list', number: '1' },
            { url: 'https://example.com/manga/martial-god-regressed-to-level-2/chapter-99/?style=list' },
          ],
        },
      ],
    });

    expect(works[0]!.manga).toEqual({
      id: 'martial-god-regressed-to-level-2',
      url: 'https://topmanhua.net/manga/martial-god-regressed-to-level-2/',
      metadata: { slug: 'martial-god-regressed-to-level-2' },
      title: 'Martial God Regressed to Level 2',
    });
    expect(works[0]!.chapters).toEqual([
      {
        url: 'https://topmanhua.net/manga/martial-god-regressed-to-level-2/chapter-101-s3-start/?style=list',
        chapter: { id: 'chapter-101-s3-start' },
      },
      { url: 'https://topmanhua.net/manga/martial-god-regressed-to-level-2/chapter-100/?style=list', chapter: { id: 'chapter-100' } },
      { url: 'https://topmanhua.net/manga/another-work/chapter-1/?style=list', number: '1' },
      { url: 'https://example.com/manga/martial-god-regressed-to-level-2/chapter-99/?style=list', unmatched: true },
    ]);
  });

  it('returns unrecognized works and exports the upstream forms', async () => {
    const identity = offline();
    const { works } = await identity.toLocal({
      works: [
        { key: 'post', url: '4242', chapters: [{ url: 'chapter-1' }] },
        { key: 'host', url: 'https://example.com/manga/martial-god-regressed-to-level-2/', chapters: [] },
      ],
    });
    const back = await identity.toUpstream({
      works: [
        {
          key: 'w1',
          manga: { sourceId: manifest.id, id: 'martial-god-regressed-to-level-2', title: 'Martial God', url: '', metadata: {} },
          chapters: [
            {
              sourceId: manifest.id,
              id: 'chapter-101-s3-start',
              mangaId: 'martial-god-regressed-to-level-2',
              name: '101',
              url: '',
              metadata: {},
            },
            { sourceId: manifest.id, id: 'chapter-100', mangaId: 'martial-god-regressed-to-level-2', name: '100', url: '', metadata: {} },
          ],
        },
      ],
    });

    expect(works.map((work) => work.manga)).toEqual([null, null]);
    expect(works[0]!.chapters).toEqual([{ url: 'chapter-1', unmatched: true }]);
    expect(back.works).toEqual([
      {
        key: 'w1',
        url: '/manga/martial-god-regressed-to-level-2/',
        chapters: [
          { id: 'chapter-101-s3-start', url: 'chapter-101-s3-start' },
          { id: 'chapter-100', url: 'chapter-100' },
        ],
      },
    ]);
  });
});
