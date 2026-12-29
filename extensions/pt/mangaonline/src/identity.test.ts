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

describe('Manga Online upstream identity', () => {
  it('declares the Tachiyomi ID of Manga Online pt-BR versionId 3', () => {
    expect(manifest.upstream?.sourceId).toBe(tachiyomiSourceId('9f46645512b2b67e18a294ebcc87bdd3'));
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  it('accepts the IDs of earlier upstream versions', () => {
    expect(manifest.acceptedUpstreamSourceIds).toEqual(['3930085636692943299', '7203957529449460928']);
  });

  it('converts the current versionId 3 form', async () => {
    const { works } = await offline().toLocal({
      works: [
        {
          key: 'w1',
          url: '/manga/fixture-work-one/',
          chapters: [
            { url: '/capitulo/fixture-work-one-capitulo-12/', number: '12' },
            { url: 'https://mangabr.blog/capitulo/fixture-work-one-capitulo-11/' },
            { url: 'https://mangaonline.love/capitulo/fixture-work-one-capitulo-10/' },
          ],
        },
      ],
    });

    expect(works[0]).toEqual({
      key: 'w1',
      manga: { id: 'fixture-work-one', url: 'https://mangabr.blog/manga/fixture-work-one/', metadata: { slug: 'fixture-work-one' } },
      chapters: [
        { url: '/capitulo/fixture-work-one-capitulo-12/', chapter: { id: 'fixture-work-one-capitulo-12' } },
        { url: 'https://mangabr.blog/capitulo/fixture-work-one-capitulo-11/', chapter: { id: 'fixture-work-one-capitulo-11' } },
        { url: 'https://mangaonline.love/capitulo/fixture-work-one-capitulo-10/', chapter: { id: 'fixture-work-one-capitulo-10' } },
      ],
    });
  });

  // URL forms of accepted ID 3930085636692943299 (versionId 1, Madara) taken from a real Komikku backup.
  it('converts versionId 1 Madara works by slug and their chapters by number', async () => {
    const { works } = await offline().toLocal({
      works: [
        {
          key: 'erk',
          url: '/manga/eternally-regressing-knight/',
          title: 'Eternally Regressing Knight',
          chapters: [
            { url: 'https://mangaonline.blue/manga/eternally-regressing-knight/capitulo-112-pt-br/' },
            { url: 'https://mangaonline.blue/manga/eternally-regressing-knight/capitulo-111-pt-br/', number: '111' },
          ],
        },
        {
          key: 'orv',
          url: '/manga/omniscient-readers-viewpoint/',
          chapters: [
            { url: 'https://mangaonline.blue/manga/omniscient-readers-viewpoint/capitulo-311/' },
            { url: 'https://mangaonline.blue/manga/omniscient-readers-viewpoint/capitulo-310-5/' },
            { url: 'https://mangaonline.blue/manga/eternally-regressing-knight/capitulo-1/', number: '1' },
            { url: 'https://mangaonline.red/manga/omniscient-readers-viewpoint/capitulo-extra/', number: '312' },
          ],
        },
      ],
    });

    expect(works).toEqual([
      {
        key: 'erk',
        manga: {
          id: 'eternally-regressing-knight',
          url: 'https://mangabr.blog/manga/eternally-regressing-knight/',
          metadata: { slug: 'eternally-regressing-knight' },
          title: 'Eternally Regressing Knight',
        },
        chapters: [
          { url: 'https://mangaonline.blue/manga/eternally-regressing-knight/capitulo-112-pt-br/', number: '112' },
          { url: 'https://mangaonline.blue/manga/eternally-regressing-knight/capitulo-111-pt-br/', number: '111' },
        ],
      },
      {
        key: 'orv',
        manga: {
          id: 'omniscient-readers-viewpoint',
          url: 'https://mangabr.blog/manga/omniscient-readers-viewpoint/',
          metadata: { slug: 'omniscient-readers-viewpoint' },
        },
        chapters: [
          { url: 'https://mangaonline.blue/manga/omniscient-readers-viewpoint/capitulo-311/', number: '311' },
          // `310-5` may be 310.5 or another numbering: never guessed.
          { url: 'https://mangaonline.blue/manga/omniscient-readers-viewpoint/capitulo-310-5/', unmatched: true },
          { url: 'https://mangaonline.blue/manga/eternally-regressing-knight/capitulo-1/', unmatched: true },
          { url: 'https://mangaonline.red/manga/omniscient-readers-viewpoint/capitulo-extra/', number: '312' },
        ],
      },
    ]);
  });

  it('returns unknown sites and forms unrecognized', async () => {
    const { works } = await offline().toLocal({
      works: [
        { key: 'a', url: 'https://mangaonline.green/manga/fixture-work-one', chapters: [{ url: '/capitulo/x/' }] },
        { key: 'b', url: '/obra/fixture-work-one/', chapters: [] },
        { key: 'c', url: 'https://example.com/manga/fixture-work-one/', chapters: [] },
        {
          key: 'd',
          url: '/manga/fixture-work-one/',
          chapters: [{ url: 'https://example.com/capitulo/x/' }, { url: 'https://mangaonline.green/ler/x', number: '4' }],
        },
      ],
    });

    expect(works.slice(0, 3).map((work) => work.manga)).toEqual([null, null, null]);
    expect(works[0]!.chapters).toEqual([{ url: '/capitulo/x/', unmatched: true }]);
    expect(works[3]!.chapters).toEqual([
      { url: 'https://example.com/capitulo/x/', unmatched: true },
      { url: 'https://mangaonline.green/ler/x', number: '4' },
    ]);
  });

  it('exports the current form and nothing it cannot rebuild', async () => {
    const back = await offline().toUpstream({
      works: [
        {
          key: 'w1',
          manga: { sourceId: 'pt.mangaonline', id: 'fixture-work-one', title: 'Fixture', url: '', metadata: { slug: 'fixture-work-one' } },
          chapters: [
            {
              sourceId: 'pt.mangaonline',
              id: 'fixture-work-one-capitulo-12',
              mangaId: 'fixture-work-one',
              name: 'Capítulo 12',
              url: '',
              metadata: {},
            },
            { sourceId: 'pt.mangaonline', id: 'outro', mangaId: 'other-work', name: 'Capítulo 1', url: '', metadata: {} },
          ],
        },
        { key: 'w2', manga: { sourceId: 'pt.mangaonline', id: 'a/b', title: 'Bad', url: '', metadata: {} }, chapters: [] },
      ],
    });

    expect(back.works).toEqual([
      {
        key: 'w1',
        url: '/manga/fixture-work-one/',
        chapters: [
          { id: 'fixture-work-one-capitulo-12', url: '/capitulo/fixture-work-one-capitulo-12/' },
          { id: 'outro', url: null },
        ],
      },
      { key: 'w2', url: null, chapters: [] },
    ]);
  });
});
