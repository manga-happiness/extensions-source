# Manga Online controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`ef952a64df831c33c29c276d9c283b4cd7633ce1`. They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included.

- `list.html`, `manga.html` and `chapter.html` are synthetic WordPress pages
  carrying only the selectors `MangaOnline.kt` reads: list cards and the next
  page link, the work page (title, cover, status, tags, synopsis, chapter list
  and dated chapter grid) and the reader's `img.chapter-image` elements.
