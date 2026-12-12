// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/madara (MadaraBase.parsePages/decryptChapterData),
// 755aba3059995425eeab7353ea83990c944e5032; Keiyoushi/Tachiyomi contributors.
// Changes: WP Manga chapter protector in TypeScript: a pure MD5 for the OpenSSL key derivation and Web Crypto AES-CBC.
import { SourceError } from '@manga-happiness/extractor-sdk';

const SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11,
  16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const CONSTANTS = Array.from({ length: 64 }, (_, index) => Math.floor(Math.abs(Math.sin(index + 1)) * 2 ** 32) >>> 0);

/** MD5 digest (RFC 1321); the source sandbox offers no MD5 in Web Crypto. */
export function md5(input: Uint8Array): Uint8Array {
  const length = input.length;
  const padded = new Uint8Array((((length + 8) >>> 6) + 1) * 64);

  padded.set(input);
  padded[length] = 0x80;
  const view = new DataView(padded.buffer);

  view.setUint32(padded.length - 8, (length * 8) >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(length / 0x20000000), true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < padded.length; offset += 64) {
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;

    for (let index = 0; index < 64; index++) {
      let f: number;
      let g: number;

      if (index < 16) {
        f = (b & c) | (~b & d);
        g = index;
      } else if (index < 32) {
        f = (d & b) | (~d & c);
        g = (5 * index + 1) % 16;
      } else if (index < 48) {
        f = b ^ c ^ d;
        g = (3 * index + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * index) % 16;
      }

      const sum = (a + f + CONSTANTS[index]! + view.getUint32(offset + g * 4, true)) >>> 0;
      const shift = SHIFTS[index]!;

      a = d;
      d = c;
      c = b;
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) >>> 0;
    }

    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  const digest = new Uint8Array(16);
  const out = new DataView(digest.buffer);

  [a0, b0, c0, d0].forEach((word, index) => out.setUint32(index * 4, word, true));

  return digest;
}

const concat = (...parts: Uint8Array[]) => {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;

  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }

  return result;
};

const hexBytes = (hex: string) => {
  if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) throw new SourceError('INVALID_RESPONSE', 'Madara chapter protector salt is not hexadecimal');

  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
};

function base64Bytes(value: string): Uint8Array {
  try {
    return Uint8Array.from(atob(value.replace(/\s+/g, '')), (character) => character.charCodeAt(0));
  } catch {
    throw new SourceError('INVALID_RESPONSE', 'Madara chapter protector data is not Base64');
  }
}

const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);

  if (from < 0) return undefined;
  const rest = text.slice(from + start.length);
  const to = rest.indexOf(end);

  return to < 0 ? rest : rest.slice(0, to);
};

/** Script of `#chapter-protector-data`: a Base64 `data:` URL in `src` or the inline script text. */
export function protectorScript(src: string | undefined, inline: string): string {
  const prefix = 'data:text/javascript;base64,';

  return src?.startsWith(prefix) ? new TextDecoder().decode(base64Bytes(src.slice(prefix.length))) : inline;
}

/** Decrypts the image list of a protected chapter (OpenSSL `EVP_BytesToKey` with MD5, AES-256-CBC, PKCS#7). */
export async function decryptProtectedImages(script: string): Promise<string[]> {
  const password = between(script, "wpmangaprotectornonce='", "';");
  const encrypted = between(script, "chapter_data='", "';")?.replaceAll('\\/', '/');

  if (password === undefined || encrypted === undefined) {
    throw new SourceError('INVALID_RESPONSE', 'Madara chapter protector layout changed');
  }

  let data: { ct?: unknown; s?: unknown };

  try {
    data = JSON.parse(encrypted) as { ct?: unknown; s?: unknown };
  } catch {
    throw new SourceError('INVALID_RESPONSE', 'Madara chapter protector data is malformed');
  }

  if (typeof data.ct !== 'string' || typeof data.s !== 'string') {
    throw new SourceError('INVALID_RESPONSE', 'Madara chapter protector data is malformed');
  }

  const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;

  if (!subtle) throw new SourceError('UNSUPPORTED_CAPABILITY', 'Web Crypto is required to read protected Madara chapters');
  const salt = hexBytes(data.s);
  const secret = new TextEncoder().encode(password);
  let material = new Uint8Array(0);
  let previous = new Uint8Array(0);

  while (material.length < 48) {
    previous = md5(concat(previous, secret, salt)) as Uint8Array<ArrayBuffer>;
    material = concat(material, previous);
  }

  let plain: string;

  try {
    const key = await subtle.importKey('raw', material.slice(0, 32), { name: 'AES-CBC' }, false, ['decrypt']);
    const bytes = await subtle.decrypt(
      { name: 'AES-CBC', iv: material.slice(32, 48) },
      key,
      base64Bytes(data.ct) as Uint8Array<ArrayBuffer>,
    );

    plain = new TextDecoder().decode(bytes);
  } catch (error) {
    if (error instanceof SourceError) throw error;

    throw new SourceError('INVALID_RESPONSE', 'Madara chapter protector data could not be decrypted');
  }

  // The plaintext is a JSON string holding the JSON array of image URLs.
  try {
    const inner: unknown = JSON.parse(JSON.parse(plain) as string);

    if (Array.isArray(inner) && inner.every((value): value is string => typeof value === 'string')) return inner;
  } catch {
    // Reported below.
  }

  throw new SourceError('INVALID_RESPONSE', 'Madara chapter protector images are malformed');
}
