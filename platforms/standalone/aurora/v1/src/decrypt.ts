// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/aurora/Decrypt.kt, ef952a64df831c33c29c276d9c283b4cd7633ce1;
// Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port with forgiving Base64 (standard or URL-safe) and typed errors for malformed payloads.
import { SourceError } from '@manga-happiness/extractor-sdk';
import { hmacSha256 } from './hmac-sha256.js';

/** Decodes standard or URL-safe Base64, with or without padding. */
export function decodeBase64(value: string): Uint8Array {
  let binary: string;

  try {
    binary = atob(value.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/'));
  } catch (error) {
    throw new SourceError('INVALID_RESPONSE', 'Aurora returned malformed Base64', {}, { cause: error });
  }

  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

/** Key version `v` (first byte) and epoch `e` (big-endian int32 at byte 1) of an encrypted page URL. */
export function payloadParams(payload: string): { v: number; e: number } {
  const bytes = decodeBase64(payload);

  if (bytes.byteLength < 13) throw new SourceError('INVALID_RESPONSE', 'Aurora page payload is too short');

  return { v: new Int8Array(bytes.buffer, 0, 1)[0]!, e: new DataView(bytes.buffer).getInt32(1) };
}

/**
 * Decrypts a page URL: bytes 5..13 are the nonce, the rest is XORed with the keystream
 * `HMAC-SHA256(key, nonce || block)` for each 32-byte block.
 */
export function decrypt(payload: string, key: string): string {
  const bytes = decodeBase64(payload);

  if (bytes.byteLength < 13) throw new SourceError('INVALID_RESPONSE', 'Aurora page payload is too short');
  const nonce = bytes.slice(5, 13);
  const cipher = bytes.slice(13);
  const chapterKey = decodeBase64(key);
  const input = new Uint8Array(nonce.byteLength + 1);

  input.set(nonce);

  for (let block = 0; block * 32 < cipher.byteLength; block++) {
    input[nonce.byteLength] = block & 0xff;
    const stream = hmacSha256(chapterKey, input);

    for (let index = 0, position = block * 32; index < 32 && position < cipher.byteLength; index++, position++) {
      cipher[position] = cipher[position]! ^ stream[index]!;
    }
  }

  return new TextDecoder().decode(cipher);
}
