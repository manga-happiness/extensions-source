import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import { createSource } from './index.js';
import { manifest } from './manifest.js';

/** Tachiyomi source ID: first 8 bytes of an MD5 digest, sign bit cleared (the source sandbox has no node:crypto). */
const tachiyomiSourceId = (md5Hex: string) => String(BigInt('0x' + md5Hex.slice(0, 16)) & 0x7fffffffffffffffn);

const SLUG = 'o-cavaleiro-em-eterna-regressao';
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

describe('Monte Tai upstream identity', () => {
  it('declares the Tachiyomi ID of Monte Tai pt-BR versionId 1', () => {
    expect(manifest.upstream?.sourceId).toBe(tachiyomiSourceId('e71232869075f1636f242eb8aad02e3b'));
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  // URL forms of a real Komikku backup: site-relative chapter paths (upstream `encodedPath`).
  it('converts upstream work and chapter URLs offline', async () => {
    const { works } = await offline().toLocal({
      works: [
        {
          key: 'w1',
          url: `/manga/${SLUG}/`,
          chapters: [
            { url: `/manga/${SLUG}/capitulo-112/`, number: '112' },
            { url: '/manga/outra-obra/capitulo-1/', number: '1' },
            { url: '/manga/outra-obra/capitulo-2/' },
          ],
        },
      ],
    });

    expect(works[0]!.manga).toEqual({ id: SLUG, url: `https://montetaiscanlator.xyz/manga/${SLUG}/`, metadata: { slug: SLUG } });
    expect(works[0]!.chapters).toEqual([
      { url: `/manga/${SLUG}/capitulo-112/`, chapter: { id: 'capitulo-112' } },
      { url: '/manga/outra-obra/capitulo-1/', number: '1' },
      { url: '/manga/outra-obra/capitulo-2/', unmatched: true },
    ]);
  });

  it('returns unrecognized works and exports the chapter paths', async () => {
    const identity = offline();
    const { works } = await identity.toLocal({ works: [{ key: 'post', url: '77', chapters: [] }] });
    const back = await identity.toUpstream({
      works: [
        {
          key: 'w1',
          manga: { sourceId: manifest.id, id: SLUG, title: 'Cavaleiro', url: '', metadata: {} },
          chapters: [{ sourceId: manifest.id, id: 'capitulo-112', mangaId: SLUG, name: 'Capítulo 112', url: '', metadata: {} }],
        },
      ],
    });

    expect(works[0]!.manga).toBeNull();
    expect(back.works).toEqual([
      { key: 'w1', url: `/manga/${SLUG}/`, chapters: [{ id: 'capitulo-112', url: `/manga/${SLUG}/capitulo-112/` }] },
    ]);
  });
});
