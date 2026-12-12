import { readFileSync } from 'node:fs';

const archive = readFileSync(new URL('./archive.html', import.meta.url), 'utf8');

/** Controlled package check: every search request is the madara AJAX archive. */
export const packageCheck = () => ({
  query: 'martial',
  id: 'martial-god-regressed-to-level-2',
  respond: (url) => {
    if (url.pathname !== '/wp-admin/admin-ajax.php') throw new Error('Unexpected controlled request: ' + url.href);

    return new Response(archive, { headers: { 'content-type': 'text/html; charset=UTF-8' } });
  },
});
