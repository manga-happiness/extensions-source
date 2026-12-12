import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { Chapter, Manga } from '@manga-happiness/extractor-sdk';
import { createSource } from './index.js';
import { manifest } from './manifest.js';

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

const chapter = (id: string, mangaId: string): Chapter => ({
  sourceId: manifest.id,
  id,
  mangaId,
  name: `Capitulo ${id}`,
  url: '',
  metadata: { mangaId },
});

describe('Sagrado Império da Britannia upstream identity', () => {
  it('declares the explicit upstream id of pt-BR', () => {
    expect(manifest.upstream?.sourceId).toBe('7355004027880350247');
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  it('converts upstream work and chapter URLs offline', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'zombie',
          url: '/obra/1625?slug=mr-zombie',
          title: 'Mr. Zombie',
          chapters: [{ url: '/obra/1625/capitulo/139?slug=mr-zombie' }, { url: '/obra/1625/capitulo/138?slug=mr-zombie' }],
        },
        {
          key: 'reencarnacao',
          url: '/obra/2288?slug=reencarnacao-maldita',
          chapters: [{ url: '/obra/2288/capitulo/81?slug=reencarnacao-maldita' }],
        },
      ],
    });

    expect(works).toEqual([
      {
        key: 'zombie',
        manga: {
          id: '1625',
          url: 'https://imperiodabritannia.net/manga/mr-zombie',
          metadata: { slug: 'mr-zombie' },
          title: 'Mr. Zombie',
        },
        chapters: [
          { url: '/obra/1625/capitulo/139?slug=mr-zombie', chapter: { id: '139' } },
          { url: '/obra/1625/capitulo/138?slug=mr-zombie', chapter: { id: '138' } },
        ],
      },
      {
        key: 'reencarnacao',
        manga: {
          id: '2288',
          url: 'https://imperiodabritannia.net/manga/reencarnacao-maldita',
          metadata: { slug: 'reencarnacao-maldita' },
        },
        chapters: [{ url: '/obra/2288/capitulo/81?slug=reencarnacao-maldita', chapter: { id: '81' } }],
      },
    ]);
  });

  it('converts local works and chapters back to the backup URLs', async () => {
    const zombie: Manga = {
      sourceId: manifest.id,
      id: '1625',
      title: 'Mr. Zombie',
      url: 'https://imperiodabritannia.net/manga/mr-zombie',
      metadata: { slug: 'mr-zombie' },
    };
    const reencarnacao: Manga = {
      sourceId: manifest.id,
      id: '2288',
      title: 'Reencarnação Maldita',
      url: 'https://imperiodabritannia.net/manga/reencarnacao-maldita',
      metadata: { slug: 'reencarnacao-maldita' },
    };
    const { works } = await offline().upstreamIdentity!.toUpstream({
      works: [
        { key: 'zombie', manga: zombie, chapters: [chapter('139', '1625'), chapter('138', '1625')] },
        { key: 'reencarnacao', manga: reencarnacao, chapters: [chapter('81', '2288')] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'zombie',
        url: '/obra/1625?slug=mr-zombie',
        chapters: [
          { id: '139', url: '/obra/1625/capitulo/139?slug=mr-zombie' },
          { id: '138', url: '/obra/1625/capitulo/138?slug=mr-zombie' },
        ],
      },
      {
        key: 'reencarnacao',
        url: '/obra/2288?slug=reencarnacao-maldita',
        chapters: [{ id: '81', url: '/obra/2288/capitulo/81?slug=reencarnacao-maldita' }],
      },
    ]);
  });

  it('returns other URL forms as unmatched', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'web',
          url: 'https://imperiodabritannia.net/manga/mr-zombie',
          chapters: [{ url: 'https://imperiodabritannia.net/manga/mr-zombie/capitulo/139' }],
        },
        {
          key: 'mixed',
          url: '/obra/1625?slug=mr-zombie',
          chapters: [{ url: '/obra/2288/capitulo/81?slug=reencarnacao-maldita' }, { url: '/manga/mr-zombie/capitulo/139' }],
        },
        { key: 'text', url: '/obra/mr-zombie', chapters: [] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'web',
        manga: null,
        chapters: [{ url: 'https://imperiodabritannia.net/manga/mr-zombie/capitulo/139', unmatched: true }],
      },
      {
        key: 'mixed',
        manga: {
          id: '1625',
          url: 'https://imperiodabritannia.net/manga/mr-zombie',
          metadata: { slug: 'mr-zombie' },
        },
        chapters: [
          { url: '/obra/2288/capitulo/81?slug=reencarnacao-maldita', unmatched: true },
          { url: '/manga/mr-zombie/capitulo/139', unmatched: true },
        ],
      },
      { key: 'text', manga: null, chapters: [] },
    ]);
  });
});
