// SPDX-License-Identifier: Apache-2.0
// Tests of the port of Keiyoushi extensions-source, src/en/vortexscans and lib-multisrc/iken, ef952a64df831c33c29c276d9c283b4cd7633ce1.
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
  );

describe('Vortex Scans upstream identity', () => {
  it('declares the Tachiyomi ID of Vortex Scans en versionId 1', () => {
    expect(manifest.upstream?.sourceId).toBe(tachiyomiSourceId('a3856b5e432b7dbfc7f50db9cdad8b22'));
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  it('converts the backup work and chapter URLs offline', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: 'tog-urek-mazino#352',
          chapters: [{ url: '/series/tog-urek-mazino/chapter-28#21853' }, { url: '/series/tog-urek-mazino/chapter-27#21760' }],
        },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        manga: { id: '352', url: 'https://vortexscans.org/series/tog-urek-mazino', metadata: { id: '352', slug: 'tog-urek-mazino' } },
        chapters: [
          { url: '/series/tog-urek-mazino/chapter-28#21853', chapter: { id: '21853' } },
          { url: '/series/tog-urek-mazino/chapter-27#21760', chapter: { id: '21760' } },
        ],
      },
    ]);
  });

  it('returns other URL forms as unrecognized', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        { key: 'w1', url: '/series/tog-urek-mazino', chapters: [{ url: '/series/tog-urek-mazino/chapter-28#21853' }] },
        { key: 'w2', url: 'tog-urek-mazino#352', chapters: [{ url: '/series/tog-urek-mazino/chapter-28', number: '28' }] },
      ],
    });

    expect(works).toEqual([
      { key: 'w1', manga: null, chapters: [{ url: '/series/tog-urek-mazino/chapter-28#21853', unmatched: true }] },
      {
        key: 'w2',
        manga: { id: '352', url: 'https://vortexscans.org/series/tog-urek-mazino', metadata: { id: '352', slug: 'tog-urek-mazino' } },
        chapters: [{ url: '/series/tog-urek-mazino/chapter-28', unmatched: true }],
      },
    ]);
  });

  it('converts local references back to the backup URL forms', async () => {
    const { works } = await offline().upstreamIdentity!.toUpstream({
      works: [
        {
          key: 'w1',
          manga: {
            sourceId: manifest.id,
            id: '352',
            title: 'Synthetic Tower Side Story',
            url: 'https://vortexscans.org/series/tog-urek-mazino',
            metadata: { id: '352', slug: 'tog-urek-mazino' },
          },
          chapters: [
            {
              sourceId: manifest.id,
              id: '21853',
              mangaId: '352',
              name: 'Chapter 28',
              url: 'https://vortexscans.org/series/tog-urek-mazino/chapter-28',
              metadata: { id: '21853', seriesSlug: 'tog-urek-mazino', slug: 'chapter-28' },
            },
            {
              sourceId: manifest.id,
              id: '21760',
              mangaId: '352',
              name: 'Chapter 27',
              url: 'https://vortexscans.org/series/tog-urek-mazino/chapter-27',
              metadata: { id: '21760', seriesSlug: 'tog-urek-mazino', slug: 'chapter-27' },
            },
          ],
        },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        url: 'tog-urek-mazino#352',
        chapters: [
          { id: '21853', url: '/series/tog-urek-mazino/chapter-28#21853' },
          { id: '21760', url: '/series/tog-urek-mazino/chapter-27#21760' },
        ],
      },
    ]);
  });
});
