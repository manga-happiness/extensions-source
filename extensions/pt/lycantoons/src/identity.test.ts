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

describe('Lycan Toons upstream identity', () => {
  it('declares the Tachiyomi ID of Lycan Toons pt-BR versionId 1', () => {
    expect(manifest.upstream?.sourceId).toBe(tachiyomiSourceId('fe86b9e55d83c1f3bf8e213700e9b843'));
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  it('converts the backup URL forms of works and chapters', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: '/series/contrato-mercenario',
          title: 'Contrato Mercenário',
          chapters: [
            { url: '/series/contrato-mercenario/280?pages=13' },
            { url: '/series/contrato-mercenario/279?pages=12', number: '279' },
          ],
        },
        { key: 'w2', url: '/series/veletric', chapters: [{ url: '/series/veletric/388' }] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        manga: {
          id: 'contrato-mercenario',
          url: 'https://lycantoons.com/series/contrato-mercenario',
          metadata: { slug: 'contrato-mercenario' },
          title: 'Contrato Mercenário',
        },
        chapters: [
          { url: '/series/contrato-mercenario/280?pages=13', chapter: { id: '280' } },
          { url: '/series/contrato-mercenario/279?pages=12', chapter: { id: '279' } },
        ],
      },
      {
        key: 'w2',
        manga: { id: 'veletric', url: 'https://lycantoons.com/series/veletric', metadata: { slug: 'veletric' } },
        chapters: [{ url: '/series/veletric/388', chapter: { id: '388' } }],
      },
    ]);
  });

  it('accepts absolute site URLs and returns other forms as unmatched or by number', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: 'https://lycantoons.com/series/veletric/',
          chapters: [
            { url: 'https://www.lycantoons.com/series/veletric/12.5' },
            { url: '/series/outra-obra/388', number: '388' },
            { url: '/series/outra-obra/389' },
            { url: 'https://example.com/series/veletric/1', number: '1' },
          ],
        },
        { key: 'w2', url: '/manga/veletric', chapters: [{ url: '/series/veletric/388', number: '388' }] },
        { key: 'w3', url: 'https://example.com/series/veletric', chapters: [] },
        { key: 'w4', url: '/series/veletric/388', chapters: [] },
      ],
    });

    expect(works[0]!.manga?.id).toBe('veletric');
    expect(works[0]!.chapters).toEqual([
      { url: 'https://www.lycantoons.com/series/veletric/12.5', chapter: { id: '12.5' } },
      { url: '/series/outra-obra/388', number: '388' },
      { url: '/series/outra-obra/389', unmatched: true },
      { url: 'https://example.com/series/veletric/1', unmatched: true },
    ]);
    expect(works[1]).toEqual({ key: 'w2', manga: null, chapters: [{ url: '/series/veletric/388', unmatched: true }] });
    expect(works[2]!.manga).toBeNull();
    expect(works[3]!.manga).toBeNull();
  });

  it('exports the upstream form with the recorded page count', async () => {
    const { works } = await offline().upstreamIdentity!.toUpstream({
      works: [
        {
          key: 'w1',
          manga: {
            sourceId: 'pt.lycantoons',
            id: 'contrato-mercenario',
            title: 'Contrato',
            url: '',
            metadata: { slug: 'contrato-mercenario' },
          },
          chapters: [
            {
              sourceId: 'pt.lycantoons',
              id: '280',
              mangaId: 'contrato-mercenario',
              name: 'Capítulo 280',
              url: '',
              metadata: { pageCount: 13 },
            },
            { sourceId: 'pt.lycantoons', id: '279', mangaId: 'contrato-mercenario', name: 'Capítulo 279', url: '', metadata: {} },
            { sourceId: 'pt.lycantoons', id: '1', mangaId: 'other', name: 'Capítulo 1', url: '', metadata: {} },
          ],
        },
        { key: 'w2', manga: { sourceId: 'pt.lycantoons', id: 'a/b', title: 'x', url: '', metadata: {} }, chapters: [] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        url: '/series/contrato-mercenario',
        chapters: [
          { id: '280', url: '/series/contrato-mercenario/280?pages=13' },
          { id: '279', url: '/series/contrato-mercenario/279' },
          { id: '1', url: null },
        ],
      },
      { key: 'w2', url: null, chapters: [] },
    ]);
  });
});
