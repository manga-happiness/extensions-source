import { readFileSync } from 'node:fs';

const text = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const details = JSON.parse(text('./details.json'));

/** Controlled package check: the home page, its env script and the work search of the synthetic fixtures. */
export const packageCheck = () => ({
  query: 'zombie',
  id: '1625',
  respond: (url) => {
    if (url.href === 'https://imperiodabritannia.net/') {
      return new Response(text('./home.html'), { headers: { 'content-type': 'text/html' } });
    }

    if (url.href === 'https://imperiodabritannia.net/assets/env-synthetic.js') {
      return new Response(text('./env-script.txt'), { headers: { 'content-type': 'text/javascript' } });
    }

    if (url.hostname === 'api.imperiodabritannia.net' && url.pathname === '/api/obras') {
      return Response.json({ obras: [details.obra], pagination: { hasNextPage: false } });
    }

    throw new Error('Unexpected controlled request: ' + url.href);
  },
});
