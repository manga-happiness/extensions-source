# Manga Online controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`8ca05b73ada878e8619bd9ed342171bffda107f4`. They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included.

- `list.html`, `manga.html` and `chapter.html` are synthetic WordPress pages
  carrying only the selectors `MangaOnline.kt` reads: list cards and the next
  page link, the work page (title, cover, status, tags, synopsis and chapter
  list) and the reader's `img.chapter-image` elements.
