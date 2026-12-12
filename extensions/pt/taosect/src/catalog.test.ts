import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest } from '@manga-happiness/extractor-sdk';
import reader from '../fixtures/reader.html?raw';
import first from '../fixtures/search-first.html?raw';
import last from '../fixtures/search-last.html?raw';
import { createSource } from './index.js';

const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=UTF-8' } });

function fixture(respond?: (request: HttpRequest) => Response) {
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

        if (respond) return respond(input);
        const url = new URL(input.url);

        if (url.pathname === '/leitor-online/') return html(reader);
        if (url.pathname === '/wp-admin/admin-ajax.php') {
          return html(new URLSearchParams(String(input.body)).get('pagina') === '2' ? last : first);
        }

        throw new Error(`Unexpected controlled request: ${input.url}`);
      },
    },
  });

  return { source: createSource(context), requests, now: () => now };
}

/** The `args` field is form-encoded twice; decode both layers back to the PHP payload. */
const payload = (request: HttpRequest) => {
  const once = new URLSearchParams(String(request.body)).get('args')!;

  return new URLSearchParams(`x=${once}`).get('x')!;
};

describe('TaoSect catalogue port', () => {
  it('lists only the popular container and derives titles from project slugs', async () => {
    const { source, requests } = fixture();
    const result = await source.getPopularManga(1);

    expect(result.hasNextPage).toBe(false);
    expect(result.items).toEqual([
      {
        sourceId: 'pt.taosect',
        id: 'fixture-project-one',
        title: 'Fixture Project One',
        url: 'https://taosect.com/projeto/fixture-project-one/',
        metadata: { slug: 'fixture-project-one' },
        coverUrl: 'https://taosect.com/wp-content/uploads/fixture-one-190x300.png',
      },
      {
        sourceId: 'pt.taosect',
        id: 'second-fixture-san',
        title: 'Second Fixture San',
        url: 'https://taosect.com/projeto/second-fixture-san/',
        metadata: { slug: 'second-fixture-san' },
        coverUrl: 'https://taosect.com/wp-content/uploads/fixture-two-211x300.jpg',
      },
    ]);
    expect(requests[0]?.url).toBe('https://taosect.com/leitor-online/');
    expect(await source.getPopularManga(2)).toEqual({ items: [], page: 2, hasNextPage: false });
    expect(requests).toHaveLength(1);
  });

  it('posts the serialized WordPress query with UTF-8 byte lengths and pages by 10 items', async () => {
    const { source, requests, now } = fixture();
    const one = await source.getSearchManga({ page: 1, query: '  Ação & "Luta"  ' });

    expect(one.items).toHaveLength(10);
    expect(one.hasNextPage).toBe(true);
    expect(one.items[0]).toMatchObject({
      id: 'search-fixture-01',
      title: 'Search Fixture 01',
      description: 'Resumo 01.',
      genres: ['Romance'],
      coverUrl: 'https://taosect.com/wp-content/uploads/search-01-211x300.jpg',
    });
    const request = requests[0]!;
    const body = new URLSearchParams(String(request.body));

    expect(request).toMatchObject({ url: 'https://taosect.com/wp-admin/admin-ajax.php', method: 'POST' });
    expect(request.headers).toMatchObject({
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
    });
    expect(body.get('action')).toBe('solicita_mais_projetos_pesquisa');
    expect(body.get('pagina')).toBe('1');
    expect(payload(request)).toBe(
      'a:6:{s:14:"posts_per_page";s:2:"10";s:5:"paged";i:1;s:9:"post_type";s:8:"projetos";' +
        's:7:"orderby";s:4:"date";s:5:"order";s:3:"ASC";s:1:"s";s:15:"Ação & "Luta"";}',
    );

    const two = await source.getSearchManga({ page: 2, query: 'Ação & "Luta"' });

    expect(two.hasNextPage).toBe(false);
    expect(two.items.map((item) => item.id)).toEqual(['acao-e-luta', 'br-last-fixture']);
    expect(two.items[0]).toMatchObject({
      title: 'Ação & Luta – Edição',
      description: 'Um resumo controlado com “aspas” e acentuação...',
      genres: ['Ação', 'Drama'],
    });
    expect(two.items[1]).not.toHaveProperty('genres');
    expect(new URLSearchParams(String(requests[1]!.body)).get('pagina')).toBe('2');
    expect(now()).toBeGreaterThanOrEqual(500);
  });

  it('adds the category tax_query only for a selected term and validates filters', async () => {
    const { source, requests } = fixture();

    await source.getSearchManga({ page: 1, filters: { category: '24' } });
    expect(payload(requests[0]!)).toContain(
      's:1:"s";s:0:"";s:9:"tax_query";a:1:{i:0;a:4:{s:8:"taxonomy";s:7:"generos";s:5:"field";s:7:"term_id";' +
        's:5:"terms";a:1:{i:0;i:24;}s:8:"operator";s:2:"IN";}}}',
    );
    expect(payload(requests[0]!)).toMatch(/^a:7:/);
    await source.getSearchManga({ page: 1, filters: { category: '' } });
    expect(payload(requests[1]!)).not.toContain('tax_query');
    await expect(source.getSearchManga({ page: 1, filters: { category: '1 OR 1' } })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    expect((await source.getFilters())[0]?.choices).toContainEqual({ value: '116', label: 'Yuri' });
  });

  it('treats an empty fragment as the end of results', async () => {
    const { source } = fixture(() => html(''));

    expect(await source.getSearchManga({ page: 3, query: 'nothing' })).toEqual({ items: [], page: 3, hasNextPage: false });
  });

  it('classifies verification pages, failed requests and unexpected documents instead of returning empty results', async () => {
    const challenge = fixture(() => html('<html><head><title>Just a moment...</title></head><body class="cf-chl-x"></body></html>', 403));

    await expect(challenge.source.getSearchManga({ page: 1, query: 'x' })).rejects.toMatchObject({ code: 'CHALLENGE' });
    await expect(fixture(() => html('erro', 500)).source.getSearchManga({ page: 1, query: 'x' })).rejects.toMatchObject({
      code: 'HTTP_ERROR',
    });
    await expect(
      fixture(() => html('<!doctype html><html><body>home</body></html>')).source.getSearchManga({ page: 1 }),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    await expect(fixture(() => html('<html><body>changed</body></html>')).source.getPopularManga(1)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    await expect(
      fixture(() =>
        html('<article class="manga_item"><h2 class="titulo_manga_item"><a href="https://evil.test/projeto/x/">x</a></h2></article>'),
      ).source.getSearchManga({ page: 1, query: 'x' }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('does not offer latest updates', async () => {
    await expect(fixture().source.getLatestUpdates(1)).rejects.toMatchObject({ code: 'UNSUPPORTED_CAPABILITY' });
  });
});
