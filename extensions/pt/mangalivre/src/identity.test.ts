import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { Chapter, Manga } from '@manga-happiness/extractor-sdk';
import { createSource } from './index.js';
import { manifest } from './manifest.js';

const source = () =>
  createSource(
    createDefaultContext({
      http: {
        request: async () => {
          throw new Error('Offline identity must not use the network');
        },
      },
    }),
  );
const manga: Manga = {
  sourceId: manifest.id,
  id: 'a-espada-do-rei',
  title: 'Título alternativo',
  url: 'https://toonlivre.net/a-espada-do-rei',
  metadata: { mangaId: 'a-espada-do-rei', slug: 'a-espada-do-rei', canonicalTitle: 'A Espada do Rei: Ascensão!' },
};
const chapter = (number: string): Chapter => ({
  sourceId: manifest.id,
  id: `opaque-${number}`,
  mangaId: manga.id,
  name: `Capítulo ${number}`,
  number,
  url: `https://toonlivre.net/a-espada-do-rei-ascensao/${number}`,
  metadata: { mangaId: manga.id, chapterId: `opaque-${number}`, chapterNumber: number },
});

describe('ToonLivre upstream identity', () => {
  it('declares the offline capability with the pinned upstream ID', () => {
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
    expect(manifest.upstream?.sourceId).toBe('2834885536325274328');
  });

  it('reads the work ID from the upstream URL and chapters by their number', async () => {
    const { works } = await source().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: 'a-espada-do-rei',
          title: 'A Espada do Rei: Ascensão!',
          chapters: [{ url: '/a-espada-do-rei-ascensao/12.5' }, { url: '/a-espada-do-rei-ascensao/7' }, { url: '/sem-numero' }],
        },
        { key: 'w2', url: 'https://toonlivre.net/a/b', chapters: [{ url: '/x/1' }] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        manga: {
          id: 'a-espada-do-rei',
          url: 'https://toonlivre.net/a-espada-do-rei',
          title: 'A Espada do Rei: Ascensão!',
          metadata: { mangaId: 'a-espada-do-rei', slug: 'a-espada-do-rei', canonicalTitle: 'A Espada do Rei: Ascensão!' },
        },
        chapters: [
          { url: '/a-espada-do-rei-ascensao/12.5', number: '12.5' },
          { url: '/a-espada-do-rei-ascensao/7', number: '7' },
          { url: '/sem-numero', unmatched: true },
        ],
      },
      { key: 'w2', manga: null, chapters: [{ url: '/x/1', unmatched: true }] },
    ]);
  });

  it('converts URLs taken from a real Komikku backup, ignoring legacy entries', async () => {
    const { works } = await source().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: 'obra-2c19571c',
          chapters: [{ url: '/ponto-de-vista-do-leitor-onisciente/311.1' }, { url: '/ponto-de-vista-do-leitor-onisciente/311' }],
        },
        {
          key: 'w2',
          url: 'obra-2062ade2',
          chapters: [{ url: '/o-retorno-do-jogador-de-classe-sss/200#{"mangaId":"obra-2062ade2","chapterId":"cap-c6dc7188-200"}' }],
        },
        {
          key: 'w3',
          url: '/manga/overgeared/',
          chapters: [{ url: 'https://mangalivre.tv/manga/overgeared/capitulo-305/?style=list' }],
        },
      ],
    });

    expect(works.map((work) => work.manga?.id ?? null)).toEqual(['obra-2c19571c', 'obra-2062ade2', null]);
    expect(works[0]!.chapters).toEqual([
      { url: '/ponto-de-vista-do-leitor-onisciente/311.1', number: '311.1' },
      { url: '/ponto-de-vista-do-leitor-onisciente/311', number: '311' },
    ]);
    expect(works[1]!.chapters[0]).toMatchObject({ number: '200' });
    expect(works[2]!.chapters).toEqual([{ url: 'https://mangalivre.tv/manga/overgeared/capitulo-305/?style=list', unmatched: true }]);
  });

  it('round-trips decimal chapters through the canonical-title slug', async () => {
    const identity = source().upstreamIdentity!;
    const { works } = await identity.toUpstream({ works: [{ key: 'w1', manga, chapters: [chapter('12.5'), chapter('100.25')] }] });

    expect(works).toEqual([
      {
        key: 'w1',
        url: 'a-espada-do-rei',
        chapters: [
          { id: 'opaque-12.5', url: '/a-espada-do-rei-ascensao/12.5' },
          { id: 'opaque-100.25', url: '/a-espada-do-rei-ascensao/100.25' },
        ],
      },
    ]);

    const back = await identity.toLocal({
      works: [{ key: 'w1', url: works[0]!.url!, chapters: works[0]!.chapters.map((entry) => ({ url: entry.url! })) }],
    });

    expect(back.works[0]!.manga?.id).toBe(manga.id);
    expect(back.works[0]!.chapters).toEqual([
      { url: '/a-espada-do-rei-ascensao/12.5', number: '12.5' },
      { url: '/a-espada-do-rei-ascensao/100.25', number: '100.25' },
    ]);
  });

  it('never approximates a chapter it cannot convert', async () => {
    const { works } = await source().upstreamIdentity!.toUpstream({
      works: [
        {
          key: 'w1',
          manga,
          chapters: [
            { ...chapter('1'), metadata: {}, number: '1 extra' },
            { ...chapter('2'), mangaId: 'other' },
          ],
        },
      ],
    });

    expect(works[0]!.chapters).toEqual([
      { id: 'opaque-1', url: null },
      { id: 'opaque-2', url: null },
    ]);
  });
});
