# NoxManga controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`ef952a64df831c33c29c276d9c283b4cd7633ce1`. They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included.

- `signer.js`: a synthetic `/_nix/signer.js` in the shape the upstream
  `SignatureInterceptor` regexes read (a `z` string array, `r(z[i])`,
  `k = j(z.slice(a, b))`, `t = j(z.slice(c))`). Its values are made up.
- `comics.json`, `recent.json`, `comic.json`, `chapters.json`, `pages.json` and
  `genres.json`: the `MangaListDto`, `ChapterUpdateListDto`, `MangaDto`,
  `ChapterListDto`, `ChapterPagesDto` and `GenreListDto` of `/api/v1`.
