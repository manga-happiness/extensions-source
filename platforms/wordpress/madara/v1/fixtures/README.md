# madara platform controlled fixtures

Synthetic WP Manga markup shaped like the selectors of Keiyoushi `lib-multisrc/madara` at
`f8f1cfa97451f0920ede37d9c9e092fc859abe65`. Titles, people, slugs and image URLs are invented; the
files are deterministic parsing fixtures, not captured evidence of any website. No credentials or
downloaded manga content are included.

- `archive.html`: `madara_load_more` fragment (cards with and without a post ID, lazy images, `srcset`).
- `details.html`: work page with the default details selectors and an inline chapter list.
- `chapters.html`: chapter list fragment of the `ajax/chapters/` endpoint.
- `chapter.html` / `chapter-paged.html`: list reader and the paged reader that requires `?style=list`.
- `directory.html`: archive page whose genre widget feeds the dynamic genre filter.
- `details-shortlink.html`: work page whose post ID is only in a relative `?post_type=wp-manga&p=` shortlink, with a
  `>> TYPE` title suffix.
- `chapters-locked.html`: chapter list with locked premium chapters linking to `#` and `javascript:`.
- `chapters-month-day.html`: chapter list with `MM/dd` dates without a year.
- `get-chapters.json`: `wp-manga-get-chapters` answer (`data.html` holding the chapter list).
- `chapter-login.html`: chapter page showing the WP Manga login notice instead of images.
