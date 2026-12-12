# TaoSect controlled fixtures

These synthetic HTML responses follow the page structure of the reader page,
the AJAX search fragment, a project page and a chapter reader. Titles, slugs, people,
descriptions and image URLs are invented. They are deterministic parsing fixtures, not
captured evidence of current website availability. No credentials or downloaded manga
content are included.

- `reader.html`: `/leitor-online/` with the popular works container and an unrelated item.
- `search-first.html`: a full 10-item search page (`hasNextPage`).
- `search-last.html`: a short final page with entities and accented text.
- `project.html`: project details and two volume tables with a duplicate row, a
  decimal chapter, an impossible date and an unnumbered extra.
- `chapter.html`: the reader page selector, including an `&amp;` URL and padded value.
