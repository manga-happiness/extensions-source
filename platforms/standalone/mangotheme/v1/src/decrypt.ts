// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/mangotheme (MangoThemeDecrypt.kt), ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: asynchronous Web Crypto (SHA-256 key, AES-CBC with PKCS#7 padding) instead of javax.crypto,
// with typed SourceError failures.
import { SourceError } from '@manga-happiness/extractor-sdk';

const SALT = 'salt';

function hexBytes(value: string): Uint8Array<ArrayBuffer> {
  if (value.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(value)) {
    throw new SourceError('INVALID_RESPONSE', 'MangoTheme encrypted payload is not hexadecimal');
  }

  const bytes = new Uint8Array(value.length / 2);

  for (let index = 0; index < bytes.length; index++) bytes[index] = parseInt(value.slice(index * 2, index * 2 + 2), 16);

  return bytes;
}

/**
 * Decrypts a `x-encrypted` response body (`<iv hex>:<ciphertext hex>`); JSON bodies pass unchanged, as upstream.
 */
export async function decryptMangoPayload(payload: string, key: string): Promise<string> {
  const trimmed = payload.trim();

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return trimmed;
  const separator = trimmed.indexOf(':');

  if (separator < 0) throw new SourceError('INVALID_RESPONSE', 'Invalid MangoTheme encrypted payload');
  const iv = hexBytes(trimmed.slice(0, separator));
  const data = hexBytes(trimmed.slice(separator + 1));
  const subtle = globalThis.crypto?.subtle;

  if (!subtle) throw new SourceError('UNSUPPORTED_CAPABILITY', 'Web Crypto is not available to decrypt the MangoTheme payload');

  try {
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(key + SALT));
    const cryptoKey = await subtle.importKey('raw', digest, { name: 'AES-CBC' }, false, ['decrypt']);
    const plain = await subtle.decrypt({ name: 'AES-CBC', iv }, cryptoKey, data);

    return new TextDecoder().decode(plain);
  } catch (error) {
    throw new SourceError('INVALID_RESPONSE', 'MangoTheme payload could not be decrypted', {}, { cause: error });
  }
}
