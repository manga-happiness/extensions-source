import { readFileSync } from 'node:fs';

const catalog = readFileSync(new URL('./catalog.html', import.meta.url), 'utf8');

/** Controlled package check: the aurora catalogue page that answers searches, from the synthetic fixtures. */
export const packageCheck = () => ({
  query: 'sintética',
  id: 'obra-sintetica',
  respond: (url) => {
    if (url.origin !== 'https://mugiwarasoficial.org' || url.pathname !== '/catalogo') {
      throw new Error('Unexpected controlled request: ' + url.href);
    }

    return new Response(catalog, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  },
});
