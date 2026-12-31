import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import { createSource } from './index.js';
import { manifest } from './manifest.js';

/** Tachiyomi source ID: first 8 bytes of an MD5 digest, sign bit cleared (the source sandbox has no node:crypto). */
const tachiyomiSourceId = (md5Hex: string) => String(BigInt('0x' + md5Hex.slice(0, 16)) & 0x7fffffffffffffffn);

const SITE = 'https://montetaiscanlator.xyz';
const SLUG = 'o-cavaleiro-em-eterna-regressao';

/** Identity whose transport answers `?p=<post id>` like the site: a redirect, followed, to the work page. */
function identity(posts: Record<string, string | number> = {}) {
  const requests: HttpRequest[] = [];
  let now = 0;
  const source = createSource(
    createDefaultContext({
      clock: {
        now: () => now,
        async sleep(ms) {
          now += ms;
        },
      },
      http: {
        async request(input) {
          requests.push(input);
          const url = new URL(input.url);
          const post = url.pathname === '/' ? posts[url.searchParams.get('p') ?? ''] : undefined;

          if (typeof post === 'number') return new Response('erro', { status: post });
          if (post === undefined) throw new Error(`Unexpected controlled request: ${input.url}`);
          const response = new Response('<html><body><h1 id="mtv-work-title">Obra</h1></body></html>', {
            headers: { 'content-type': 'text/html; charset=UTF-8' },
          });

          Object.defineProperty(response, 'url', { value: `${SITE}${post}` });

          return response;
        },
      },
    }),
  );

  return { identity: source.upstreamIdentity!, requests };
}

describe('Monte Tai upstream identity', () => {
  it('declares the Tachiyomi ID of Monte Tai pt-BR versionId 1 and the online identity', () => {
    expect(manifest.upstream?.sourceId).toBe(tachiyomiSourceId('e71232869075f1636f242eb8aad02e3b'));
    expect(manifest.capabilities.upstreamIdentity).toBe('online');
  });

  // URL forms of a real Komikku backup made on the madara theme: `/manga/` work and chapter paths.
  it('converts /manga/ work and chapter paths without a request', async () => {
    const { identity: offline, requests } = identity();
    const { works } = await offline.toLocal({
      works: [
        {
          key: 'w1',
          url: `/manga/${SLUG}/`,
          title: 'Cavaleiro',
          chapters: [
            { url: `/manga/${SLUG}/capitulo-112/`, number: '112' },
            { url: `/obra/${SLUG}/capitulo-113/` },
            { url: '/manga/outra-obra/capitulo-1/', number: '1' },
            { url: '/manga/outra-obra/capitulo-2/' },
          ],
        },
        { key: 'w2', url: `${SITE}/manga/segunda-obra/`, chapters: [] },
        { key: 'coverless', url: '/obra/obra-sem-capa/', chapters: [{ url: '/manga/obra-sem-capa/capitulo-1/' }] },
        { key: 'other', url: 'https://example.com/manga/x/', chapters: [{ url: '/manga/x/capitulo-1/' }] },
      ],
    });

    expect(requests).toHaveLength(0);
    expect(works).toEqual([
      {
        key: 'w1',
        manga: { id: SLUG, url: `${SITE}/obra/${SLUG}/`, metadata: { slug: SLUG }, title: 'Cavaleiro' },
        chapters: [
          { url: `/manga/${SLUG}/capitulo-112/`, chapter: { id: 'capitulo-112' } },
          { url: `/obra/${SLUG}/capitulo-113/`, chapter: { id: 'capitulo-113' } },
          { url: '/manga/outra-obra/capitulo-1/', number: '1' },
          { url: '/manga/outra-obra/capitulo-2/', unmatched: true },
        ],
      },
      { key: 'w2', manga: { id: 'segunda-obra', url: `${SITE}/obra/segunda-obra/`, metadata: { slug: 'segunda-obra' } }, chapters: [] },
      {
        key: 'coverless',
        manga: { id: 'obra-sem-capa', url: `${SITE}/obra/obra-sem-capa/`, metadata: { slug: 'obra-sem-capa' } },
        chapters: [{ url: '/manga/obra-sem-capa/capitulo-1/', chapter: { id: 'capitulo-1' } }],
      },
      { key: 'other', manga: null, chapters: [{ url: '/manga/x/capitulo-1/', unmatched: true }] },
    ]);
  });

  // Upstream stores works found since the redesign as their post ID, read from the cover.
  it('resolves numeric post IDs through the ?p= redirect and leaves unknown posts unrecognized', async () => {
    const { identity: online, requests } = identity({ '77': `/obra/${SLUG}/`, '404': 404, '5': '/' });
    const { works } = await online.toLocal({
      works: [
        { key: 'post', url: '77', chapters: [{ url: `/manga/${SLUG}/capitulo-112/` }, { url: '/manga/outra/capitulo-1/' }] },
        { key: 'gone', url: '404', chapters: [{ url: `/manga/x/capitulo-1/`, number: '1' }] },
        { key: 'home', url: '5', chapters: [] },
      ],
    });

    expect(requests.map((request) => request.url)).toEqual([`${SITE}/?p=77`, `${SITE}/?p=404`, `${SITE}/?p=5`]);
    expect(works).toEqual([
      {
        key: 'post',
        manga: { id: SLUG, url: `${SITE}/obra/${SLUG}/`, metadata: { slug: SLUG, postId: '77' } },
        chapters: [
          { url: `/manga/${SLUG}/capitulo-112/`, chapter: { id: 'capitulo-112' } },
          { url: '/manga/outra/capitulo-1/', unmatched: true },
        ],
      },
      { key: 'gone', manga: null, chapters: [{ url: '/manga/x/capitulo-1/', unmatched: true }] },
      { key: 'home', manga: null, chapters: [] },
    ]);
  });

  it('reports site failures while resolving a post ID as typed errors', async () => {
    const { identity: online } = identity({ '9': 503 });

    await expect(online.toLocal({ works: [{ key: 'w', url: '9', chapters: [] }] })).rejects.toMatchObject({
      code: 'HTTP_ERROR',
      details: { status: 503 },
    });
  });

  it('exports the post ID when known, else /obra/<slug>/, with /manga/ chapter paths', async () => {
    const { identity: offline, requests } = identity();
    const chapter = { sourceId: manifest.id, id: 'capitulo-112', mangaId: SLUG, name: 'Capítulo 112', url: '', metadata: {} };
    const back = await offline.toUpstream({
      works: [
        {
          key: 'post',
          manga: { sourceId: manifest.id, id: SLUG, title: 'Cavaleiro', url: '', metadata: { slug: SLUG, postId: '77' } },
          chapters: [chapter, { ...chapter, id: 'capitulo-9', mangaId: 'outra' }],
        },
        { key: 'slug', manga: { sourceId: manifest.id, id: SLUG, title: 'Cavaleiro', url: '', metadata: {} }, chapters: [chapter] },
        { key: 'bad', manga: { sourceId: manifest.id, id: 'a/b', title: 'X', url: '', metadata: {} }, chapters: [] },
      ],
    });

    expect(requests).toHaveLength(0);
    expect(back.works).toEqual([
      {
        key: 'post',
        url: '77',
        chapters: [
          { id: 'capitulo-112', url: `/manga/${SLUG}/capitulo-112/` },
          { id: 'capitulo-9', url: null },
        ],
      },
      { key: 'slug', url: `/obra/${SLUG}/`, chapters: [{ id: 'capitulo-112', url: `/manga/${SLUG}/capitulo-112/` }] },
      { key: 'bad', url: null, chapters: [] },
    ]);
  });
});
