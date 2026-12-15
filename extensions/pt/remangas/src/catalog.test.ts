import { describe, expect, it, vi } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import comics from '../fixtures/comics.json' with { type: 'json' };
import genres from '../fixtures/genres.json' with { type: 'json' };
import recent from '../fixtures/recent.json' with { type: 'json' };
import signerScript from '../fixtures/signer.js?raw';
import { createSource } from './index.js';
import { parseSigner } from './signer.js';

const SITE_ID = '00000000-0000-0000-0000-000000000003';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const script = (body: string) => new Response(body, { headers: { 'content-type': 'application/javascript' } });
/**
 * Fixed test vectors: base64url SHA-256 of `GET|<path>|<site id>|slot24|<token>|abcdefgh`, computed once outside
 * the repository with an independent SHA-256 (Node `createHash`), so the source's Web Crypto signing is checked.
 */
const SIGNATURES = {
  comics: '3divboTVTyBAvU8opc7zAcuVTLoFukWpn1ECs33_CTg',
  recent: 'eEWRxcOS-40sjyAoiZx5l1YsH-YNdZUjQUIS4e1T2Pk',
  comicsRotated: 'eyGyjXZlEmKPcTDsnCFexJUXN-oZSHVthqMLHxn3qDs',
};

function fixture(respond?: (request: HttpRequest) => Response | undefined) {
  const requests: HttpRequest[] = [];
  let now = 0;
  const context = createDefaultContext({
    clock: {
      now: () => now,
      async sleep(ms, signal) {
        signal?.throwIfAborted();
        now += ms;
      },
    },
    http: {
      async request(input) {
        requests.push(input);
        const custom = respond?.(input);

        if (custom) return custom;
        const url = new URL(input.url);

        if (url.pathname === '/_nix/signer.js') return script(signerScript);
        if (url.pathname === '/api/v1/comics') return json(comics);
        if (url.pathname === '/api/v1/chapters/recent') return json(recent);
        if (url.pathname === '/api/v1/genres') return json(genres);

        throw new Error(`Unexpected controlled request: ${input.url}`);
      },
    },
  });

  return { source: createSource(context), requests, now: () => now };
}

describe('NoxManga request signing', () => {
  it('reads slot, key and token from the reversed strings of signer.js', () => {
    expect(parseSigner(signerScript)).toEqual({ slot: 'slot24', key: 'abcdefgh', token: 'token123456' });
    expect(() => parseSigner('const z = ["a"];')).toThrow(expect.objectContaining({ code: 'INVALID_RESPONSE' }));
    expect(() => parseSigner('const z = ["a"]; s = r(z[5]); k = j(z.slice(0, 1)); t = j(z.slice(1));')).toThrow(
      expect.objectContaining({ code: 'INVALID_RESPONSE' }),
    );
  });

  it('fetches the signer once and signs every API request with the encoded path', async () => {
    const { source, requests } = fixture();

    await source.getPopularManga(1);
    await source.getLatestUpdates(1);
    expect(requests.map((request) => new URL(request.url).pathname)).toEqual([
      '/_nix/signer.js',
      '/api/v1/comics',
      '/api/v1/chapters/recent',
    ]);
    expect(requests[1]!.headers).toMatchObject({
      'X-Site-ID': SITE_ID,
      'X-Web-Slot': 'slot24',
      'X-Web-Token': 'token123456',
      'X-Web-Signature': SIGNATURES.comics,
    });
    expect(requests[2]!.headers!['X-Web-Signature']).toBe(SIGNATURES.recent);
    expect(requests[0]!.headers).not.toHaveProperty('X-Web-Signature');
  });

  it('refreshes the signer once on 401 and never loops', async () => {
    let signers = 0;
    let unauthorized = 0;
    const rotated = signerScript.replace('"321nekot"', '"999nekot"');
    const { source, requests } = fixture((request) => {
      const path = new URL(request.url).pathname;

      if (path === '/_nix/signer.js') return script(++signers === 1 ? signerScript : rotated);
      if (path === '/api/v1/comics' && request.headers!['X-Web-Token'] === 'token123456') {
        unauthorized++;

        return json({ error: 'expired' }, 401);
      }

      return undefined;
    });

    expect((await source.getPopularManga(1)).items).toHaveLength(2);
    expect(unauthorized).toBe(1);
    expect(requests.at(-1)!.headers).toMatchObject({
      'X-Web-Token': 'token999456',
      'X-Web-Signature': SIGNATURES.comicsRotated,
    });

    const always = fixture((request) => (new URL(request.url).pathname === '/api/v1/comics' ? json({}, 401) : undefined));

    await expect(always.source.getPopularManga(1)).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 401 } });
    expect(always.requests.map((request) => new URL(request.url).pathname)).toEqual([
      '/_nix/signer.js',
      '/api/v1/comics',
      '/_nix/signer.js',
      '/api/v1/comics',
    ]);
  });

  it('fails without Web Crypto and when the signer cannot be read', async () => {
    const { source } = fixture();

    vi.stubGlobal('crypto', {});

    try {
      await expect(source.getPopularManga(1)).rejects.toMatchObject({ code: 'UNSUPPORTED_CAPABILITY' });
    } finally {
      vi.unstubAllGlobals();
    }

    await expect(
      fixture((request) => (request.url.endsWith('/signer.js') ? script('nothing here') : undefined)).source.getPopularManga(1),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(
      fixture((request) => (request.url.endsWith('/signer.js') ? new Response('x', { status: 404 }) : undefined)).source.getPopularManga(1),
    ).rejects.toMatchObject({ code: 'HTTP_ERROR' });
  });
});

