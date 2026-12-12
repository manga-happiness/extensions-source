import { describe, expect, it } from 'vitest';
import { extractNextJsHtml, extractNextJsResponse, extractNextJsRsc, hasKeys } from './next-js.js';

const pushes = (...rows: unknown[]) => rows.map((row) => `<script>self.__next_f.push(${JSON.stringify(row)})</script>`).join('');

describe('Next.js flight extraction', () => {
  it('resolves outlined models, text chunks and React Flight markers', () => {
    const text = 'Sinopse com acentuação ✓ 😀';
    const bytes = new TextEncoder().encode(text).byteLength.toString(16);
    const body = [
      `5:T${bytes},${text}`,
      '6:[["a",1],["b","$undefined"]]',
      '7:["x","y"]',
      '8:{"nested":{"deep":"$$literal"}}',
      '9:["$","div",null,{"children":{"value":"$@8"}}]',
      'a:{"target":true,"text":"$5","map":"$Q6","set":"$W7","date":"$D2026-01-05T00:00:00.000Z","big":"$n9007199254740993","path":"$9:props:children:value:nested:deep","missing":"$ff","inf":"$-Infinity"}',
      '',
    ].join('\n');

    expect(extractNextJsRsc(body, hasKeys(['target']))).toEqual({
      target: true,
      text,
      map: { a: 1, b: null },
      set: ['x', 'y'],
      date: '2026-01-05T00:00:00.000Z',
      big: '9007199254740993',
      path: '$literal',
      missing: '$ff',
      inf: '-Infinity',
    });
    // A reference cycle stops at the row being resolved.
    expect(extractNextJsRsc('b:{"self":"$b"}\n', hasKeys(['self']))).toEqual({ self: { self: '$b' } });
  });

  it('joins pushes cut mid-row, decodes binary pushes and accepts alternative key names', () => {
    const stream = '1:{"updates":[{"name":"Obra","url":"obra"}]}\n';
    const binary = btoa(String.fromCharCode(...new TextEncoder().encode('2:{"other":true}\n')));
    const html = `<html><body><script src="/x.js"></script>${pushes([0], [1, stream.slice(0, 10)], [1, stream.slice(10)], [3, binary])}</body></html>`;

    expect(extractNextJsHtml(html, hasKeys(['series', 'updates']))).toEqual({ updates: [{ name: 'Obra', url: 'obra' }] });
    expect(extractNextJsHtml(html, hasKeys(['other']))).toEqual({ other: true });
    expect(extractNextJsHtml(html, hasKeys(['absent']))).toBeUndefined();
  });

  it('falls back to the Pages Router data', () => {
    const data = JSON.stringify({ props: { pageProps: { serie: { slug: 'obra', chapters: [] } } }, page: '/obra' });
    const html = `<html><body><script id="__NEXT_DATA__" type="application/json">${data}</script></body></html>`;

    expect(extractNextJsHtml(html, hasKeys(['slug'], ['chapters']))).toEqual({ slug: 'obra', chapters: [] });
  });

  it('dispatches on the response content type and refuses other bodies', async () => {
    const rsc = new Response('0:{"pages":[]}\n', { headers: { 'content-type': 'text/x-component' } });
    const json = new Response('{"pages":[]}', { headers: { 'content-type': 'application/json' } });

    expect(await extractNextJsResponse(rsc, hasKeys(['pages']))).toEqual({ pages: [] });
    await expect(extractNextJsResponse(json, hasKeys(['pages']))).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
