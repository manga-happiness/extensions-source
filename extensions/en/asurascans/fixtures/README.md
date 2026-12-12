# Asura Scans controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`ef952a64df831c33c29c276d9c283b4cd7633ce1`. They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included.

- `series-first.json`, `series-last.json`: `DataDto<List<MangaDto>>` pages of `/api/series`.
- `creators.json`: `DataDto<Creators>` of `/api/creators`.
- `browse.html`: `/browse` with the `availableGenres` Astro island.
- `details.html`: a series page with the details (`MangaDetailsDto`), `MangaUrlDto` and
  `ChapterListDto` islands, including premium and early-access chapters.
- `chapter.html`, `chapter-tiled.html`, `chapter-premium.html`: reader pages with plain
  pages, scrambled tile pages and no pages (subscriber-only).

Astro props are encoded as `[type, value]` pairs and HTML-escaped like the site does.
