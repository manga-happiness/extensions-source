import { describe, expect, it } from 'vitest';
import { signedApiUrl, signVrf, vrfInput } from './vrf.js';

/**
 * Independent reference of `VrfSigner.sign` at ef952a64df831c33c29c276d9c283b4cd7633ce1, transcribed from the
 * Kotlin: three stages `prev = table[(data[i] xor key[i % keySize] xor prev) and 0xFF]`, each starting at its
 * IV, then `Base64.URL_SAFE or NO_PADDING or NO_WRAP`. It uses Node's Buffer, which the source cannot.
 */
const STAGES: Array<[string, string, number]> = [
  [
    'yINlmUNho8VYJT+ibTIP+9ESiULpVEtMOoD6U6lRE0R/xwXo/Xp9NrUgC4cw/Lmo33vUyjUE40kUoEWIr/fxfNNcq2s79ShQ5NhNrFnJ4hXPwOu/SuXzIbuTQKGFvfm08E9jvCfqAtoDqvQq3dVWPQFmJjgvkISBeXY3BgANR+yVnjGbcxZ47d6kLNfZPIayTq3/YGySb1KuVZodWp/WGNAO5pfMcpaK53Hhs0allBszaMaxuouOwdxbwgxIw6YunSsXjI05Yi0j9j4eHKfSXR8Ifo/Od+8iamRfCXTyvm7NGRGYdcQ0ywcK/u6RXhrbcCm4t2eCtrDgQVecJGkQ+A==',
    '0Ec58JOY3uBzJK9m3zqIOpdlF7UFiax9DmA=',
    0x5a,
  ],
  [
    'IUFltCxD3Oc2cwCgkJffthaOg9cgPUb0LgW6H/VtfcF0kc5F25t+aWj6JH9VOhOaY0rAFdUxlDnl5BLNvwEJvQtP5qcw7vdb/K+chnbwnspSHT8mz5lqwz41TezG0hkO06FTjJZhsyNuFLDpD2ZZxQj/QIRcF90zpmQ7Byu483WsQqUE0C342HL+JXngRB6fRzxRyVTaKu83h7UYTJ0QMt6ixFh6S3F8gqkKwrGTL3jHNBsD45UnifK8+RGtishQV2K3rujLKEkiZxpr2dYcudFW4oFsDKhad3CLBvuyTqsCo4B7mL5IKQ1vXo/MOOvq1I1d8ar9X6Ttu5KF4fZgiA==',
    'AAdjb1iPY8CiDmq9H34tKTBF8a3oDQ==',
    0x35,
  ],
  [
    'NQHlu1/wVO5EmkwQymF810qqY2xG1k2obcas4Z9mCsPEIFl9pRIjFxbJ7ybMHbBckT5Ton85E0FOeHezbh/mjlEYpmpnlXOS8dgrqeq2KfxImTh1YK9y0PeMNhzA1OQzSY9brYOJq/l2QnE/hwOeZIhPixVSKIUlDb5vLcH6RWKxkIEMuP0bDwIqQ71AJJaEaMJL7A6YtyIwoRT+L5v4aZzodN/0+3nOGsfblFjgxSfPzVDjNFeNl5P26+kEC/8AHgdrpAbt3hHz3HrRN1Y6e+JHgF7ncFWnoF0y3THL1S71WgWGCa6KtSzTCCG58n68nTyj2T3Sshk7utqCtMi/ZQ==',
    'DELOJgPsVaCcblDtTGMdHzM=',
    0xba,
  ],
];

function referenceSign(path: string): string {
  let data = Buffer.from(path, 'utf8');

  for (const [tableText, keyText, iv] of STAGES) {
    const table = Buffer.from(tableText, 'base64');
    const key = Buffer.from(keyText, 'base64');
    const out = Buffer.alloc(data.length);
    let prev = iv;

    for (let i = 0; i < data.length; i++) {
      // Kotlin bytes are signed; `and 0xFF` makes the XOR identical to the unsigned one.
      prev = table[((data.readInt8(i) ^ key.readInt8(i % key.length) ^ prev) & 0xff) >>> 0]! & 0xff;
      out[i] = prev;
    }

    data = out;
  }

  return data.toString('base64url');
}

