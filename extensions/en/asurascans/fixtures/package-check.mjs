import { readFileSync } from 'node:fs';

const text = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

/** Controlled package check: the series API search (plus creators and browse genres) of the synthetic fixtures. */
export const packageCheck = () => ({
  query: 'Fixture',
  id: 'fixture-series-3',
  respond: (url) => {
    if (url.origin + url.pathname === 'https://api.asurascans.com/api/series') {
      return Response.json(JSON.parse(text('./series-first.json')));
    }

    if (url.href === 'https://api.asurascans.com/api/creators') return Response.json(JSON.parse(text('./creators.json')));
    if (url.href === 'https://asurascans.com/browse') {
      return new Response(text('./browse.html'), { headers: { 'Content-Type': 'text/html' } });
    }

    throw new Error('Unexpected controlled request: ' + url.href);
  },
});
