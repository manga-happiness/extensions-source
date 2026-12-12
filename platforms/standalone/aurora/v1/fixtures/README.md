# Aurora platform controlled fixtures

Synthetic pages shaped after Keiyoushi `lib-multisrc/aurora` (`Aurora.kt`, `Dto.kt`, `Decrypt.kt`) at commit
`ef952a64df831c33c29c276d9c283b4cd7633ce1`: App Router pages with `self.__next_f` pushes (`catalog.html` cut
mid-row, `latest.html` as a binary push), work pages with and without `ComicSeries` JSON-LD, RSC (`text/x-component`)
chapter responses with and without pages, and a chapter key. Titles, slugs, IDs, dates and image URLs are invented;
the page payloads were encrypted offline with the invented key in `key.json` so that they decrypt to `urls.json`.
They are deterministic contract/parsing fixtures, not captured evidence of any website. No credentials or manga
content are included.

The HTML pages are raw fixtures: `<!-- prettier-ignore -->` keeps their scripts byte for byte (split pushes, escaped
JSON), which the parser reads as the site sends them.
