// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/imperiodabritannia and lib-multisrc/mangotheme, ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port on the public SDK over the MangoTheme port: the subclass URLs, encryption key, web path,
// filter options and headers, with the public API token read once per source instance from the site's env script
// through the SDK transport (typed failures, cancellation, not cached after a failure).
import { createDefaultContext, htmlAttribute, parseHtml, selectFirst, SourceError } from '@manga-happiness/extractor-sdk';
import type { OperationOptions, SourceContext, SourceFactory, SourceManifest } from '@manga-happiness/extractor-sdk';
import { createMangoThemeSource } from '@manga-happiness-sources/platform-standalone-mangotheme-v1';
import { formatOptions, statusOptions, tagOptions } from './filters.js';

export const BASE_URL = 'https://imperiodabritannia.net';
export const API_URL = `https://api.${BASE_URL.split('/').at(-1)}/api`;
export const CDN_URL = 'https://cdn.imperiodabritannia.net';
const ENCRYPTION_KEY = 'mangotoons_encryption_key_2025';
const API_TOKEN = /apiToken:.([^`]+)/;

async function fetchText(context: SourceContext, url: string, accept: string, options: OperationOptions): Promise<string> {
  const response = await context.http.request({
    url,
    headers: { Accept: accept, Referer: `${BASE_URL}/` },
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (!response.ok) {
    await response.body?.cancel();

    throw new SourceError('HTTP_ERROR', 'Império da Britannia API token request failed', { url, status: response.status });
  }

  return response.text();
}

/** Upstream `apiToken`: the `apiToken` of the env script the home page links; empty when the page has none. */
export async function readApiToken(context: SourceContext, options: OperationOptions): Promise<string> {
  const home = parseHtml(await fetchText(context, `${BASE_URL}/`, 'text/html,application/xhtml+xml,*/*;q=0.8', options));
  const href = htmlAttribute(selectFirst(home, 'link[href*=env]'), 'href');

  if (!href) return '';
  let script: URL;

  try {
    script = new URL(href, `${BASE_URL}/`);
  } catch {
    return '';
  }

  if (script.protocol !== 'https:' && script.protocol !== 'http:') return '';
  const match = API_TOKEN.exec(await fetchText(context, script.href, '*/*', options));

  return match?.[1] ?? '';
}

/** Upstream `configureHeaders`: the API token (read lazily, once) and the cache/no-encryption switches. */
const imperioHeaders = (context: SourceContext) => {
  let token: Promise<string> | undefined;

  return async (options: OperationOptions): Promise<Record<string, string>> => {
    token ??= readApiToken(context, options).catch((error: unknown) => {
      token = undefined;

      throw error;
    });

    return { 'X-API-Token': await token, 'X-Brit-Cache': 'true', 'X-Noencryptionbritta': '1' };
  };
};

export const createImperioDaBritanniaSource =
  (manifest: SourceManifest): SourceFactory =>
  (provided = createDefaultContext()) =>
    createMangoThemeSource({
      manifest,
      baseUrl: BASE_URL,
      apiUrl: API_URL,
      cdnUrl: CDN_URL,
      encryptionKey: ENCRYPTION_KEY,
      webMangaPathSegment: 'manga',
      statusOptions,
      formatOptions,
      tagOptions,
      headers: imperioHeaders,
    })(provided);
