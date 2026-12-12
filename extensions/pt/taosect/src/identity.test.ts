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

describe('TaoSect upstream identity', () => {
  it('stays original and accepts the Keiyoushi Tao Sect IDs, current first', () => {
    expect(manifest).not.toHaveProperty('upstream');
    expect(manifest.acceptedUpstreamSourceIds).toEqual(['784276282691018699', '2254206691424219256']);
    expect(manifest.capabilities.upstreamIdentity).toBe('offline');
  });

  // URL forms taken from a real Komikku backup (2026-12-03).
  it('converts the current Tao Sect form', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: '/projeto/one-punch-man/',
          chapters: [{ url: '/leitor-online/projeto/one-punch-man/cap-tulo-196v3/', number: '196' }],
        },
      ],
    });

    expect(works[0]!.manga).toEqual({
      id: 'one-punch-man',
      url: 'https://taosect.com/projeto/one-punch-man/',
      metadata: { slug: 'one-punch-man' },
    });
    expect(works[0]!.chapters).toEqual([
      { url: '/leitor-online/projeto/one-punch-man/cap-tulo-196v3/', chapter: { id: 'cap-tulo-196v3' } },
    ]);
  });

  it('converts the older TaoSect form', async () => {
    const { works } = await offline().upstreamIdentity!.toLocal({
      works: [
        {
          key: 'w1',
          url: 'projeto/one-punch-man/',
          title: 'One Punch Man',
          chapters: [
            { url: 'https://taosect.com/leitor-online/projeto/one-punch-man/cap-tulo-01/' },
            { url: 'https://taosect.com/leitor-online/projeto/outra-obra/cap-tulo-01/', number: '1' },
            { url: 'https://example.com/leitor-online/projeto/one-punch-man/cap-tulo-02/' },
          ],
        },
      ],
    });

    expect(works[0]!.manga?.id).toBe('one-punch-man');
    expect(works[0]!.chapters).toEqual([
      { url: 'https://taosect.com/leitor-online/projeto/one-punch-man/cap-tulo-01/', chapter: { id: 'cap-tulo-01' } },
      { url: 'https://taosect.com/leitor-online/projeto/outra-obra/cap-tulo-01/', number: '1' },
      { url: 'https://example.com/leitor-online/projeto/one-punch-man/cap-tulo-02/', unmatched: true },
    ]);
  });

  it('returns unrecognized works and exports the current form', async () => {
    const source = offline();
    const { works } = await source.upstreamIdentity!.toLocal({ works: [{ key: 'w1', url: '/manga/one-punch-man/', chapters: [] }] });
    const back = await source.upstreamIdentity!.toUpstream({
      works: [
        {
          key: 'w1',
          manga: { sourceId: 'pt.taosect', id: 'one-punch-man', title: 'One Punch Man', url: '', metadata: {} },
          chapters: [{ sourceId: 'pt.taosect', id: 'cap-tulo-01', mangaId: 'one-punch-man', name: 'Capítulo 1', url: '', metadata: {} }],
        },
      ],
    });

    expect(works[0]!.manga).toBeNull();
    expect(back.works).toEqual([
      {
        key: 'w1',
        url: '/projeto/one-punch-man/',
        chapters: [{ id: 'cap-tulo-01', url: '/leitor-online/projeto/one-punch-man/cap-tulo-01/' }],
      },
    ]);
  });
});