const PATHS = [
  '/titles/1n2xq',
  '/titles?languages[0]=en&limit=50&order[views_30d]=desc&page=1',
  '/chapters/7433683',
  "/titles?keyword=ação ~!*'()&languages[0]=pt-br&limit=50&page=2",
  '/titles/1n2xq/chapters?language=pt-br&limit=200&order=desc&page=1&sort=number',
  '/titles/1n2xq/volumes',
  '',
];

describe('MangaFire VRF signer', () => {
  it('matches the reference computation of the upstream algorithm', () => {
    for (const path of PATHS) expect(signVrf(path)).toBe(referenceSign(path));

    for (let length = 0; length < 64; length++) {
      const path = '/titles?keyword=' + 'ç0/'.repeat(length).slice(0, length);

      expect(signVrf(path)).toBe(referenceSign(path));
    }
  });

  it('keeps the vectors computed from the Kotlin transcription', () => {
    // Computed offline by a third transcription of VrfSigner.kt (Python), not from the network.
    expect(signVrf('/titles/1n2xq')).toBe('8sK3xtqdFdtXcqUTmw');
    expect(signVrf('/chapters/7433683')).toBe('8vPRXa1JjvVTxul7Gr6QoNU');
    expect(signVrf('/titles/1n2xq/volumes')).toBe('8sK3xtqdFdtXcqUTm6zZfZaUjcYS');
    expect(signVrf('/titles?languages[0]=en&limit=50&order[views_30d]=desc&page=1')).toBe(
      '8sK3xtqdFZdDWTKuDVd13pWwhD44iM3livd8XbC0A2LleSdV44JJHt-XhAc2dQlCxBg_vIDx03846DWcLw',
    );
    expect(signVrf("/titles?keyword=ação ~!*'()&languages[0]=pt-br&limit=50&page=2")).toBe(
      '8sK3xtqdFZfetBhus6bRAhA20tBy6dh0DuM2gXuJIwWbrGpUsTVEs6KN1YuNKATWQufimIdbG35sXVHB_jYC_g',
    );
    expect(signVrf('')).toBe('');
  });

  it('signs the path without /api and the decoded query sorted by key with indexed [] keys', () => {
    expect(vrfInput('/api/titles/1n2xq', [])).toBe('/titles/1n2xq');
    expect(
      vrfInput('/api/titles', [
        ['page', '1'],
        ['languages[]', 'en'],
        ['genres_in[]', '1'],
        ['keyword', 'a b&c'],
        ['genres_ex[]', '7'],
        ['genres_in[]', '78'],
        ['order[views_30d]', 'desc'],
        ['languages[]', 'pt-br'],
      ]),
    ).toBe(
      '/titles?genres_ex[0]=7&genres_in[0]=1&genres_in[1]=78&keyword=a b&c&languages[0]=en&languages[1]=pt-br&order[views_30d]=desc&page=1',
    );
  });

  it('rebuilds the query in sorted order and appends the vrf parameter', () => {
    const url = new URL(
      signedApiUrl('https://mangafire.to', '/api/titles', [
        ['keyword', "ação ~!*'()"],
        ['languages[]', 'pt-br'],
        ['page', '2'],
        ['limit', '50'],
      ]),
    );

    expect(url.search).toBe(
      '?keyword=a%C3%A7%C3%A3o%20%7E%21*%27%28%29&languages%5B%5D=pt-br&limit=50&page=2&vrf=8sK3xtqdFZfetBhus6bRAhA20tBy6dh0DuM2gXuJIwWbrGpUsTVEs6KN1YuNKATWQufimIdbG35sXVHB_jYC_g',
    );
    expect([...url.searchParams.keys()]).toEqual(['keyword', 'languages[]', 'limit', 'page', 'vrf']);
    expect(() => signedApiUrl('https://mangafire.to', '/title/abc12')).toThrow(RangeError);
  });
});
