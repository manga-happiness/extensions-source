import { describe, expect, it } from 'vitest';
import { auroraIdentity, auroraWork } from './identity.js';

const BASE = 'https://aurora.example.test';

describe('Aurora offline identity', () => {
  it('reads the stored slug and absolute work addresses of the site only', () => {
    expect(auroraWork('obra-sintetica', BASE)).toEqual({ slug: 'obra-sintetica' });
    expect(auroraWork('https://www.aurora.example.test/Manhwa/outra-historia', BASE)).toEqual({ slug: 'outra-historia', type: 'manhwa' });
    expect(auroraWork('https://other.example.test/manga/obra', BASE)).toBeUndefined();
    expect(auroraWork('/manga/obra-sintetica/', BASE)).toBeUndefined();
    expect(auroraWork('https://aurora.example.test/manga/obra/1', BASE)).toBeUndefined();
  });

  it('converts works and chapters in both directions', async () => {
    const identity = auroraIdentity(BASE);
    const { works } = await identity.toLocal({
      works: [
        {
          key: 'w1',
          url: 'obra-sintetica',
          title: 'Obra Sintética',
          chapters: [{ url: 'cap-0b5f' }, { url: '/manga/obra-sintetica/12', number: '12' }, { url: '/x/y' }],
        },
        { key: 'w2', url: `${BASE}/manga/obra-sintetica`, chapters: [] },
        { key: 'w3', url: '/manga/obra-sintetica/', chapters: [{ url: 'cap-1', number: '1' }] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        manga: { id: 'obra-sintetica', metadata: { slug: 'obra-sintetica' }, title: 'Obra Sintética' },
        chapters: [
          { url: 'cap-0b5f', chapter: { id: 'cap-0b5f' } },
          { url: '/manga/obra-sintetica/12', number: '12' },
          { url: '/x/y', unmatched: true },
        ],
      },
      {
        key: 'w2',
        manga: { id: 'obra-sintetica', metadata: { slug: 'obra-sintetica', type: 'manga' }, url: `${BASE}/manga/obra-sintetica` },
        chapters: [],
      },
      { key: 'w3', manga: null, chapters: [{ url: 'cap-1', unmatched: true }] },
    ]);
    const back = await identity.toUpstream({
      works: [
        {
          key: 'w1',
          manga: { sourceId: 'pt.auroratest', id: 'obra-sintetica', title: 'Obra', url: '', metadata: {} },
          chapters: [
            { sourceId: 'pt.auroratest', id: 'cap-0b5f', mangaId: 'obra-sintetica', name: 'Capítulo 12.5', url: '', metadata: {} },
            { sourceId: 'pt.auroratest', id: 'a/b', mangaId: 'obra-sintetica', name: 'Capítulo', url: '', metadata: {} },
          ],
        },
      ],
    });

    expect(back.works).toEqual([
      {
        key: 'w1',
        url: 'obra-sintetica',
        chapters: [
          { id: 'cap-0b5f', url: 'cap-0b5f' },
          { id: 'a/b', url: null },
        ],
      },
    ]);
  });

  it('honours cancellation', async () => {
    const controller = new AbortController();

    controller.abort();
    await expect(auroraIdentity(BASE).toLocal({ works: [] }, { signal: controller.signal })).rejects.toThrow();
  });
});
