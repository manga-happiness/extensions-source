import { describe, expect, it } from 'vitest';
import { decryptedResponse, encodedQuery, isKeyRetired, MAX_ENCRYPTED_BYTES, signedApiUrl, signVrf, vrfPeriod } from './vrf.js';

/**
 * Vectors of `VrfSigner` at 8f3b1eaca08074f3f7d10cc036d6a4339461ee6f computed offline with Node's `crypto`
 * (`createHmac('sha256', key).update(period + '\n' + target).digest('base64url').slice(0, 16)`), which the
 * source cannot use; the same transcription signed requests the site accepted.
 */
const VECTORS: Array<[number, string, string]> = [
  [1797660000000, '/api/v2/titles?keyword=one%20piece&languages%5B%5D=pt-br&page=1&limit=50', 'utl.1s7t0.q-oTQNP2bEQIYz5d'],
  [1797660000000, '/api/v2/filter-options', 'utl.1s7t0.mF-ibyHEPnji62rC'],
  [0, '/api/v2/chapters/c9003', 'utl.0.mU3OlRlrIdTJ1zxb'],
  [1797660599999, '/api/v2/titles/abc12', 'utl.1s7t0.v1tJfHdQFNxDbvdf'],
];

/** `{"data":[],"meta":{"has_more":false}}` as the site sends it, built offline with Node `crypto` and `zlib`. */
const ENCRYPTED = 'AAECAwQFBgcICQoLNx5zOISfi89jkw0V6q1nipsWZRUJrklQcYufvsTSkXPy2UvNMfAw5WVuT6KJLlwX4t4QEQ==';
const DATA_KEY = 'b60ceae8b003f9d2e44e28cd96bc90b041c675b05a2062bbad46032ee2783ec7';

const base64Bytes = (text: string) => Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

/** The site's `x-enc: 1` body of `json`: a 12-byte IV, then AES-GCM over raw deflate, built with Web APIs. */
async function encryptedBody(json: string): Promise<Uint8Array<ArrayBuffer>> {
  const compressed = new Uint8Array(
    await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer(),
  );
  const keyBytes = Uint8Array.from(DATA_KEY.match(/../g)!, (pair) => parseInt(pair, 16));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, compressed));
  const body = new Uint8Array(iv.length + sealed.length);

  body.set(iv);
  body.set(sealed, iv.length);

  return body;
}

describe('MangaFire VRF', () => {
  it('matches the offline HMAC vectors and names the 10-minute period in base 36', async () => {
    for (const [now, target, vrf] of VECTORS) expect(await signVrf(target, now)).toBe(vrf);

    expect(vrfPeriod(599999)).toBe('0');
    expect(vrfPeriod(600000)).toBe('1');
    expect(vrfPeriod(1797660000000)).toBe('1s7t0');
  });

  it('signs the encoded path and query exactly as sent, in insertion order, then appends vrf', async () => {
    const url = await signedApiUrl(
      'https://mangafire.to',
      '/api/v2/titles',
      [
        ['keyword', 'one piece'],
        ['languages[]', 'pt-br'],
        ['page', '1'],
        ['limit', '50'],
      ],
      1797660000000,
    );

    expect(url).toBe(
      'https://mangafire.to/api/v2/titles?keyword=one%20piece&languages%5B%5D=pt-br&page=1&limit=50&vrf=utl.1s7t0.q-oTQNP2bEQIYz5d',
    );
    expect(await signedApiUrl('https://mangafire.to', '/api/v2/filter-options', [], 1797660000000)).toBe(
      'https://mangafire.to/api/v2/filter-options?vrf=utl.1s7t0.mF-ibyHEPnji62rC',
    );
    await expect(signedApiUrl('https://mangafire.to', '/title/abc12', [], 0)).rejects.toThrow(RangeError);
  });

  it('recognises only the 403 of retired keys', () => {
    expect(isKeyRetired(403, '{"message":"This page is out of date. Reload it.","code":"key_retired"}')).toBe(true);
    expect(isKeyRetired(404, '{"code":"key_retired"}')).toBe(false);
    expect(isKeyRetired(403, '{"code":"invalid_token"}')).toBe(false);
    expect(isKeyRetired(403, '{"error":"captcha_required"}')).toBe(false);
    expect(isKeyRetired(403, '<html>key_retired</html>')).toBe(false);
  });

  it('encodes query components like OkHttp addQueryParameter', () => {
    expect(encodedQuery([['keyword', "a+b & c!'()~ é/?"]])).toBe('keyword=a%2Bb%20%26%20c%21%27%28%29%7E%20%C3%A9%2F%3F');
  });
});

describe('MangaFire encrypted responses', () => {
  it('decrypts the offline vector and bodies sealed like the site', async () => {
    const offline = await decryptedResponse(new Response(base64Bytes(ENCRYPTED), { headers: { 'x-enc': '1' } }));

    expect(offline.headers.get('content-type')).toBe('application/json');
    expect(await offline.json()).toEqual({ data: [], meta: { has_more: false } });

    const sealed = await decryptedResponse(
      new Response(await encryptedBody('{"data":[{"id":"x"}]}'), { status: 200, headers: { 'x-enc': '1' } }),
    );

    expect(await sealed.json()).toEqual({ data: [{ id: 'x' }] });
  });

  it('passes responses without x-enc unchanged and refuses corrupt or oversized bodies', async () => {
    const plain = new Response('{"data":[]}', { headers: { 'content-type': 'application/json' } });

    expect(await decryptedResponse(plain)).toBe(plain);

    const tampered = base64Bytes(ENCRYPTED);

    tampered[20]! ^= 1;
    await expect(decryptedResponse(new Response(tampered, { headers: { 'x-enc': '1' } }))).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    await expect(decryptedResponse(new Response(new Uint8Array(10), { headers: { 'x-enc': '1' } }))).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    await expect(
      decryptedResponse(new Response(new Uint8Array(MAX_ENCRYPTED_BYTES + 1), { headers: { 'x-enc': '1' } })),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
