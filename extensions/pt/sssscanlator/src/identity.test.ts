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

describe('Yomu Comics upstream identity', () => {
  it('declares the explicit upstream id of pt-BR', () => {
    expect(manifest.upstream?.sourceId).toBe('1497838059713668619');
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  it('converts the backup URL forms of the earlier MangaThemesia site', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: '/manga/a-grande-colheita-do-lorde-das-trevas/',
          title: 'A Grande Colheita do Lorde das Trevas',
          chapters: [
            { url: '/a-grande-colheita-do-lorde-das-trevas-capitulo-1/' },
            { url: '/a-grande-colheita-do-lorde-das-trevas-capitulo-2/', number: '2' },
          ],
        },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        manga: {
          id: 'a-grande-colheita-do-lorde-das-trevas',
          url: 'https://yomu.com.br/obra/a-grande-colheita-do-lorde-das-trevas',
          metadata: { slug: 'a-grande-colheita-do-lorde-das-trevas' },
          title: 'A Grande Colheita do Lorde das Trevas',
        },
        chapters: [
          { url: '/a-grande-colheita-do-lorde-das-trevas-capitulo-1/', chapter: { id: '1' } },
          { url: '/a-grande-colheita-do-lorde-das-trevas-capitulo-2/', chapter: { id: '2' } },
        ],
      },
    ]);
  });

  it('accepts the historical hosts and the current forms, and leaves the rest unmatched or by number', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: 'https://sssscanlator.com.br/manga/obra/',
          chapters: [
            { url: 'https://ssstoons.com/obra-capitulo-010-5/' },
            { url: 'https://yomucomics.com/ler/obra/7' },
            { url: 'cm8api0000chapter', number: '12' },
            { url: 'cm8api0000chapter' },
            { url: '/outra-obra-capitulo-3/' },
            { url: 'https://example.com/obra-capitulo-4/', number: '4' },
          ],
        },
        { key: 'w2', url: '/obra/obra', chapters: [] },
        { key: 'w3', url: 'https://example.com/manga/obra/', chapters: [{ url: '/obra-capitulo-1/' }] },
        { key: 'w4', url: '/series/obra', chapters: [] },
      ],
    });

    expect(works[0]!.manga?.id).toBe('obra');
    expect(works[0]!.chapters).toEqual([
      { url: 'https://ssstoons.com/obra-capitulo-010-5/', chapter: { id: '10.5' } },
      { url: 'https://yomucomics.com/ler/obra/7', chapter: { id: '7' } },
      { url: 'cm8api0000chapter', number: '12' },
      { url: 'cm8api0000chapter', unmatched: true },
      { url: '/outra-obra-capitulo-3/', unmatched: true },
      { url: 'https://example.com/obra-capitulo-4/', unmatched: true },
    ]);
    expect(works[1]!.manga?.id).toBe('obra');
    expect(works[2]).toEqual({ key: 'w3', manga: null, chapters: [{ url: '/obra-capitulo-1/', unmatched: true }] });
    expect(works[3]!.manga).toBeNull();
  });

  it('exports the current form with the recorded API chapter ids', async () => {
    const { works } = await offline().upstreamIdentity!.toUpstream({
      works: [
        {
          key: 'w1',
          manga: { sourceId: 'pt.yomucomics', id: 'obra', title: 'Obra', url: '', metadata: { slug: 'obra' } },
          chapters: [
            { sourceId: 'pt.yomucomics', id: '1', mangaId: 'obra', name: 'Capítulo 1', url: '', metadata: { apiId: 'ch-0001' } },
            { sourceId: 'pt.yomucomics', id: '2', mangaId: 'obra', name: 'Capítulo 2', url: '', metadata: {} },
          ],
        },
        { key: 'w2', manga: { sourceId: 'pt.yomucomics', id: 'a b', title: 'x', url: '', metadata: {} }, chapters: [] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        url: '/obra/obra',
        chapters: [
          { id: '1', url: 'ch-0001' },
          { id: '2', url: null },
        ],
      },
      { key: 'w2', url: null, chapters: [] },
    ]);
  });
});
