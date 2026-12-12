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

describe('Mugiwaras Oficial upstream identity', () => {
  it('declares the Tachiyomi ID of Mugiwaras Oficial pt-BR versionId 2', () => {
    expect(manifest.upstream?.sourceId).toBe(tachiyomiSourceId('cd2975203e324bdcb2ec0ef29aec8de8'));
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  it('accepts the IDs of earlier upstream versions', () => {
    expect(manifest.acceptedUpstreamSourceIds).toEqual(['2079534153507614534']);
  });

  it('returns version 1 (Madara, mugiwarasoficial.com) works as unrecognized', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: '/manga/kagurabachi/',
          title: 'Kagurabachi',
          chapters: [
            { url: 'https://mugiwarasoficial.com/manga/kagurabachi/capitulo-122/?style=list', number: '122' },
            { url: 'https://mugiwarasoficial.com/manga/kagurabachi/capitulo-121/?style=list', number: '121' },
          ],
        },
        {
          key: 'w2',
          url: '/manga/eleceed/',
          chapters: [{ url: 'https://mugiwarasoficial.com/manga/eleceed/capitulo-337/?style=list', number: '337' }],
        },
        { key: 'w3', url: 'https://mugiwarasoficial.com/manga/eleceed/', chapters: [] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        manga: null,
        chapters: [
          { url: 'https://mugiwarasoficial.com/manga/kagurabachi/capitulo-122/?style=list', unmatched: true },
          { url: 'https://mugiwarasoficial.com/manga/kagurabachi/capitulo-121/?style=list', unmatched: true },
        ],
      },
      {
        key: 'w2',
        manga: null,
        chapters: [{ url: 'https://mugiwarasoficial.com/manga/eleceed/capitulo-337/?style=list', unmatched: true }],
      },
      { key: 'w3', manga: null, chapters: [] },
    ]);
  });

  it('converts the current (Aurora) form in both directions', async () => {
    const source = offline();
    const { works } = await source.upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: 'kagurabachi',
          title: 'Kagurabachi',
          chapters: [
            { url: 'cmf0a1b2c3', number: '122' },
            { url: 'https://mugiwarasoficial.org/manga/kagurabachi/121', number: '121' },
          ],
        },
        { key: 'w2', url: 'https://mugiwarasoficial.org/manhwa/eleceed', chapters: [{ url: 'cmf0d4e5f6' }] },
        { key: 'w3', url: 'https://example.com/manga/eleceed', chapters: [] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        manga: { id: 'kagurabachi', metadata: { slug: 'kagurabachi' }, title: 'Kagurabachi' },
        chapters: [
          { url: 'cmf0a1b2c3', chapter: { id: 'cmf0a1b2c3' } },
          { url: 'https://mugiwarasoficial.org/manga/kagurabachi/121', number: '121' },
        ],
      },
      {
        key: 'w2',
        manga: {
          id: 'eleceed',
          url: 'https://mugiwarasoficial.org/manhwa/eleceed',
          metadata: { slug: 'eleceed', type: 'manhwa' },
        },
        chapters: [{ url: 'cmf0d4e5f6', chapter: { id: 'cmf0d4e5f6' } }],
      },
      { key: 'w3', manga: null, chapters: [] },
    ]);
    const back = await source.upstreamIdentity!.toUpstream({
      works: [
        {
          key: 'w1',
          manga: {
            sourceId: 'pt.mugiwarasoficial',
            id: 'kagurabachi',
            title: 'Kagurabachi',
            url: 'https://mugiwarasoficial.org/manga/kagurabachi',
            metadata: { slug: 'kagurabachi', type: 'manga' },
          },
          chapters: [
            {
              sourceId: 'pt.mugiwarasoficial',
              id: 'cmf0a1b2c3',
              mangaId: 'kagurabachi',
              name: 'Capítulo 122',
              number: '122',
              url: 'https://mugiwarasoficial.org/manga/kagurabachi/122',
              metadata: { id: 'cmf0a1b2c3', number: '122', slug: 'kagurabachi', type: 'manga' },
            },
          ],
        },
      ],
    });

    expect(back.works).toEqual([{ key: 'w1', url: 'kagurabachi', chapters: [{ id: 'cmf0a1b2c3', url: 'cmf0a1b2c3' }] }]);
  });
});
