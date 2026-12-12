# Yomu Mangás controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`ef952a64df831c33c29c276d9c283b4cd7633ce1`. They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included.

- `search.json`, `updates.json`, `details.json`, `chapters.json`, `genres.json`
  and `tags.json` follow the `SearchResponse`, `LatestUpdatesResponse`,
  `MangaDetailsResponse`, `ChaptersResponse` and `FilterData` DTOs of `Dto.kt`.
- `reader.html` is a synthetic reader page whose script embeds `b2://chapters/`
  references the way the upstream `URI_REGEX` reads them.
