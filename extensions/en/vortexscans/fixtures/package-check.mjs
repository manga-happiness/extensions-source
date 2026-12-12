import { readFileSync } from 'node:fs';

const json = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const routes = { '/api/query': json('./query.json'), '/api/posts': json('./posts.json') };

/** Controlled package check: the Iken search and its novel list, from the synthetic API fixtures. */
export const packageCheck = () => ({
  query: 'tower',
  id: '352',
  respond: (url) => {
    if (url.hostname !== 'api.vortexscans.org' || !(url.pathname in routes)) {
      throw new Error('Unexpected controlled request: ' + url.href);
    }

    return Response.json(routes[url.pathname]);
  },
});
