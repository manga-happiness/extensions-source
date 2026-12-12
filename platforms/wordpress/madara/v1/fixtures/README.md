# madara platform controlled fixtures

Synthetic WP Manga markup shaped like the selectors of Keiyoushi `lib-multisrc/madara` at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`. Titles, people, slugs and image URLs are invented; the
files are deterministic parsing fixtures, not captured evidence of any website. No credentials or
downloaded manga content are included.

- `archive.html`: `madara_load_more` fragment (cards with and without a post ID, lazy images, `srcset`).
- `details.html`: work page with the default details selectors and an inline chapter list.
- `chapters.html`: chapter list fragment of the `ajax/chapters/` endpoint.
- `chapter.html` / `chapter-paged.html`: list reader and the paged reader that requires `?style=list`.
- `directory.html`: archive page whose genre widget feeds the dynamic genre filter.
