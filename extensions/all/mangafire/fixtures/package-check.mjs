import { readFileSync } from 'node:fs';

const titles = JSON.parse(readFileSync(new URL('./titles.json', import.meta.url), 'utf8'));

/** Controlled package check: the signed v2 title search (a plain JSON body passes unencrypted); the API filters by language, so every language serves it. */
export const packageCheck = () => ({
  query: 'synthetic',
  id: 'abc12',
  respond: (url) => {
    if (url.pathname !== '/api/v2/titles') throw new Error('Unexpected controlled request: ' + url.href);

    return Response.json(titles);
  },
});
