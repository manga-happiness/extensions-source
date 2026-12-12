import { readFileSync } from 'node:fs';

const routes = { '/search/medias': 'search.json', '/genres': 'genres.json', '/tags': 'tags.json' };

/** Controlled package check: the API work search (and filter lists) of the synthetic fixtures. */
export const packageCheck = () => ({
  query: 'fixture',
  id: '87',
  respond: (url) => {
    if (url.hostname !== 'api.yomumangas.com' || !(url.pathname in routes)) {
      throw new Error('Unexpected controlled request: ' + url.href);
    }

    return Response.json(JSON.parse(readFileSync(new URL('./' + routes[url.pathname], import.meta.url), 'utf8')));
  },
});
