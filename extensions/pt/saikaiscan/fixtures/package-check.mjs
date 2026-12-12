import { readFileSync } from 'node:fs';

const routes = { '/api/stories': 'stories.json', '/api/genres': 'genres.json' };

/** Controlled package check: the story search (and genre list) of the synthetic API fixtures. */
export const packageCheck = () => ({
  query: 'fixture',
  id: 'fixture-story-one',
  respond: (url) => {
    if (url.hostname !== 'api.housesaikai.net' || !(url.pathname in routes)) {
      throw new Error('Unexpected controlled request: ' + url.href);
    }

    return Response.json(JSON.parse(readFileSync(new URL('./' + routes[url.pathname], import.meta.url), 'utf8')));
  },
});
