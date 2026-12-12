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

describe('Manga Livre.to upstream identity', () => {
  it('declares the Tachiyomi ID of Manga Livre.to pt-BR versionId 1', () => {
    expect(manifest.upstream?.sourceId).toBe(tachiyomiSourceId('11ca3b26d6690052e58fdceff728765a'));
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  // URL forms of a real Komikku backup: bare chapter slugs and older absolute `?style=list` URLs.
  it('converts upstream work and chapter URLs offline', async () => {
    const { works } = await offline().toLocal({
      works: [
        { key: 'solo', url: '/manga/solo-leveling-ragnarok/', chapters: [{ url: 'capitulo-68' }] },
        {
          key: 'baskerville',
          url: '/manga/revenge-of-the-baskerville-bloodhound/',
          title: 'Revenge of the Baskerville Bloodhound',
          chapters: [
            { url: 'https://mangalivre.to/manga/revenge-of-the-baskerville-bloodhound/capitulo-137/?style=list' },
            { url: 'https://mangalivre.to/manga/solo-leveling-ragnarok/capitulo-1/?style=list', number: '1' },
            { url: 'https://mangalivre.net/manga/revenge-of-the-baskerville-bloodhound/capitulo-136/' },
          ],
        },
      ],
    });

    expect(works[0]).toEqual({
      key: 'solo',
      manga: {
        id: 'solo-leveling-ragnarok',
        url: 'https://mangalivre.to/manga/solo-leveling-ragnarok/',
        metadata: { slug: 'solo-leveling-ragnarok' },
      },
      chapters: [{ url: 'capitulo-68', chapter: { id: 'capitulo-68' } }],
    });
    expect(works[1]!.manga).toEqual({
      id: 'revenge-of-the-baskerville-bloodhound',
      url: 'https://mangalivre.to/manga/revenge-of-the-baskerville-bloodhound/',
      metadata: { slug: 'revenge-of-the-baskerville-bloodhound' },
      title: 'Revenge of the Baskerville Bloodhound',
    });
    expect(works[1]!.chapters).toEqual([
      {
        url: 'https://mangalivre.to/manga/revenge-of-the-baskerville-bloodhound/capitulo-137/?style=list',
        chapter: { id: 'capitulo-137' },
      },
      { url: 'https://mangalivre.to/manga/solo-leveling-ragnarok/capitulo-1/?style=list', number: '1' },
      { url: 'https://mangalivre.net/manga/revenge-of-the-baskerville-bloodhound/capitulo-136/', unmatched: true },
    ]);
  });

  it('returns unrecognized works and exports the upstream forms', async () => {
    const identity = offline();
    const { works } = await identity.toLocal({
      works: [
        { key: 'post', url: '31337', chapters: [{ url: 'capitulo-1', number: '1' }] },
        { key: 'other', url: '/manga-genre/acao/', chapters: [] },
      ],
    });
    const back = await identity.toUpstream({
      works: [
        {
          key: 'solo',
          manga: { sourceId: manifest.id, id: 'solo-leveling-ragnarok', title: 'Solo', url: '', metadata: {} },
          chapters: [
            { sourceId: manifest.id, id: 'capitulo-68', mangaId: 'solo-leveling-ragnarok', name: 'Capítulo 68', url: '', metadata: {} },
          ],
        },
      ],
    });

    expect(works.map((work) => work.manga)).toEqual([null, null]);
    expect(works[0]!.chapters).toEqual([{ url: 'capitulo-1', unmatched: true }]);
    expect(back.works).toEqual([
      { key: 'solo', url: '/manga/solo-leveling-ragnarok/', chapters: [{ id: 'capitulo-68', url: 'capitulo-68' }] },
    ]);
  });
});
