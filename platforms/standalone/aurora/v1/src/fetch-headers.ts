// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, core keiyoushi/network/BrowserHeaders.kt and BrowserRequests.kt as used
// by lib-multisrc/aurora, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: the Chrome headers of the two request kinds the platform uses, over HTTP/1.1 (the SDK transport's protocol,
// where Chrome sends no `Priority`). Client hints are left out because the host owns the User-Agent they describe,
// `Accept-Language` is the site's language instead of the device's, and the header order stays the transport's.

/** `Fetch.DOCUMENT` (a page load) or `Fetch.XHR` (the page's own `fetch()`). */
export type FetchKind = 'document' | 'xhr';

const DOCUMENT_ACCEPT =
  'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,' +
  'application/signed-exchange;v=b3;q=0.7';
const ACCEPT_LANGUAGE = 'pt-BR,pt;q=0.9';

/** The last two labels stand in for the registrable domain, as upstream does without a public suffix list. */
const registrable = (url: URL) => url.hostname.split('.').slice(-2).join('.');

function relation(initiator: URL, url: URL): 'same-origin' | 'same-site' | 'cross-site' {
  if (initiator.origin === url.origin) return 'same-origin';

  return registrable(initiator) === registrable(url) ? 'same-site' : 'cross-site';
}

/** `Referer` as browsers send it by default (strict-origin-when-cross-origin); undefined when they send none. */
function referrer(page: URL, url: URL): string | undefined {
  if (page.protocol === 'https:' && url.protocol !== 'https:') return undefined;
  if (page.origin === url.origin) return `${page.origin}${page.pathname}${page.search}`;

  return `${page.origin}/`;
}

/**
 * The headers Chrome adds to a request of [kind] to [url], made from the site [site] or from the page [from]. Headers the
 * caller sets itself win, as upstream keeps the ones a request already has.
 */
export function fetchHeaders(
  kind: FetchKind,
  url: string,
  site: string,
  options: { from?: string; method?: string; headers?: Record<string, string> } = {},
): Record<string, string> {
  const target = new URL(url);
  const page = options.from === undefined ? undefined : new URL(options.from, site);
  const initiator = page ?? new URL(site);
  const method = (options.method ?? 'GET').toUpperCase();
  const secure = target.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
  const headers: Record<string, string> = {};

  if (kind === 'document') headers['Upgrade-Insecure-Requests'] = '1';
  headers.Accept = kind === 'document' ? DOCUMENT_ACCEPT : '*/*';

  // Browsers send fetch metadata to secure origins only.
  if (secure) {
    headers['Sec-Fetch-Site'] = relation(initiator, target);
    headers['Sec-Fetch-Mode'] = kind === 'document' ? 'navigate' : 'cors';

    if (kind === 'document') headers['Sec-Fetch-User'] = '?1';
    headers['Sec-Fetch-Dest'] = kind === 'document' ? 'document' : 'empty';
  }

  const referer = page && referrer(page, target);

  if (referer) headers.Referer = referer;
  headers['Accept-Language'] = ACCEPT_LANGUAGE;

  // Browsers send Origin on methods other than GET and HEAD and on cross-origin XHRs.
  if ((method !== 'GET' && method !== 'HEAD') || (kind === 'xhr' && initiator.origin !== target.origin)) {
    headers.Origin = initiator.origin;
  }

  return { ...headers, ...options.headers };
}
