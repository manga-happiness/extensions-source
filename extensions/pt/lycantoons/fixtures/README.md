# Lycan Toons controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`ef952a64df831c33c29c276d9c283b4cd7633ce1`. They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included.

- `popular.json`, `search.json` and `view-pages.json`: the `/api/metrics/*`,
  `POST /api/series` and `/api/chapters/<id>/view-pages` DTOs.
- `series.html`: an App Router document whose `self.__next_f.push` flight stream
  is split across a text push and a base64 push, with an outlined model, a `T`
  text row holding a non-BMP character and `$`, `$$` and `$D` markers.
- `chapters.html`: a Pages Router document (`__NEXT_DATA__`) with the chapter list.
- `chapter.html` and `chapter.rsc`: the reader page as an HTML document and as a
  raw `text/x-component` body, reaching `capituloId` through a `$<id>:<path>`
  reference.

The Next.js documents are raw fixtures (`prettier-ignore` keeps their scripts): their exact bytes (split pushes, UTF-8
lengths) are the contract under test.
