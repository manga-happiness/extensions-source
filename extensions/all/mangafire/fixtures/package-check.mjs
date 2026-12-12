import { readFileSync } from 'node:fs';

const titles = JSON.parse(readFileSync(new URL('./titles.json', import.meta.url), 'utf8'));

/** Controlled package check: the VRF-signed title search; the API filters by language, so every language serves it. */
export const packageCheck = () => ({
  query: 'synthetic',
  id: 'abc12',
  respond: (url) => {
    if (url.pathname !== '/api/titles') throw new Error('Unexpected controlled request: ' + url.href);

    return Response.json(titles);
  },
});
