// SPDX-License-Identifier: MIT
// Synthetic MANGA Plus protobuf fixtures built from the field numbers of the pinned Keiyoushi Dto.kt.
// Uses only erasable TypeScript so Node can import it directly from packaging checks.

export type ProtoValue = number | string | ProtoFields;
export type ProtoFields = Array<[number, ProtoValue]>;

function varint(value: bigint, output: number[]) {
  let rest = BigInt.asUintN(64, value);

  while (rest >= 0x80n) {
    output.push(Number(rest & 0x7fn) | 0x80);
    rest >>= 7n;
  }

  output.push(Number(rest));
}

export function encode(fields: ProtoFields): Uint8Array {
  const output: number[] = [];

  for (const [number, value] of fields) {
    if (typeof value === 'number') {
      varint(BigInt(number << 3), output);
      varint(BigInt(value), output);
      continue;
    }

    const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : encode(value);

    varint(BigInt((number << 3) | 2), output);
    varint(BigInt(bytes.length), output);
    output.push(...bytes);
  }

  return Uint8Array.from(output);
}

export const ENGLISH = 0;
export const PORTUGUESE = 4;

export function title(id: number, name: string, author: string, language = ENGLISH): ProtoFields {
  return [
    [1, id],
    [2, name],
    [3, author],
    [4, `https://jumpg-assets.tokyo-cdn.com/secure/title/${id}/title_thumbnail_portrait_list/1.jpg`],
    ...(language === ENGLISH ? [] : ([[7, language]] as ProtoFields)),
  ];
}

const success = (fields: ProtoFields) => encode([[1, fields]]);

export const fixtureTitles = {
  hunter: title(100001, 'Ação Hunter', 'Autor A / Artista B'),
  dragon: title(100002, 'Dragon Quest', 'Writer C'),
  portuguese: title(100003, 'Herói Brasileiro', 'Autor D', PORTUGUESE),
  oneShot: title(100004, 'One Shot Story', 'Writer E'),
};

export const ranking = () =>
  success([
    [
      37,
      [
        [3, [[2, fixtureTitles.hunter]]],
        [3, [[2, fixtureTitles.portuguese]]],
        [3, [[2, fixtureTitles.dragon]]],
        [3, [[2, fixtureTitles.hunter]]],
        [3, [[2, title(0, 'Placeholder', '')]]],
      ],
    ],
  ]);

const updated = (updatedAt: number, ...titles: ProtoFields[]): ProtoFields => [
  ...titles.map((value) => [3, [[1, value]]] as [number, ProtoValue]),
  [6, updatedAt],
];

export const webHome = () =>
  success([
    [
      38,
      [
        [2, [[2, updated(100, fixtureTitles.hunter)]]],
        [2, [[2, updated(300, fixtureTitles.dragon, fixtureTitles.portuguese)]]],
        [7, [[2, updated(200, fixtureTitles.oneShot)]]],
      ],
    ],
  ]);

export const allV2 = () =>
  success([
    [
      25,
      [
        [1, [[2, fixtureTitles.hunter]]],
        [
          1,
          [
            [2, fixtureTitles.dragon],
            [2, fixtureTitles.portuguese],
            [2, fixtureTitles.oneShot],
          ],
        ],
      ],
    ],
  ]);

const tag = (name: string, slug: string): ProtoFields => [
  [1, name],
  [2, slug],
];

export const allV3 = (type: string) =>
  success([
    [
      35,
      [
        [2, tag('Action', 'action')],
        [2, tag('Fantasy', 'fantasy')],
        ...((type === 'one-shot'
          ? [
              [
                3,
                [
                  [2, fixtureTitles.oneShot],
                  [3, tag('Fantasy', 'fantasy')],
                ],
              ],
            ]
          : [
              [
                3,
                [
                  [2, fixtureTitles.hunter],
                  [3, tag('Action', 'action')],
                ],
              ],
              [
                3,
                [
                  [2, fixtureTitles.dragon],
                  [3, tag('Fantasy', 'fantasy')],
                ],
              ],
              [
                3,
                [
                  [2, fixtureTitles.portuguese],
                  [3, tag('Action', 'action')],
                ],
              ],
            ]) as ProtoFields),
      ],
    ],
  ]);

