import { describe, expect, it } from 'vitest';
import { fetchHeaders } from './fetch-headers.js';

const SITE = 'https://aurora.example.test';

describe('browser headers per fetch kind', () => {
  it('reports how the target relates to the page it comes from', () => {
    const from = `${SITE}/manga/obra/1`;

    expect(fetchHeaders('document', 'https://link.other.test/go?x=1', SITE, { from })).toMatchObject({
      'Sec-Fetch-Site': 'cross-site',
      Referer: `${SITE}/`,
    });
    expect(fetchHeaders('document', 'https://gate.example.test/go', SITE, { from })['Sec-Fetch-Site']).toBe('same-site');
    expect(fetchHeaders('xhr', `${SITE}/api/key?v=1#part`, SITE, { from: `${from}?a=1#top` })).toMatchObject({
      'Sec-Fetch-Site': 'same-origin',
      Referer: `${from}?a=1`,
    });
  });

  it('sends Origin on unsafe methods and cross-origin XHRs only', () => {
    expect(fetchHeaders('xhr', `${SITE}/api`, SITE)).not.toHaveProperty('Origin');
    expect(fetchHeaders('xhr', `${SITE}/api`, SITE, { method: 'post' }).Origin).toBe(SITE);
    expect(fetchHeaders('xhr', 'https://api.other.test/data', SITE).Origin).toBe(SITE);
    expect(fetchHeaders('document', 'https://api.other.test/', SITE)).not.toHaveProperty('Origin');
  });

  it('leaves fetch metadata and the Referer out where browsers do, and keeps the caller headers', () => {
    const insecure = fetchHeaders('document', 'http://plain.other.test/', SITE, { from: `${SITE}/page` });

    expect(Object.keys(insecure).filter((name) => name.startsWith('Sec-Fetch'))).toEqual([]);
    expect(insecure).not.toHaveProperty('Referer');
    expect(insecure['Upgrade-Insecure-Requests']).toBe('1');
    expect(fetchHeaders('xhr', `${SITE}/api`, SITE, { headers: { Accept: 'application/json', 'Sec-Fetch-Site': 'none' } })).toMatchObject({
      Accept: 'application/json',
      'Sec-Fetch-Site': 'none',
    });
  });
});
