import { readFileSync } from 'node:fs';

const search = JSON.parse(readFileSync(new URL('./search.json', import.meta.url), 'utf8'));

/** Controlled package check: the `POST /api/series` search of the synthetic fixtures. */
export const packageCheck = () => ({
  query: 'Lobo',
  id: 'busca-fixture',
  respond: (url) => {
    if (url.pathname !== '/api/series') throw new Error('Unexpected controlled request: ' + url.href);

    return Response.json(search);
  },
});
