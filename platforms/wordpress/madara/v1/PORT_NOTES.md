# madara platform port notes

Reference: Keiyoushi `lib-multisrc/madara` at `ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. Sources that
use this platform bundle it into their own package and cite `lib-multisrc/madara/` in their
`THIRD_PARTY_NOTICES.md` and `PORT_NOTES.md`.

## What is ported

`createMadaraSource(manifest, options)` ports `Madara.kt` and `MadaraBase.kt`. Its options mirror the `open`
members a subclass overrides: `mangaSubString`, `genreDirectory`, `chapterMode`, `pageSize`, `filterNonMangaItems`,
`ajaxTemplate`, `chapterDateFormat` (a `DateTimeFormatter` pattern made of `d`, `M`, `y` runs and quoted literals,
with English or Portuguese month names), every selector (`selectors`), the `configureClient` rate limit
(`requestsPerSecond`, through `context.httpPolicies`) and the `fetchChapters` override (`chapterLoader`).

- Popular, latest and search use `madara_load_more` with the upstream form fields, page size and next-page rule.
  A non-blank query runs the title search and the alternative-name meta query and merges them by work.
- Filters: author, artist and year taxonomies, status, order, adult content, genre condition and genres. Genres
  come from the archive page's genre widget (`getFilters`, dynamic), as upstream `fetchFilterData`.
- Details: title (own text), authors and artists without "Updating", alternative name, description paragraphs,
  cover (`data-src`, `data-lazy-src`, `data-lzl-src`, `data-cfsrc`, `data-manga-src`, largest `srcset`, `src`),
  status words, genres, tags and series type.
- Chapters: the five upstream chapter modes (work page, `manga_get_chapters`, `ajax/chapters/`, its paginated form
  and the `index.php` query) and the upstream date precedence (`img:not(.thumb)` alt, `span a` title, date
  selector) with relative dates in the upstream languages, parsed against the injected clock in UTC.
- Pages: the list reader, the `#single-pager` switch to `?style=list` and the WP Manga chapter protector
  (`EVP_BytesToKey` with a pure MD5, AES-256-CBC through Web Crypto).
- Images are fetched with the chapter as `Referer` and validated by the SDK `readImageResponse`; challenge HTML is
  never an image. Upstream decodes whatever bytes arrive, so a generic content type (`application/octet-stream`,
  `binary/octet-stream`, `application/binary` or none, as some image CDNs answer) takes the image type of the
  file signature (JPEG, PNG, GIF, WebP, AVIF); other bytes keep the generic type and stay `INVALID_IMAGE`.
- `madaraIdentity` converts upstream URLs offline (see below).

Jsoup-only selector syntax the upstream selectors use (`:contains`, `:has`, `:not(:has)`, the `+` combinator and
single-quoted attribute values) is evaluated by `selectors.ts` on top of the SDK HTML helpers, so upstream
selectors keep their text.

## Deliberate differences

- Identity: works are identified by their archive slug (`/<sub>/<slug>/`) and chapters by their chapter slug,
  instead of the WordPress post ID and memos of the pinned revision; the post ID is kept in `metadata.postId`
  when known. Archive cards without a post ID are still skipped, as upstream.
- The `manga_views` view counter (`sendViewCount`) is not ported: it is a fire-and-forget tracking request.
- Related works, deep links (`getMangaByUrl`), the `?p=` redirect fallback and `MadaraNoAjax` are not ported; no
  source using the platform here needs them.
- WP admin-ajax answers `0`/`-1` (unknown or refused action) are `INVALID_RESPONSE` instead of an empty list. The
  paginated chapter mode stops after 500 pages with `INVALID_RESPONSE` instead of looping.
- Descriptions are plain text paragraphs instead of Markdown, and the alternative name goes to `alternateTitles`.

## Upstream identity

Works convert from `/<sub>/<slug>/` (absolute on the site's host or its `www.` variant, relative, or without the
leading slash). Numeric post IDs, which newer upstream versions store, need the network and stay unrecognized.
Chapters convert from bare slugs and from `/<sub>/<slug>/<chapter>/` of the same work, absolute or relative,
ignoring queries such as `?style=list`; other chapters keep their number or stay unmatched. Exports use
`/<sub>/<slug>/` and the bare chapter slug, or the chapter path for sources whose upstream keeps paths.

Fixtures in `fixtures/` are synthetic; see `fixtures/README.md`.
