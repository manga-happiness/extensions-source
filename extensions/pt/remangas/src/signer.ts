// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/remangas/.../SignatureInterceptor.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript signer parsing and asynchronous Web Crypto SHA-256 instead of keiyoushi `sha256`
// and android.util.Base64; typed errors.
import { SourceError } from '@manga-happiness/extractor-sdk';

export const SITE_ID = '00000000-0000-0000-0000-000000000003';
export const SIGNER_PATH = '/_nix/signer.js';

const ARRAY = /z\s*=\s*\[(.*?)]/;
const STRING = /"([^"]*)"/g;
const SLOT = /=\s*r\(z\[(\d+)]\)/;
const KEY = /k\s*=\s*j\(z\.slice\((\d+)\s*,\s*(\d+)\)\)/;
const TOKEN = /t\s*=\s*j\(z\.slice\((\d+)\)\)/;

export interface Signer {
  slot: string;
  key: string;
  token: string;
}

/** Slot, key and token of the site's `signer.js`: reversed strings of its `z` array, picked by index. */
export function parseSigner(script: string): Signer {
  const array = ARRAY.exec(script)?.[1];
  const parts = array === undefined ? undefined : [...array.matchAll(STRING)].map((match) => Array.from(match[1]!).reverse().join(''));
  const slot = SLOT.exec(script);
  const key = KEY.exec(script);
  const token = TOKEN.exec(script);
  const fail = () => new SourceError('INVALID_RESPONSE', 'NoxManga signer changed');

  if (!parts || !slot || !key || !token) throw fail();
  const [slotIndex, keyStart, keyEnd, tokenStart] = [Number(slot[1]), Number(key[1]), Number(key[2]), Number(token[1])];

  if (slotIndex >= parts.length || keyStart > keyEnd || keyEnd > parts.length || tokenStart > parts.length) throw fail();

  return {
    slot: parts[slotIndex]!,
    key: parts.slice(keyStart, keyEnd).join(''),
    token: parts.slice(tokenStart).join(''),
  };
}

const base64Url = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** Headers signing `method` and the encoded `path`: SHA-256 of `METHOD|path|site|slot|token|key`, base64url. */
export async function signatureHeaders(signer: Signer, method: string, path: string): Promise<Record<string, string>> {
  const subtle = globalThis.crypto?.subtle;

  if (!subtle) throw new SourceError('UNSUPPORTED_CAPABILITY', 'NoxManga needs Web Crypto SHA-256 to sign requests');
  const payload = [method.toUpperCase(), path, SITE_ID, signer.slot, signer.token, signer.key].join('|');
  const digest = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(payload)));

  return {
    'X-Site-ID': SITE_ID,
    'X-Web-Slot': signer.slot,
    'X-Web-Token': signer.token,
    'X-Web-Signature': base64Url(digest),
  };
}
