import { describe, expect, it } from 'vitest';
import type { Chapter, Manga } from '@manga-happiness/extractor-sdk';
import { formatChapterNumber, mangoThemeIdentity, parseApiDate, toStoredSlug } from './index.js';

const identity = mangoThemeIdentity({ mangaUrl: (id, slug) => `https://mango.example.test/obra/${slug ?? id}` });

describe('MangoTheme offline identity', () => {
  it('converts internal work and chapter URLs and leaves other forms unmatched', async () => {
    const { works } = await identity.toLocal({
      works: [
        {
          key: 'w1',
          url: '/obra/7?slug=some-work',
          title: 'Some Work',
          chapters: [
            { url: '/obra/7/capitulo/12?slug=some-work' },
            { url: '/obra/7/capitulo/12.0' },
            { url: '/obra/8/capitulo/1?slug=some-work' },
            { url: '/manga/some-work/capitulo/1' },
          ],
        },
        { key: 'w2', url: '/obra/9', chapters: [{ url: '/obra/9/capitulo/1' }] },
        { key: 'w3', url: 'https://mango.example.test/obra/7?slug=some-work', chapters: [{ url: '/obra/7/capitulo/1' }] },
        { key: 'w4', url: '/obra/abc?slug=x', chapters: [] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        manga: { id: '7', url: 'https://mango.example.test/obra/some-work', metadata: { slug: 'some-work' }, title: 'Some Work' },
        chapters: [
          { url: '/obra/7/capitulo/12?slug=some-work', chapter: { id: '12' } },
          { url: '/obra/7/capitulo/12.0', chapter: { id: '12' } },
          { url: '/obra/8/capitulo/1?slug=some-work', unmatched: true },
          { url: '/manga/some-work/capitulo/1', unmatched: true },
        ],
      },
      {
        key: 'w2',
        manga: { id: '9', url: 'https://mango.example.test/obra/9', metadata: {} },
        chapters: [{ url: '/obra/9/capitulo/1', chapter: { id: '1' } }],
      },
      { key: 'w3', manga: null, chapters: [{ url: '/obra/7/capitulo/1', unmatched: true }] },
      { key: 'w4', manga: null, chapters: [] },
    ]);
  });

  it('builds internal URLs with the stored slug and refuses foreign or invalid references', async () => {
    const manga: Manga = { sourceId: 'pt.test', id: '7', title: 'Some Work', url: '', metadata: { slug: 'some-work' } };
    const chapter = (id: string, mangaId = '7'): Chapter => ({ sourceId: 'pt.test', id, mangaId, name: id, url: '', metadata: {} });
    const { works } = await identity.toUpstream({
      works: [
        { key: 'w1', manga, chapters: [chapter('12'), chapter('1', '8'), chapter('a/b')] },
        { key: 'w2', manga: { ...manga, id: 'x', metadata: {} }, chapters: [chapter('1', 'x')] },
        { key: 'w3', manga: { ...manga, id: '9', metadata: {} }, chapters: [chapter('2.5', '9')] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        url: '/obra/7?slug=some-work',
        chapters: [
          { id: '12', url: '/obra/7/capitulo/12?slug=some-work' },
          { id: '1', url: null },
          { id: 'a/b', url: null },
        ],
      },
      { key: 'w2', url: null, chapters: [{ id: '1', url: null }] },
      { key: 'w3', url: '/obra/9', chapters: [{ id: '2.5', url: '/obra/9/capitulo/2.5' }] },
    ]);
  });

  it('honors cancellation', async () => {
    const controller = new AbortController();

    controller.abort();
    await expect(identity.toLocal({ works: [] }, { signal: controller.signal })).rejects.toThrow();
  });
});

describe('MangoTheme value helpers', () => {
  it('formats chapter numbers, slugs and dates like upstream', () => {
    expect(['139', '139.0', '10.50', '-1', 'Extra'].map(formatChapterNumber)).toEqual(['139', '139', '10.5', '-1', 'Extra']);
    expect(toStoredSlug(' https://site.test/obra/work-name/?x=1 ')).toBe('work-name');
    expect(toStoredSlug('   ')).toBeUndefined();
    expect(parseApiDate('2026-12-31T24:00:00Z')).toBe('2027-01-01T00:00:00.000Z');
    expect(parseApiDate('2026-12-31 10:00:00')).toBeUndefined();
    expect(parseApiDate(undefined)).toBeUndefined();
  });
});
