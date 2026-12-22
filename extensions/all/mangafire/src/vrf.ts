// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire/.../VrfSigner.kt,
// 3b0a5e269ddf1284eaf99422f3100951f0aeb9fa; Keiyoushi/Tachiyomi contributors.
// Changes: Web Crypto HMAC-SHA256 and AES-GCM plus `DecompressionStream('deflate-raw')` instead of the
// Android Base64, keiyoushi.utils and an OkHttp interceptor; the source builds each `/api/` URL with its
// `vrf` from the injected clock before handing it to the SDK transport, reads encrypted bodies within a
// byte bound and fails with typed errors (`UNSUPPORTED_CAPABILITY` without Web Crypto or deflate-raw). The
// keys come from the source (read by an automatic browser task, `site-keys.ts`); the keys of revision
// 8f3b1eaca08074f3f7d10cc036d6a4339461ee6f remain for hosts without one.
import { SourceError } from '@manga-happiness/extractor-sdk';

/** The keys a request is signed and its response decrypted with: the `vrf` prefix and two hex keys. */
export interface SiteKeys {
  prefix: string;
  sign: string;
  data: string;
}

/** The keys the site used at revision 8f3b1eac, for hosts that cannot read the current ones. */
export const PINNED_KEYS: SiteKeys = {
  prefix: 'utl',
  sign: '094a0f89c9824dc1c39867de5ad376c0173f4f48554d3bed808732de70132e96',
  data: 'b60ceae8b003f9d2e44e28cd96bc90b041c675b05a2062bbad46032ee2783ec7',
};
const IV_SIZE = 12;
const TAG_SIZE = 16;
const PERIOD_MS = 10 * 60 * 1000;

/** Bounds of an encrypted body and of the JSON it inflates to; chapter lists of 200 entries are far smaller. */
export const MAX_ENCRYPTED_BYTES = 8 * 1024 * 1024;
export const MAX_JSON_BYTES = 32 * 1024 * 1024;

const URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function hexBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);

  for (let index = 0; index < bytes.length; index++) bytes[index] = parseInt(hex.slice(index * 2, index * 2 + 2), 16);

  return bytes;
}

/** Android `Base64.URL_SAFE`; padding never matters, as the signature keeps only its first 16 characters. */
function base64Url(bytes: Uint8Array): string {
  let output = '';

  for (let index = 0; index < bytes.length; index += 3) {
    const chunk = (bytes[index]! << 16) | ((bytes[index + 1] ?? 0) << 8) | (bytes[index + 2] ?? 0);
    const characters = Math.min(4, Math.ceil(((bytes.length - index) * 8) / 6));

    for (let at = 0; at < characters; at++) output += URL_ALPHABET[(chunk >> (18 - at * 6)) & 63];
  }

  return output;
}

function subtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;

  if (!subtle) throw new SourceError('UNSUPPORTED_CAPABILITY', 'Web Crypto is not available to sign MangaFire API requests');

  return subtle;
}

/**
 * The 403 the API answers once the site's daily rebuild retired the keys a request was signed with:
 * `{"code":"key_retired"}`, as upstream `isKeyRetired` reads it.
 */
export function isKeyRetired(status: number, body: string): boolean {
  if (status !== 403) return false;

  try {
    const value: unknown = JSON.parse(body);

    return typeof value === 'object' && value !== null && (value as Record<string, unknown>).code === 'key_retired';
  } catch {
    return false;
  }
}

