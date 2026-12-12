import { describe, expect, it } from 'vitest';
import key from '../fixtures/key.json' with { type: 'json' };
import urls from '../fixtures/urls.json' with { type: 'json' };
import chapter from '../fixtures/chapter.rsc?raw';
import { decrypt, payloadParams } from './decrypt.js';
import { hmacSha256, sha256 } from './hmac-sha256.js';

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const utf8 = (value: string) => new TextEncoder().encode(value);

describe('Aurora page decryption', () => {
  it('computes SHA-256 and HMAC-SHA256 test vectors', () => {
    expect(hex(sha256(utf8('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hex(sha256(utf8('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')))).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
    // RFC 4231 test cases 2 and 6 (key longer than the block).
    expect(hex(hmacSha256(utf8('Jefe'), utf8('what do ya want for nothing?')))).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
    expect(hex(hmacSha256(new Uint8Array(131).fill(0xaa), utf8('Test Using Larger Than Block-Size Key - Hash Key First')))).toBe(
      '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54',
    );
  });

  it('reads the key parameters and decrypts multi-block page URLs', () => {
    const payloads = [...chapter.matchAll(/"url":"([^"]+)"/g)].map((match) => match[1]!);

    expect(payloads.map(payloadParams)).toEqual([
      { v: 1, e: 20260101 },
      { v: 1, e: 20260101 },
    ]);
    expect(payloads.map((payload) => decrypt(payload, key.k))).toEqual(urls);
  });

  it('rejects malformed payloads with typed errors', () => {
    expect(() => payloadParams('AQE')).toThrow(expect.objectContaining({ code: 'INVALID_RESPONSE' }));
    expect(() => decrypt('***', key.k)).toThrow(expect.objectContaining({ code: 'INVALID_RESPONSE' }));
  });
});
