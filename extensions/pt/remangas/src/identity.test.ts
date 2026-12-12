import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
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

describe('NoxManga upstream identity', () => {
  it('declares the explicit upstream id of pt-BR', () => {
    expect(manifest.upstream?.sourceId).toBe('7462657023971681136');
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  it('converts the backup URL forms of the earlier Remangas site by work slug and chapter number', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: '/manga/contrato-mercenario/',
          title: 'Contrato Mercenário',
          chapters: [
            { url: 'https://remangas.net/manga/contrato-mercenario/capitulo-254/?style=list' },
            { url: 'https://remangas.net/manga/contrato-mercenario/capitulo-253/?style=list', number: '253' },
          ],
        },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        manga: {
          id: 'contrato-mercenario',
          url: 'https://noxmangas.org/manga/contrato-mercenario',
          metadata: { slug: 'contrato-mercenario' },
          title: 'Contrato Mercenário',
        },
        chapters: [
          { url: 'https://remangas.net/manga/contrato-mercenario/capitulo-254/?style=list', number: '254' },
          { url: 'https://remangas.net/manga/contrato-mercenario/capitulo-253/?style=list', number: '253' },
        ],
      },
    ]);
  });

  it('converts the current form exactly and leaves other forms unmatched', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: 'https://noxmangas.org/manga/obra',
          chapters: [
            { url: 'a1b2c3d4-0254' },
            { url: 'https://noxtoons.com/manga/obra/capitulo-10-5/' },
            { url: '/read/obra/capitulo-7' },
            { url: '/manga/outra/capitulo-3/' },
            { url: '/manga/outra/capitulo-3/', number: '3' },
            { url: 'https://example.com/manga/obra/capitulo-4/', number: '4' },
          ],
        },
        { key: 'w2', url: 'https://xodneo.site/manga/obra/', chapters: [] },
        { key: 'w3', url: 'https://example.com/manga/obra/', chapters: [{ url: 'a1b2c3d4-0254' }] },
        { key: 'w4', url: '/comics/obra', chapters: [] },
      ],
    });

    expect(works[0]!.chapters).toEqual([
      { url: 'a1b2c3d4-0254', chapter: { id: 'a1b2c3d4-0254' } },
      { url: 'https://noxtoons.com/manga/obra/capitulo-10-5/', number: '10.5' },
      { url: '/read/obra/capitulo-7', number: '7' },
      { url: '/manga/outra/capitulo-3/', unmatched: true },
      { url: '/manga/outra/capitulo-3/', number: '3' },
      { url: 'https://example.com/manga/obra/capitulo-4/', unmatched: true },
    ]);
    expect(works[1]!.manga?.id).toBe('obra');
    expect(works[2]).toEqual({ key: 'w3', manga: null, chapters: [{ url: 'a1b2c3d4-0254', unmatched: true }] });
    expect(works[3]!.manga).toBeNull();
  });

  it('exports the current upstream form: the work path and the API chapter id', async () => {
    const { works } = await offline().upstreamIdentity!.toUpstream({
      works: [
        {
          key: 'w1',
          manga: { sourceId: 'pt.noxmanga', id: 'obra', title: 'Obra', url: '', metadata: { slug: 'obra' } },
          chapters: [
            { sourceId: 'pt.noxmanga', id: 'a1b2c3d4-0254', mangaId: 'obra', name: 'Capítulo 254', url: '', metadata: {} },
            { sourceId: 'pt.noxmanga', id: 'x', mangaId: 'outra', name: 'Capítulo 1', url: '', metadata: {} },
          ],
        },
        { key: 'w2', manga: { sourceId: 'pt.noxmanga', id: 'a b', title: 'x', url: '', metadata: {} }, chapters: [] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        url: '/manga/obra',
        chapters: [
          { id: 'a1b2c3d4-0254', url: 'a1b2c3d4-0254' },
          { id: 'x', url: null },
        ],
      },
      { key: 'w2', url: null, chapters: [] },
    ]);
  });
});