/** OkHttp `addQueryParameter` encoding: like `encodeURIComponent`, plus `!'()~`. */
function encodeQueryComponent(value: string): string {
  return encodeURIComponent(value).replace(/[!'()~]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** The encoded query of `params` in the order given, as OkHttp builds it. */
export function encodedQuery(params: ReadonlyArray<readonly [string, string]>): string {
  return params.map(([key, value]) => `${encodeQueryComponent(key)}=${encodeQueryComponent(value)}`).join('&');
}

/** The number of 10-minute periods since the epoch, in base 36. */
export function vrfPeriod(nowMs: number): string {
  return Math.floor(nowMs / PERIOD_MS).toString(36);
}

/** `{prefix}.{period}.{first 16 URL-safe base64 characters of HMAC-SHA256("{period}\n{target}")}`. */
export async function signVrf(target: string, nowMs: number, keys: SiteKeys = PINNED_KEYS): Promise<string> {
  const subtle = subtleCrypto();
  const period = vrfPeriod(nowMs);
  const key = await subtle.importKey('raw', hexBytes(keys.sign), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await subtle.sign('HMAC', key, new TextEncoder().encode(`${period}\n${target}`)));

  return `${keys.prefix}.${period}.${base64Url(mac).slice(0, 16)}`;
}

/** The signed API URL: the encoded path and query as sent, then `vrf` over both, as the upstream interceptor. */
export async function signedApiUrl(
  origin: string,
  apiPath: string,
  params: ReadonlyArray<readonly [string, string]>,
  nowMs: number,
  keys: SiteKeys = PINNED_KEYS,
): Promise<string> {
  if (!apiPath.startsWith('/api/')) throw new RangeError('Only /api/ paths are signed');
  const query = encodedQuery(params);
  const target = query ? `${apiPath}?${query}` : apiPath;

  return `${origin}${target}${query ? '&' : '?'}vrf=${encodeQueryComponent(await signVrf(target, nowMs, keys))}`;
}

async function boundedBytes(stream: ReadableStream<Uint8Array>, limit: number, what: string): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  for (;;) {
    const item = await reader.read();

    if (item.done) break;
    size += item.value.byteLength;

    if (size > limit) {
      await reader.cancel().catch(() => {});

      throw new SourceError('INVALID_RESPONSE', `MangaFire ${what} exceeds ${limit} bytes`);
    }

    chunks.push(item.value);
  }

  const bytes = new Uint8Array(size);
  let at = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }

  return bytes;
}

/**
 * A response the API marked `x-enc: 1` as plain JSON: a 12-byte IV, then AES-GCM (tag last) over raw deflate.
 * Any other response passes unchanged, as upstream.
 */
export async function decryptedResponse(response: Response, keys: SiteKeys = PINNED_KEYS): Promise<Response> {
  if (response.headers.get('x-enc') !== '1') return response;
  if (!response.body) throw new SourceError('INVALID_RESPONSE', 'MangaFire encrypted response has no body');
  const body = await boundedBytes(response.body, MAX_ENCRYPTED_BYTES, 'encrypted response');

  if (body.byteLength < IV_SIZE + TAG_SIZE) throw new SourceError('INVALID_RESPONSE', 'MangaFire encrypted response is truncated');
  if (typeof globalThis.DecompressionStream !== 'function') {
    throw new SourceError('UNSUPPORTED_CAPABILITY', 'deflate-raw decompression is not available to read MangaFire responses');
  }

  const subtle = subtleCrypto();
  let compressed: ArrayBuffer;

  try {
    const key = await subtle.importKey('raw', hexBytes(keys.data), { name: 'AES-GCM' }, false, ['decrypt']);

    compressed = await subtle.decrypt({ name: 'AES-GCM', iv: body.slice(0, IV_SIZE) }, key, body.slice(IV_SIZE));
  } catch (error) {
    throw new SourceError('INVALID_RESPONSE', 'MangaFire response could not be decrypted', {}, { cause: error });
  }

  let json: Uint8Array;

  try {
    json = await boundedBytes(
      new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw')),
      MAX_JSON_BYTES,
      'response',
    );
  } catch (error) {
    if (error instanceof SourceError) throw error;

    throw new SourceError('INVALID_RESPONSE', 'MangaFire response could not be inflated', {}, { cause: error });
  }

  const result = new Response(json as Uint8Array<ArrayBuffer>, {
    status: response.status,
    statusText: response.statusText,
    headers: { 'content-type': 'application/json' },
  });

  Object.defineProperty(result, 'url', { value: response.url });

  return result;
}
