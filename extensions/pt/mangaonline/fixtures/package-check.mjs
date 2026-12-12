import { readFileSync } from 'node:fs';

const list = readFileSync(new URL('./list.html', import.meta.url), 'utf8');

/** Controlled package check: every search request answers with the synthetic list page. */
export const packageCheck = () => ({
  query: 'fixture',
  id: 'fixture-work-one',
  respond: (url) => {
    if (url.hostname !== 'mangaonline.love') throw new Error('Unexpected controlled request: ' + url.href);

    return new Response(list, { headers: { 'content-type': 'text/html; charset=UTF-8' } });
  },
});
