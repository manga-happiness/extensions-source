import { describe, expect, it } from 'vitest';
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import { FakeBrowserCapability, FakeBrowserPage } from '@manga-happiness/extractor-testkit';
import titles from '../fixtures/titles.json' with { type: 'json' };
import { sources } from './index.js';
import { vrfPeriod } from './vrf.js';
import type { SiteKeys } from './vrf.js';

const HOUR = 3_600_000;
const SITE_TIME = Date.parse('2026-12-24T12:00:00Z');
const KEYS: SiteKeys = { prefix: 'mfa', sign: '11'.repeat(32), data: '22'.repeat(32) };

/** A site that refuses requests signed more than one period off its time, read by a host whose clock is [skew] off. */
function site(skew: number, homeDate = true) {
  let elapsed = 0;
  let hostSkew = skew;
  const signed: string[] = [];
  const siteNow = () => SITE_TIME + elapsed;
  const context = createDefaultContext({
    clock: {
      now: () => siteNow() + hostSkew,
      sleep: async (ms) => {
        elapsed += ms;
      },
    },
    browser: new FakeBrowserCapability({ page: () => new FakeBrowserPage({ evaluate: () => ({ ...KEYS }) }) }),
    http: {
      async request(input) {
        const url = new URL(input.url);
        const date = { date: new Date(siteNow()).toUTCString() };

        if (url.pathname === '/') {
          return new Response('<script src="https://static.mangafire.test/polyfill-1.js"></script>', { headers: homeDate ? date : {} });
        }

        const period = url.searchParams.get('vrf')!.split('.')[1]!;

        signed.push(period);

        return Math.abs(parseInt(period, 36) - parseInt(vrfPeriod(siteNow()), 36)) > 1
          ? Response.json({ code: 'invalid_vrf' }, { status: 403, headers: date })
          : Response.json(titles, { headers: date });
      },
    },
  });

  return {
    source: sources['en.mangafire']!.createSource(context),
    signed,
    setSkew(value: number) {
      hostSkew = value;
    },
  };
}

describe('MangaFire site time', () => {
  it.each([-3 * HOUR, 0, 3 * HOUR])("signs with the site's time when the host's clock is %d ms off", async (skew) => {
    const { source, signed } = site(skew);

    expect((await source.getPopularManga(1)).items.length).toBeGreaterThan(0);
    expect(signed).toEqual([vrfPeriod(SITE_TIME)]);
  });

  it('follows the site again after the host corrects its clock, without repeating the refused request', async () => {
    const { source, signed, setSkew } = site(3 * HOUR);

    await source.getPopularManga(1);
    setSkew(0);
    await expect(source.getPopularManga(1)).rejects.toMatchObject({ code: 'HTTP_ERROR', details: { status: 403 } });
    expect(signed).toHaveLength(2);
    expect((await source.getPopularManga(1)).items.length).toBeGreaterThan(0);
    expect(signed).toHaveLength(3);
  });

  it("keeps the host's clock when the home page has no date", async () => {
    const { source } = site(0, false);

    expect((await source.getPopularManga(1)).items.length).toBeGreaterThan(0);
  });
});
