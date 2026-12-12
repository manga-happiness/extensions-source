import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import { sources } from './index.js';

/** Tachiyomi source ID: first 8 bytes of MD5(`name.lowercase()/lang/versionId`), sign bit cleared. */
const tachiyomiSourceId = (md5Hex: string) => String(BigInt('0x' + md5Hex.slice(0, 16)) & 0x7fffffffffffffffn);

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

describe('MANGA Plus upstream identity', () => {
  // Confirmed against a real Komikku backup (2026-12-03), whose MANGA Plus pt-BR works carry this source ID.
  it('declares the Tachiyomi ID of each upstream language', () => {
    // MD5(`manga plus by shueisha/pt-BR/1`).
    expect(sources['pt.mangaplus']!.manifest.upstream?.sourceId).toBe(tachiyomiSourceId('afcde6732ca2bed5723156bbae674704'));
    expect(sources['pt.mangaplus']!.manifest.upstream?.sourceId).toBe('3444662672352788181');
    expect(new Set(Object.values(sources).map((source) => source.manifest.upstream?.sourceId)).size).toBe(Object.keys(sources).length);

    for (const source of Object.values(sources)) expect(source.manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  it('converts URLs taken from a real Komikku backup', async () => {
    const { works } = await offline('pt.mangaplus').upstreamIdentity!.toLocal({
      works: [{ key: 'w1', url: '#/titles/100149', title: 'One Piece', chapters: [{ url: '#/viewer/1009176' }, { url: '#/viewer/abc' }] }],
    });

    expect(works[0]!.manga).toEqual({
      id: '100149',
      url: 'https://mangaplus.shueisha.co.jp/titles/100149',
      metadata: { titleId: '100149' },
      title: 'One Piece',
    });
    expect(works[0]!.chapters).toEqual([
      { url: '#/viewer/1009176', chapter: { id: '1009176' } },
      { url: '#/viewer/abc', unmatched: true },
    ]);
  });

  it('returns unrecognized works and converts local references back', async () => {
    const source = offline('en.mangaplus');
    const { works } = await source.upstreamIdentity!.toLocal({ works: [{ key: 'w1', url: '/titles/100149', chapters: [] }] });
    const back = await source.upstreamIdentity!.toUpstream({
      works: [
        {
          key: 'w1',
          manga: { sourceId: 'en.mangaplus', id: '100149', title: 'One Piece', url: '' },
          chapters: [{ sourceId: 'en.mangaplus', id: '1009176', mangaId: '100149', name: 'Chapter', url: '' }],
        },
      ],
    });

    expect(works[0]!.manga).toBeNull();
    expect(back.works).toEqual([{ key: 'w1', url: '#/titles/100149', chapters: [{ id: '1009176', url: '#/viewer/1009176' }] }]);
  });
});
