// SPDX-License-Identifier: MIT
// Original manga-happiness code, as in platforms/wordpress/madara/v1: the site's image CDN answers many images with a
// generic content type that upstream (which decodes whatever bytes it gets) ignores, while the SDK requires `image/*`.

/** Content types that say nothing about the bytes: their image type is read from the file signature. */
const GENERIC = new Set(['', 'application/octet-stream', 'binary/octet-stream', 'application/binary']);
const PREFIX = 12;

const ascii = (bytes: Uint8Array, start: number, text: string) =>
  bytes.length >= start + text.length && Array.from(text).every((char, index) => bytes[start + index] === char.charCodeAt(0));

/** Image type of a file signature, or undefined for anything else (markup included). */
export function imageSignatureType(bytes: Uint8Array): string | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && ascii(bytes, 1, 'PNG\r\n\x1a\n')) return 'image/png';
  if (ascii(bytes, 0, 'GIF87a') || ascii(bytes, 0, 'GIF89a')) return 'image/gif';
  if (ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) return 'image/webp';
  if (ascii(bytes, 4, 'ftypavif') || ascii(bytes, 4, 'ftypavis')) return 'image/avif';

  return undefined;
}

/**
 * The response with the image type of its signature when its content type is generic; any other response, and a
 * generic one whose bytes are not a known image, is returned as it came so the SDK validation still refuses it.
 */
export async function withImageSignatureType(response: Response): Promise<Response> {
  const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();

  if (!response.ok || !response.body || !GENERIC.has(type)) return response;
  const reader = response.body.getReader();
  const pending: Uint8Array[] = [];
  let size = 0;
  let ended = false;

  try {
    while (size < PREFIX) {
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

  const prefix = new Uint8Array(Math.min(size, PREFIX));
  let offset = 0;

  for (const chunk of pending) {
    if (offset === prefix.byteLength) break;
    const part = chunk.subarray(0, prefix.byteLength - offset);

    prefix.set(part, offset);
    offset += part.byteLength;
  }

  const headers = new Headers(response.headers);
  const detected = imageSignatureType(prefix);

  if (detected) headers.set('content-type', detected);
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

  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}
