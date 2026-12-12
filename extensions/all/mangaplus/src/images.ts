// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source core/src/main/kotlin/keiyoushi/network/XorInterceptor.kt
// at ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: streaming Web Streams XOR with backpressure and cancellation, hex key validation and
// decrypted-signature content type instead of buffering the whole body.
import { readImageResponse, SourceError } from '@manga-happiness/extractor-sdk';
import type { ImageResponse } from '@manga-happiness/extractor-sdk';

export function decodeHexKey(value: string): Uint8Array {
  if (!value || value.length % 2 !== 0 || value.length > 1024 || !/^[0-9a-f]+$/i.test(value)) {
    throw new SourceError('INVALID_RESPONSE', 'MANGA Plus returned an invalid image key');
  }

  return Uint8Array.from({ length: value.length / 2 }, (_, index) => Number.parseInt(value.slice(index * 2, index * 2 + 2), 16));
}

export function xorStream(key: Uint8Array): TransformStream<Uint8Array, Uint8Array> {
  let position = 0;

  // Default strategies: one pending input chunk and no readable buffering keep backpressure bounded.
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      const output = new Uint8Array(chunk.byteLength);

      for (let index = 0; index < chunk.byteLength; index++) {
        output[index] = chunk[index]! ^ key[(position + index) % key.length]!;
      }

      position = (position + chunk.byteLength) % key.length;
      controller.enqueue(output);
    },
  });
}

export function imageType(prefix: Uint8Array): string | undefined {
  const at = (index: number) => prefix[index];

  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg';
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png';
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x38) return 'image/gif';
  if (new TextDecoder().decode(prefix.subarray(0, 4)) === 'RIFF' && new TextDecoder().decode(prefix.subarray(8, 12)) === 'WEBP') {
    return 'image/webp';
  }

  return undefined;
}

/**
 * Decrypts a successful MANGA Plus image response as a pull stream. The content type comes from the
 * decrypted signature because encrypted responses are not reliably labelled as images.
 */
export async function decryptedImage(response: Response, key: Uint8Array | undefined, url: string): Promise<ImageResponse> {
  if (!key || !response.ok || !response.body) return readImageResponse(response, url);
  const reader = response.body.pipeThrough(xorStream(key)).getReader();
  const pending: Uint8Array[] = [];
  let size = 0;
  let ended = false;

  try {
    while (size < 12) {
      const chunk = await reader.read();

      if (chunk.done) {
        ended = true;
        break;
      }

      pending.push(chunk.value);
      size += chunk.value.byteLength;
    }
  } catch (error) {
    await reader.cancel(error).catch(() => {});

    throw error;
  }

  const prefix = new Uint8Array(size);
  let offset = 0;

  for (const chunk of pending) {
    prefix.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const contentType = imageType(prefix);

  if (!contentType) {
    await reader.cancel().catch(() => {});

    throw new SourceError('INVALID_IMAGE', 'MANGA Plus image did not decrypt to a supported image', { url });
  }

  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const first = pending.shift();

        if (first) {
          controller.enqueue(first);

          return;
        }

        if (ended) {
          controller.close();

          return;
        }

        const next = await reader.read();

        if (next.done) controller.close();
        else controller.enqueue(next.value);
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  );
  const headers = new Headers({ 'content-type': contentType });
  const length = response.headers.get('content-length');

  if (length !== null && !response.headers.has('content-encoding')) headers.set('content-length', length);

  return readImageResponse(new Response(body, { status: response.status, headers }), url);
}
