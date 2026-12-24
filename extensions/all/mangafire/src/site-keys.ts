// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire/.../VrfSigner.kt (`readKeys`, `keysPage`),
// 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: an SDK automatic browser task replaces the WebView: the task opens `/robots.txt` of the site (a page
// the site's scripts never run on) and evaluates the upstream page script there, returning its result instead
// of posting it to a bridge; the keys are checked before use and every failure is a typed error.
import { SourceError } from '@manga-happiness/extractor-sdk';
import type { BrowserCapability, HttpTransport, OperationOptions } from '@manga-happiness/extractor-sdk';
import type { SiteClock } from './site-clock.js';
import type { SiteKeys } from './vrf.js';

/** Upstream `SCRIPT_REGEX`: the site's script module that signs API requests. */
const SCRIPT = /https:[^"]+\/polyfill-[^"]+\.js/;
const KEY = /^[0-9a-f]{64}$/;
const PREFIX = /^[A-Za-z0-9]{1,16}$/;
const TASK_TIMEOUT_MS = 60_000;

/**
 * Upstream `keysPage`: records every key the site's module imports into Web Crypto, asks its signing function
 * for one URL and reads the `vrf` prefix from it.
 */
const KEYS_SCRIPT = `async ({ script, origin }) => {
  const keys = {};
  const importKey = SubtleCrypto.prototype.importKey;
  SubtleCrypto.prototype.importKey = function (format, key, algorithm) {
    keys[algorithm.name ?? algorithm] = Array.from(new Uint8Array(key), (byte) => byte.toString(16).padStart(2, '0')).join('');
    return importKey.apply(this, arguments);
  };
  const site = await import(script);
  const sign = Object.values(site).find((value) => typeof value === 'function' && value.length === 2);
  const { url } = await sign({ url: origin + '/api/v2/me' }, (config) => config.url);
  const prefix = new URL(url).searchParams.get('vrf').split('.')[0];
  return { prefix, sign: keys['HMAC'], data: keys['AES-GCM'] };
}`;

function siteKeys(value: unknown): SiteKeys {
  const keys = value as Partial<Record<keyof SiteKeys, unknown>> | null;

  if (
    typeof keys !== 'object' ||
    keys === null ||
    typeof keys.prefix !== 'string' ||
    !PREFIX.test(keys.prefix) ||
    typeof keys.sign !== 'string' ||
    !KEY.test(keys.sign) ||
    typeof keys.data !== 'string' ||
    !KEY.test(keys.data)
  ) {
    throw new SourceError('INVALID_RESPONSE', 'MangaFire did not reveal usable signing keys');
  }

  return { prefix: keys.prefix, sign: keys.sign, data: keys.data };
}

/**
 * The keys the site signs with now: the address of its signing module comes from the home page, and an
 * automatic browser task runs that module with `SubtleCrypto.importKey` hooked. The home page also sets [clock].
 */
export async function readSiteKeys(
  http: HttpTransport,
  browser: BrowserCapability & Required<Pick<BrowserCapability, 'run'>>,
  site: string,
  clock: SiteClock,
  options: OperationOptions,
): Promise<SiteKeys> {
  const home = await http.request({
    url: `${site}/`,
    destination: 'document',
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (!home.ok) {
    await home.body?.cancel();

    throw new SourceError('HTTP_ERROR', 'MangaFire home page failed', { url: `${site}/`, status: home.status });
  }

  clock.synchronize(home);
  const script = SCRIPT.exec(await home.text())?.[0];

  if (!script) throw new SourceError('INVALID_RESPONSE', 'MangaFire home page names no signing script', { url: `${site}/` });

  const value = await browser.run({
    url: `${site}/robots.txt`,
    origin: site,
    reason: 'Read the MangaFire signing keys',
    timeoutMs: TASK_TIMEOUT_MS,
    ...(options.operationId ? { operationId: options.operationId } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    async run(page, signal) {
      if (!page.evaluate) throw new SourceError('UNSUPPORTED_CAPABILITY', 'The browser cannot run page scripts');
      await page.goto(`${site}/robots.txt`, signal);

      return page.evaluate(KEYS_SCRIPT, { script, origin: site }, signal);
    },
  });

  return siteKeys(value);
}
