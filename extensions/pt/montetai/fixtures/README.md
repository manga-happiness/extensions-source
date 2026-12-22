# Monte Tai controlled fixtures

Synthetic pages following the selectors of Keiyoushi `src/pt/montetai/MonteTai.kt` at commit
`3b0a5e269ddf1284eaf99422f3100951f0aeb9fa` (the site's own theme, after it left Madara). Titles, slugs, post IDs,
synopses and image URLs are invented; they are deterministic contract/parsing fixtures, not captured evidence of
current website availability. No credentials or downloaded manga content are included.

- `catalog.html`: `/obras/` with the filter form, two cards and a next page.
- `catalog-last.html`: the last catalog page, without a next link.
- `work.html`: `/obra/<slug>/` with details and the first of two chapter pages.
- `work-chapters-2.html`: `?mt_chapter_page=2` of the same work.
- `reader.html`: `/obra/<slug>/<chapter>/` with the reader images.
