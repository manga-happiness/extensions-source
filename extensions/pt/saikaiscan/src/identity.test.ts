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

describe('Saikai Scan upstream identity', () => {
  it('declares the Tachiyomi ID of Saikai Scan pt-BR versionId 1', () => {
    expect(manifest.upstream?.sourceId).toBe(tachiyomiSourceId('03cb1af62c3ce8a3cb348ba360ffd9f7'));
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  // URL forms taken from a real Komikku backup.
  it('converts comic and release URLs', async () => {
    const { works } = await offline().toLocal({
      works: [
        {
          key: 'w1',
          url: '/comics/contos-de-demonios-e-deuses',
          title: 'Contos de Demônios e Deuses',
          chapters: [
            { url: '/ler/comics/contos-de-demonios-e-deuses/69552/capitulo-495', number: '495' },
            { url: '/ler/comics/contos-de-demonios-e-deuses/69417/capitulo-4945' },
            { url: '/ler/comics/outra-obra/1/capitulo-1', number: '1' },
            { url: '/leitor/contos-de-demonios-e-deuses/3', number: '3' },
            { url: '/leitor/contos-de-demonios-e-deuses/2' },
          ],
        },
      ],
    });

    expect(works[0]).toEqual({
      key: 'w1',
      manga: {
        id: 'contos-de-demonios-e-deuses',
        url: 'https://housesaikai.net/comics/contos-de-demonios-e-deuses',
        metadata: { slug: 'contos-de-demonios-e-deuses' },
        title: 'Contos de Demônios e Deuses',
      },
      chapters: [
        { url: '/ler/comics/contos-de-demonios-e-deuses/69552/capitulo-495', chapter: { id: '69552' } },
        { url: '/ler/comics/contos-de-demonios-e-deuses/69417/capitulo-4945', chapter: { id: '69417' } },
        { url: '/ler/comics/outra-obra/1/capitulo-1', unmatched: true },
        { url: '/leitor/contos-de-demonios-e-deuses/3', number: '3' },
        { url: '/leitor/contos-de-demonios-e-deuses/2', unmatched: true },
      ],
    });
  });

  it('accepts absolute URLs of the site origins and returns other forms unrecognized', async () => {
    const { works } = await offline().toLocal({
      works: [
        {
          key: 'a',
          url: 'https://saikaiscans.net/comics/contos-de-demonios-e-deuses',
          chapters: [{ url: 'https://housesaikai.net/ler/comics/contos-de-demonios-e-deuses/69552/capitulo-495' }],
        },
        { key: 'b', url: 'https://example.com/comics/contos-de-demonios-e-deuses', chapters: [{ url: '/ler/comics/x/1/y' }] },
        { key: 'c', url: '/novels/contos-de-demonios-e-deuses', chapters: [] },
      ],
    });

    expect(works).toEqual([
      expect.objectContaining({
        key: 'a',
        manga: expect.objectContaining({ id: 'contos-de-demonios-e-deuses' }),
        chapters: [{ url: 'https://housesaikai.net/ler/comics/contos-de-demonios-e-deuses/69552/capitulo-495', chapter: { id: '69552' } }],
      }),
      { key: 'b', manga: null, chapters: [{ url: '/ler/comics/x/1/y', unmatched: true }] },
      { key: 'c', manga: null, chapters: [] },
    ]);
  });

  it('exports the upstream form from release slugs and nothing it cannot rebuild', async () => {
    const manga = {
      sourceId: 'pt.saikaiscan',
      id: 'contos-de-demonios-e-deuses',
      title: 'Contos',
      url: 'https://housesaikai.net/comics/contos-de-demonios-e-deuses',
      metadata: { slug: 'contos-de-demonios-e-deuses' },
    };
    const chapter = { sourceId: 'pt.saikaiscan', mangaId: manga.id, name: 'Capítulo', metadata: {} };
    const back = await offline().toUpstream({
      works: [
        {
          key: 'w1',
          manga,
          chapters: [
            { ...chapter, id: '69552', url: '', metadata: { releaseSlug: 'capitulo-495' } },
            { ...chapter, id: '69417', url: 'https://housesaikai.net/ler/comics/contos-de-demonios-e-deuses/69417/capitulo-4945' },
            { ...chapter, id: '69000', url: '' },
          ],
        },
      ],
    });

    expect(back.works).toEqual([
      {
        key: 'w1',
        url: '/comics/contos-de-demonios-e-deuses',
        chapters: [
          { id: '69552', url: '/ler/comics/contos-de-demonios-e-deuses/69552/capitulo-495' },
          { id: '69417', url: '/ler/comics/contos-de-demonios-e-deuses/69417/capitulo-4945' },
          { id: '69000', url: null },
        ],
      },
    ]);
  });
});