describe('NoxManga catalogue port', () => {
  it('lists comics with their details and paging', async () => {
    const { source, requests } = fixture();
    const result = await source.getPopularManga(1);

    expect(new URL(requests[1]!.url).search).toBe('?page=1&per_page=24');
    expect(result.hasNextPage).toBe(true);
    expect(result.items).toEqual([
      {
        sourceId: 'pt.noxmanga',
        id: 'obra-fixture',
        title: 'Obra Fixture',
        url: 'https://noxmangas.org/manga/obra-fixture',
        metadata: { slug: 'obra-fixture' },
        coverUrl: 'https://cdn.example.test/covers/obra-fixture.webp',
        status: 'hiatus',
        genres: ['Manhwa', 'Ação', 'Drama'],
        alternateTitles: ['Fixture Work'],
        description: 'Sinopse “controlada”.',
      },
      {
        sourceId: 'pt.noxmanga',
        id: 'segunda-fixture',
        title: 'Segunda Fixture',
        url: 'https://noxmangas.org/manga/segunda-fixture',
        metadata: { slug: 'segunda-fixture' },
        status: 'unknown',
      },
    ]);
  });

  it('lists unique works of recent chapters for latest updates', async () => {
    const { source, requests } = fixture();
    const result = await source.getLatestUpdates(2);

    expect(new URL(requests[1]!.url).search).toBe('?page=2&per_page=24&unique=true&sort=new');
    expect(result.hasNextPage).toBe(false);
    expect(result.items.map((item) => [item.id, item.coverUrl])).toEqual([
      ['obra-fixture', 'https://cdn.example.test/covers/obra-fixture.webp'],
      ['segunda-fixture', undefined],
    ]);
  });

  it('searches with the text and every selected filter, sorting by popularity by default', async () => {
    const { source, requests, now } = fixture();

    await source.getSearchManga({ page: 2, query: ' Ação ', filters: { type: 'manhwa', adult: 'false', genre: 'acao' } });
    await source.getSearchManga({ page: 1, filters: { sort: 'views', status: 'completed', demographic: 'seinen' } });
    await source.getSearchManga({ page: 1 });
    expect(requests.slice(1).map((request) => new URL(request.url).search)).toEqual([
      `?${new URLSearchParams({ page: '2', per_page: '24', q: 'Ação', sort: 'popular', type: 'manhwa', adult: 'false', genre: 'acao' })}`,
      '?page=1&per_page=24&sort=views&status=completed&demographic=seinen',
      '?page=1&per_page=24&sort=popular',
    ]);
    // Three API requests per second, spaced as upstream; the signer path is not limited.
    expect(now()).toBeCloseTo(2000 / 3);
  });

  it('validates filters and loads genre choices with a slug', async () => {
    const { source, requests } = fixture();

    await expect(source.getSearchManga({ page: 1, filters: { type: 'comic' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(source.getSearchManga({ page: 0 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(requests).toHaveLength(0);
    const definitions = await source.getFilters();

    expect(definitions.map((filter) => [filter.id, filter.defaultValue])).toEqual([
      ['sort', 'popular'],
      ['type', ''],
      ['status', ''],
      ['demographic', ''],
      ['adult', ''],
      ['genre', ''],
    ]);
    expect(definitions[5]).toMatchObject({
      dynamic: true,
      choices: [
        { value: '', label: 'Todos' },
        { value: 'acao', label: 'Ação' },
        { value: 'romance', label: 'Romance' },
      ],
    });
  });

  it('classifies challenges, failures and changed payloads instead of returning empty results', async () => {
    const challenge = fixture((request) =>
      request.url.includes('/api/')
        ? new Response('<html><head><script>window._cf_chl_opt = {};</script></head></html>', {
            status: 403,
            headers: { 'content-type': 'text/html' },
          })
        : undefined,
    );

    await expect(challenge.source.getPopularManga(1)).rejects.toMatchObject({ code: 'CHALLENGE' });
    await expect(
      fixture((request) => (request.url.includes('/api/') ? json({}, 500) : undefined)).source.getPopularManga(1),
    ).rejects.toMatchObject({
      code: 'HTTP_ERROR',
    });
    await expect(
      fixture((request) => (request.url.includes('/api/') ? json({ page: 1 }) : undefined)).source.getPopularManga(1),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});
