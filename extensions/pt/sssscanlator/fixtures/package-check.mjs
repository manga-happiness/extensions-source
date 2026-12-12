import { readFileSync } from 'node:fs';

const routes = { '/list': 'list.json', '/genres': 'genres.json' };

/** Controlled package check: the `/list` search (and genre list) of the synthetic fixtures. */
export const packageCheck = () => ({
  query: 'fixture',
  id: 'obra-fixture',
  respond: (url) => {
    if (!(url.pathname in routes)) throw new Error('Unexpected controlled request: ' + url.href);

    return Response.json(JSON.parse(readFileSync(new URL('./' + routes[url.pathname], import.meta.url), 'utf8')));
  },
});
