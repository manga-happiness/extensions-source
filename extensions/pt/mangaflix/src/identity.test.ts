import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import { createSource } from './index.js';
import { manifest } from './manifest.js';

/**
 * Tachiyomi source ID: first 8 bytes of MD5(`name.lowercase()/lang/versionId`), sign bit cleared.
 * MD5(`mangaflix/pt-BR/1`) = de8d1fcb438878bccaf5705a7f3acbb4 (the source sandbox has no node:crypto).
 */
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

describe('MangaFlix upstream identity', () => {
  // Confirmed against a real Komikku backup (2026-12-03), whose MangaFlix works carry this source ID.
  it('declares the Tachiyomi ID of the pinned extension (name MangaFlix, pt-BR, versionId 1)', () => {
    expect(manifest.upstream?.sourceId).toBe('6813136769153267900');
    expect(tachiyomiSourceId('de8d1fcb438878bccaf5705a7f3acbb4')).toBe(manifest.upstream?.sourceId);
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  it('converts URLs taken from a real Komikku backup', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: '/br/manga/6515ef1229c6a805b152ba88',
          chapters: [{ url: '/br/manga/698d1927709a2fffaa2fa071', number: '188' }],
        },
      ],
    });

    expect(works[0]!.manga?.id).toBe('6515ef1229c6a805b152ba88');
    expect(works[0]!.chapters).toEqual([{ url: '/br/manga/698d1927709a2fffaa2fa071', chapter: { id: '698d1927709a2fffaa2fa071' } }]);
  });

  it('converts upstream work and chapter URLs both ways without the network', async () => {
    const source = offline();
    const work = '/br/manga/65a1b2c3d4e5f60718293a4b';
    const chapter = '/br/manga/65a1b2c3d4e5f60718293a5c';
    const local = await source.upstreamIdentity!.toLocal({
      works: [
        { key: 'w1', url: work, title: 'Obra', chapters: [{ url: chapter, number: '12.5' }, { url: '/manga/other' }] },
        { key: 'w2', url: 'https://mangaflix.net/br/manga/65a1b2c3d4e5f60718293a4b', chapters: [] },
      ],
    });

    expect(local.works).toEqual([
      {
        key: 'w1',
        manga: {
          id: '65a1b2c3d4e5f60718293a4b',
          url: 'https://mangaflix.net/br/manga/65a1b2c3d4e5f60718293a4b',
          metadata: { upstreamId: '65a1b2c3d4e5f60718293a4b' },
          title: 'Obra',
        },
        chapters: [
          { url: chapter, chapter: { id: '65a1b2c3d4e5f60718293a5c' } },
          { url: '/manga/other', unmatched: true },
        ],
      },
      { key: 'w2', manga: null, chapters: [] },
    ]);

    const upstream = await source.upstreamIdentity!.toUpstream({
      works: [
        {
          key: 'w1',
          manga: {
            sourceId: manifest.id,
            id: '65a1b2c3d4e5f60718293a4b',
            title: 'Obra',
            url: 'https://mangaflix.net/br/manga/65a1b2c3d4e5f60718293a4b',
            metadata: {},
          },
          chapters: [
            {
              sourceId: manifest.id,
              id: '65a1b2c3d4e5f60718293a5c',
              mangaId: '65a1b2c3d4e5f60718293a4b',
              name: 'Capítulo 12.5',
              url: 'https://mangaflix.net/br/manga/65a1b2c3d4e5f60718293a5c',
              metadata: {},
            },
          ],
        },
      ],
    });

    expect(upstream.works).toEqual([{ key: 'w1', url: work, chapters: [{ id: '65a1b2c3d4e5f60718293a5c', url: chapter }] }]);
  });
});
