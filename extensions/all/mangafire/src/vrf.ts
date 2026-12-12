// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire/.../VrfSigner.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: pure TypeScript signer (no Android Base64 or OkHttp interceptor); the source builds each
// `/api/` URL with its sorted query and `vrf` parameter before handing it to the SDK transport.

const TABLE_1 =
  'yINlmUNho8VYJT+ibTIP+9ESiULpVEtMOoD6U6lRE0R/xwXo/Xp9NrUgC4cw/Lmo33vUyjUE40kUoEWIr/fxfNNcq2s79ShQ5NhNrFnJ4hXPwOu/SuXzIbuTQKGFvfm08E9jvCfqAtoDqvQq3dVWPQFmJjgvkISBeXY3BgANR+yVnjGbcxZ47d6kLNfZPIayTq3/YGySb1KuVZodWp/WGNAO5pfMcpaK53Hhs0allBszaMaxuouOwdxbwgxIw6YunSsXjI05Yi0j9j4eHKfSXR8Ifo/Od+8iamRfCXTyvm7NGRGYdcQ0ywcK/u6RXhrbcCm4t2eCtrDgQVecJGkQ+A==';
const KEY_1 = '0Ec58JOY3uBzJK9m3zqIOpdlF7UFiax9DmA=';
const TABLE_2 =
  'IUFltCxD3Oc2cwCgkJffthaOg9cgPUb0LgW6H/VtfcF0kc5F25t+aWj6JH9VOhOaY0rAFdUxlDnl5BLNvwEJvQtP5qcw7vdb/K+chnbwnspSHT8mz5lqwz41TezG0hkO06FTjJZhsyNuFLDpD2ZZxQj/QIRcF90zpmQ7Byu483WsQqUE0C342HL+JXngRB6fRzxRyVTaKu83h7UYTJ0QMt6ixFh6S3F8gqkKwrGTL3jHNBsD45UnifK8+RGtishQV2K3rujLKEkiZxpr2dYcudFW4oFsDKhad3CLBvuyTqsCo4B7mL5IKQ1vXo/MOOvq1I1d8ar9X6Ttu5KF4fZgiA==';
const KEY_2 = 'AAdjb1iPY8CiDmq9H34tKTBF8a3oDQ==';
const TABLE_3 =
  'NQHlu1/wVO5EmkwQymF810qqY2xG1k2obcas4Z9mCsPEIFl9pRIjFxbJ7ybMHbBckT5Ton85E0FOeHezbh/mjlEYpmpnlXOS8dgrqeq2KfxImTh1YK9y0PeMNhzA1OQzSY9brYOJq/l2QnE/hwOeZIhPixVSKIUlDb5vLcH6RWKxkIEMuP0bDwIqQ71AJJaEaMJL7A6YtyIwoRT+L5v4aZzodN/0+3nOGsfblFjgxSfPzVDjNFeNl5P26+kEC/8AHgdrpAbt3hHz3HrRN1Y6e+JHgF7ncFWnoF0y3THL1S71WgWGCa6KtSzTCCG58n68nTyj2T3Sshk7utqCtMi/ZQ==';
const KEY_3 = 'DELOJgPsVaCcblDtTGMdHzM=';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function decodeBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, '');
  const output = new Uint8Array(Math.floor((clean.length * 6) / 8));
  let buffer = 0;
  let bits = 0;
  let at = 0;

  for (const character of clean) {
    const value = ALPHABET.indexOf(character);

    if (value < 0) throw new RangeError('Invalid base64 constant');
    buffer = (buffer << 6) | value;
    bits += 6;

    if (bits >= 8) {
      bits -= 8;
      output[at++] = (buffer >> bits) & 0xff;
    }
  }

  return output;
}

/** Base64 with the URL-safe alphabet, no padding and no line wrapping (Android `URL_SAFE | NO_PADDING | NO_WRAP`). */
function encodeBase64Url(data: Uint8Array): string {
  let output = '';
  let index = 0;

  for (; index + 2 < data.length; index += 3) {
    const value = (data[index]! << 16) | (data[index + 1]! << 8) | data[index + 2]!;

    output +=
      URL_ALPHABET[(value >> 18) & 63]! + URL_ALPHABET[(value >> 12) & 63]! + URL_ALPHABET[(value >> 6) & 63]! + URL_ALPHABET[value & 63]!;
  }

  if (data.length - index === 1) {
    const value = data[index]! << 16;

    output += URL_ALPHABET[(value >> 18) & 63]! + URL_ALPHABET[(value >> 12) & 63]!;
  } else if (data.length - index === 2) {
    const value = (data[index]! << 16) | (data[index + 1]! << 8);

    output += URL_ALPHABET[(value >> 18) & 63]! + URL_ALPHABET[(value >> 12) & 63]! + URL_ALPHABET[(value >> 6) & 63]!;
  }

  return output;
}

interface Stage {
  table: Uint8Array;
  key: Uint8Array;
  iv: number;
}

const STAGES: readonly Stage[] = [
  { table: decodeBase64(TABLE_1), key: decodeBase64(KEY_1), iv: 0x5a },
  { table: decodeBase64(TABLE_2), key: decodeBase64(KEY_2), iv: 0x35 },
  { table: decodeBase64(TABLE_3), key: decodeBase64(KEY_3), iv: 0xba },
];

function encryptStage(data: Uint8Array, { table, key, iv }: Stage): Uint8Array {
  const output = new Uint8Array(data.length);
  let previous = iv;

  for (let index = 0; index < data.length; index++) {
    previous = table[(data[index]! ^ key[index % key.length]! ^ previous) & 0xff]!;
    output[index] = previous;
  }

  return output;
}

/** `VrfSigner.sign`: three chained substitution stages over the UTF-8 bytes, then unpadded URL-safe base64. */
export function signVrf(path: string): string {
  let data: Uint8Array = new TextEncoder().encode(path);

  for (const stage of STAGES) data = encryptStage(data, stage);

  return encodeBase64Url(data);
}

/** The text `VrfSigner` signs: the path without `/api` and the decoded query sorted by key, `[]` keys indexed. */
export function vrfInput(apiPath: string, params: ReadonlyArray<readonly [string, string]>): string {
  const sorted = [...params].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  let lastKey = '';
  let index = 0;
  const query = sorted.map(([key, value]) => {
    let name = key;

    if (key.endsWith('[]')) {
      if (lastKey !== key) index = 0;
      lastKey = key;
      name = key.replaceAll('[]', `[${index++}]`);
    }

    return `${name}=${value}`;
  });
  const path = apiPath.startsWith('/api') ? apiPath.slice('/api'.length) : apiPath;

  return query.length ? `${path}?${query.join('&')}` : path;
}

/** OkHttp `addQueryParameter` encoding: like `encodeURIComponent`, plus `!'()~`. */
function encodeQueryComponent(value: string): string {
  return encodeURIComponent(value).replace(/[!'()~]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** The signed API URL: the query rebuilt in sorted order, then `vrf`, as the upstream interceptor sends it. */
export function signedApiUrl(origin: string, apiPath: string, params: ReadonlyArray<readonly [string, string]> = []): string {
  if (!apiPath.startsWith('/api/')) throw new RangeError('Only /api/ paths are signed');
  const sorted = [...params].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  const query = [...sorted, ['vrf', signVrf(vrfInput(apiPath, params))] as const]
    .map(([key, value]) => `${encodeQueryComponent(key)}=${encodeQueryComponent(value)}`)
    .join('&');

  return `${origin}${apiPath}?${query}`;
}
