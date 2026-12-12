import { describe, expect, it } from 'vitest';
import { madaraIdentity } from './identity.js';

const identity = (chapterUrlForm: 'slug' | 'path' = 'slug') =>
  madaraIdentity({ baseUrl: 'https://madara.test', mangaSubString: 'manga', chapterUrlForm });

describe('madara upstream identity', () => {
  it('converts archive paths, chapter slugs and absolute chapter URLs of the same work', async () => {
    const { works } = await identity().toLocal({
      works: [
        {
          key: 'w1',
          url: '/manga/first-fixture/',
          title: 'First Fixture',
          chapters: [
            { url: 'chapter-2' },
            { url: 'https://madara.test/manga/first-fixture/chapter-3/?style=list' },
            { url: 'https://www.madara.test/manga/first-fixture/chapter-4' },
            { url: '/manga/first-fixture/chapter-5/' },
            { url: 'manga/first-fixture/chapter-6/' },
            { url: 'https://madara.test/manga/another-work/chapter-1/', number: '1' },
            { url: 'https://elsewhere.test/manga/first-fixture/chapter-7/' },
            { url: 'https://madara.test/manga/first-fixture/' },
          ],
        },
      ],
    });

    expect(works[0]!.manga).toEqual({
      id: 'first-fixture',
      url: 'https://madara.test/manga/first-fixture/',
      metadata: { slug: 'first-fixture' },
      title: 'First Fixture',
    });
    expect(works[0]!.chapters).toEqual([
      { url: 'chapter-2', chapter: { id: 'chapter-2' } },
      { url: 'https://madara.test/manga/first-fixture/chapter-3/?style=list', chapter: { id: 'chapter-3' } },
      { url: 'https://www.madara.test/manga/first-fixture/chapter-4', chapter: { id: 'chapter-4' } },
      { url: '/manga/first-fixture/chapter-5/', chapter: { id: 'chapter-5' } },
      { url: 'manga/first-fixture/chapter-6/', chapter: { id: 'chapter-6' } },
      { url: 'https://madara.test/manga/another-work/chapter-1/', number: '1' },
      { url: 'https://elsewhere.test/manga/first-fixture/chapter-7/', unmatched: true },
      { url: 'https://madara.test/manga/first-fixture/', unmatched: true },
    ]);
  });

  it('leaves post IDs, other hosts and other paths unrecognized', async () => {
    const { works } = await identity().toLocal({
      works: [
        { key: 'id', url: '12345', chapters: [{ url: 'chapter-1' }] },
        { key: 'host', url: 'https://elsewhere.test/manga/first-fixture/', chapters: [] },
        { key: 'path', url: '/manga-genre/action/', chapters: [] },
        { key: 'absolute', url: 'https://madara.test/manga/first%20fixture/', chapters: [] },
      ],
    });

    expect(works.map((work) => work.manga?.id ?? null)).toEqual([null, null, null, null]);
    expect(works[0]!.chapters).toEqual([{ url: 'chapter-1', unmatched: true }]);
  });

  it('exports the upstream forms and honours cancellation', async () => {
    const local = {
      key: 'w1',
      manga: { sourceId: 'x', id: 'first-fixture', title: 'First', url: '', metadata: {} },
      chapters: [
        { sourceId: 'x', id: 'chapter-3', mangaId: 'first-fixture', name: '3', url: '', metadata: {} },
        { sourceId: 'x', id: 'bad/id', mangaId: 'first-fixture', name: '?', url: '', metadata: {} },
      ],
    };

    expect((await identity().toUpstream({ works: [local] })).works).toEqual([
      {
        key: 'w1',
        url: '/manga/first-fixture/',
        chapters: [
          { id: 'chapter-3', url: 'chapter-3' },
          { id: 'bad/id', url: null },
        ],
      },
    ]);
    expect((await identity('path').toUpstream({ works: [local] })).works[0]!.chapters[0]).toEqual({
      id: 'chapter-3',
      url: '/manga/first-fixture/chapter-3/',
    });

    const controller = new AbortController();

    controller.abort();
    await expect(identity().toLocal({ works: [] }, { signal: controller.signal })).rejects.toThrow();
  });
});
