# Yomu Comics controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`ef952a64df831c33c29c276d9c283b4cd7633ce1`. They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included.

- `list.json`: `ListDto` of `/list`.
- `manga.json`: `MangaDto` of `/manga/<slug>` with its chapters (decimal,
  dated by instant or by `dd/MM/yyyy`, an invalid date and a repeated number).
- `pages.json`: `PagesDto` of `/chapter/<slug>/<number>`.
- `genres.json`: the `/genres` string list.
