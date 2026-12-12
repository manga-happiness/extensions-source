// SPDX-License-Identifier: MIT
// TaoSect AJAX search body: PHP-serialized WP_Query arguments whose string lengths count UTF-8 bytes.

export const SEARCH_ACTION = 'solicita_mais_projetos_pesquisa';
export const PAGE_LIMIT = 10;

const encoder = new TextEncoder();
const phpString = (value: string) => `s:${encoder.encode(value).byteLength}:"${value}";`;

/** `application/x-www-form-urlencoded` value encoding, matching java.net.URLEncoder for this payload. */
export const formEncode = (value: string) => new URLSearchParams([['', value]]).toString().slice(1);

/** Serialized WP_Query arguments that the site's AJAX search unserializes after one URL decoding. */
export function serializedQuery(query: string, categoryId?: string): string {
  const entries = [
    phpString('posts_per_page') + phpString(String(PAGE_LIMIT)),
    // The site pages through `pagina`; `paged` stays 1.
    phpString('paged') + 'i:1;',
    phpString('post_type') + phpString('projetos'),
    phpString('orderby') + phpString('date'),
    phpString('order') + phpString('ASC'),
    phpString('s') + phpString(query),
  ];

  if (categoryId !== undefined) {
    entries.push(
      phpString('tax_query') +
        'a:1:{i:0;a:4:{' +
        phpString('taxonomy') +
        phpString('generos') +
        phpString('field') +
        phpString('term_id') +
        phpString('terms') +
        `a:1:{i:0;i:${categoryId};}` +
        phpString('operator') +
        phpString('IN') +
        '}}',
    );
  }

  return `a:${entries.length}:{${entries.join('')}}`;
}

/** Request body: `args` is form-encoded twice, as the site's own search script posts it. */
export function searchBody(page: number, query: string, categoryId?: string): string {
  return `action=${SEARCH_ACTION}&pagina=${page}&args=${formEncode(formEncode(serializedQuery(query, categoryId)))}`;
}
