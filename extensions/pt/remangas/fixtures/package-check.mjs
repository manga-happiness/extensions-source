import { readFileSync } from 'node:fs';

const text = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const routes = { '/api/v1/comics': 'comics.json', '/api/v1/genres': 'genres.json' };

/** Controlled package check: the synthetic signer script and the signed comic search. */
export const packageCheck = () => ({
  query: 'fixture',
  id: 'obra-fixture',
  respond: (url) => {
    if (url.pathname === '/_nix/signer.js') {
      return new Response(text('./signer.js'), { headers: { 'content-type': 'text/javascript' } });
    }

    if (url.pathname in routes) return Response.json(JSON.parse(text('./' + routes[url.pathname])));

    throw new Error('Unexpected controlled request: ' + url.href);
  },
});