const chapter = (id: number, name: string, subTitle: string | undefined, timestamp: number, thumbnail?: string): ProtoFields => [
  [2, id],
  [3, name],
  ...(subTitle === undefined ? [] : ([[4, subTitle]] as ProtoFields)),
  ...(thumbnail === undefined ? [] : ([[5, thumbnail]] as ProtoFields)),
  [6, timestamp],
];

export const detail = (titleFields: ProtoFields = fixtureTitles.hunter, schedule = 0) =>
  success([
    [
      8,
      [
        [1, titleFields],
        [3, 'A hunter story.'],
        [7, 'Latest three chapters are free.'],
        [8, 'The series is on hiatus.'],
        [
          28,
          [
            [2, chapter(5001, '#001', 'The Beginning', 1700000000)],
            [2, chapter(5002, '#002', undefined, 1700100000)],
            [
              4,
              chapter(
                5010,
                '#010',
                'Latest',
                1700900000,
                'https://jumpg-assets.tokyo-cdn.com/secure/title/100001/chapter/5010/thumbnail.jpg',
              ),
            ],
          ],
        ],
        [28, [[4, chapter(5011, 'Ex', 'Extra', 0)]]],
        [31, tag('Action', 'action')],
        [31, tag('', '')],
        ...(schedule ? ([[32, [[1, schedule]]]] as ProtoFields) : []),
        [39, [[1, 1]]],
      ],
    ],
  ]);

export const IMAGE_KEY = '0a1b2c3d4e5f';

export const viewer = (chapterId: number) =>
  success([
    [
      10,
      [
        [
          1,
          [
            [
              1,
              [
                [1, `https://mangaplus.shueisha.co.jp/images/${chapterId}/1.jpg`],
                [5, IMAGE_KEY],
              ],
            ],
          ],
        ],
        [1, [[3, 'non-image last page']]],
        [1, [[1, [[1, `https://mangaplus.shueisha.co.jp/images/${chapterId}/2.jpg`]]]]],
        [9, 100001],
        [19, 'view-token-1'],
      ],
    ],
  ]);

export const notFound = () =>
  encode([
    [
      2,
      [
        [
          2,
          [
            [1, 'Not Found'],
            [2, 'Not available.'],
          ],
        ],
      ],
    ],
  ]);

export const plainImage = () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 60 }, (_, index) => index), 0xff, 0xd9]);

export function encrypt(bytes: Uint8Array, hex = IMAGE_KEY): Uint8Array {
  const key = Uint8Array.from(hex.match(/../g)!.map((pair) => Number.parseInt(pair, 16)));

  return bytes.map((byte, index) => byte ^ key[index % key.length]!);
}

/** Controlled transport responses keyed by API path; shared by unit tests and the package check. */
export function respond(url: URL): Response {
  const protobuf = (bytes: Uint8Array) => new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } });

  switch (url.pathname) {
    case '/api/title_list/rankingV2':
      return protobuf(ranking());
    case '/api/web/web_homeV4':
      return protobuf(webHome());
    case '/api/title_list/allV2':
      return protobuf(allV2());
    case '/api/title_list/all_v3':
      return protobuf(allV3(url.searchParams.get('type') ?? ''));
    case '/api/title_detailV3':
      if (url.searchParams.get('title_id') === '404') return protobuf(notFound());

      return protobuf(url.searchParams.get('title_id') === '100003' ? detail(fixtureTitles.portuguese, 8) : detail());
    case '/api/manga_viewer_v3':
      return url.searchParams.get('chapter_id') === '404'
        ? protobuf(notFound())
        : protobuf(viewer(Number(url.searchParams.get('chapter_id'))));
  }

  if (url.pathname.endsWith('/1.jpg')) return new Response(encrypt(plainImage()), { headers: { 'content-type': 'binary/octet-stream' } });
  if (url.pathname.endsWith('/2.jpg')) return new Response(plainImage(), { headers: { 'content-type': 'image/jpeg' } });

  throw new Error(`Unexpected controlled request: ${url.href}`);
}
