// SPDX-License-Identifier: Apache-2.0
// Tests of the port of Keiyoushi extensions-source, lib-multisrc/iken, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: offline conversion of the upstream `slug#id` URL forms with synthetic values.
import { describe, expect, it } from 'vitest';
import { ikenIdentity } from './index.js';

const SITE = 'https://example.test';

describe('Iken upstream identity', () => {
  it('converts `slug#id` works and `/series/<slug>/<chapter>#id` chapters to numeric local IDs', async () => {
    const { works } = await ikenIdentity(SITE).toLocal({
      works: [
        {
          key: 'w1',
          url: 'some-series#42',
          title: 'Some Series',
          chapters: [
            { url: '/series/some-series/chapter-2#702' },
            { url: '/series/renamed-series/chapter-1#701' },
            { url: '/series/some-series/chapter-3', number: '3' },
            { url: 'https://example.test/series/some-series/chapter-4#704' },
          ],
        },
        { key: 'w2', url: '/series/some-series', chapters: [{ url: '/series/some-series/chapter-2#702' }] },
        { key: 'w3', url: 'some-series#abc', chapters: [] },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        manga: { id: '42', url: `${SITE}/series/some-series`, metadata: { id: '42', slug: 'some-series' }, title: 'Some Series' },
        chapters: [
          { url: '/series/some-series/chapter-2#702', chapter: { id: '702' } },
          { url: '/series/renamed-series/chapter-1#701', chapter: { id: '701' } },
          { url: '/series/some-series/chapter-3', unmatched: true },
          { url: 'https://example.test/series/some-series/chapter-4#704', unmatched: true },
        ],
      },
      { key: 'w2', manga: null, chapters: [{ url: '/series/some-series/chapter-2#702', unmatched: true }] },
      { key: 'w3', manga: null, chapters: [] },
    ]);
  });

  it('converts local references back from metadata or URLs, and refuses what it cannot rebuild', async () => {
    const { works } = await ikenIdentity(SITE).toUpstream({
      works: [
        {
          key: 'w1',
          manga: { sourceId: 'en.test', id: '42', title: 'T', url: `${SITE}/series/old-slug`, metadata: { slug: 'some-series' } },
          chapters: [
            { sourceId: 'en.test', id: '702', mangaId: '42', name: 'C', url: '', metadata: { slug: 'chapter-2' } },
            { sourceId: 'en.test', id: '701', mangaId: '42', name: 'C', url: `${SITE}/series/some-series/chapter-1`, metadata: {} },
            { sourceId: 'en.test', id: '703', mangaId: '43', name: 'C', url: '', metadata: { slug: 'chapter-3' } },
            { sourceId: 'en.test', id: '704', mangaId: '42', name: 'C', url: '', metadata: {} },
          ],
        },
        {
          key: 'w2',
          manga: { sourceId: 'en.test', id: 'not-numeric', title: 'T', url: `${SITE}/series/x`, metadata: {} },
          chapters: [{ sourceId: 'en.test', id: '1', mangaId: 'not-numeric', name: 'C', url: '', metadata: { slug: 'c' } }],
        },
      ],
    });

    expect(works).toEqual([
      {
        key: 'w1',
        url: 'some-series#42',
        chapters: [
          { id: '702', url: '/series/some-series/chapter-2#702' },
          { id: '701', url: '/series/some-series/chapter-1#701' },
          { id: '703', url: null },
          { id: '704', url: null },
        ],
      },
      { key: 'w2', url: null, chapters: [{ id: '1', url: null }] },
    ]);
  });

  it('honors cancellation', async () => {
    const controller = new AbortController();

    controller.abort();
    await expect(ikenIdentity(SITE).toLocal({ works: [] }, { signal: controller.signal })).rejects.toThrow();
  });
});
