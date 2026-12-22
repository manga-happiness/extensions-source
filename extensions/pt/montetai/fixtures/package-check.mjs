import { readFileSync } from 'node:fs';

const catalog = readFileSync(new URL('./catalog.html', import.meta.url), 'utf8');

/** Controlled package check: every search request is the `/obras/` catalog. */
export const packageCheck = () => ({
  query: 'cavaleiro',
  id: 'cavaleiro-sintetico',
  respond: (url) => {
    if (url.pathname !== '/obras/') throw new Error('Unexpected controlled request: ' + url.href);

    return new Response(catalog, { headers: { 'content-type': 'text/html; charset=UTF-8' } });
  },
});
