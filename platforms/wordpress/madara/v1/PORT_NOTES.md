# madara platform port notes

Reference: Keiyoushi `lib-multisrc/madara` at `f8f1cfa97451f0920ede37d9c9e092fc859abe65`, under Apache-2.0 (first
ported at `ef952a64df831c33c29c276d9c283b4cd7633ce1`). Sources that use this platform bundle it into their own package
and cite `lib-multisrc/madara/` in their `THIRD_PARTY_NOTICES.md` and `PORT_NOTES.md`.

## What is ported

`createMadaraSource(manifest, options)` ports `Madara.kt` and `MadaraBase.kt`. Its options mirror the `open`
members a subclass overrides: `mangaSubString`, `genreDirectory`, `chapterMode`, `pageSize`, `filterNonMangaItems`,
`ajaxTemplate`, `chapterDateFormat` (a `DateTimeFormatter` pattern made of `d`, `M`, `y` runs and quoted literals,
with English or Portuguese month names), `chapterAjaxPaginatedParam`, `titleHasTypeSuffix`, `chapterDatesWithoutYear`,
`processThumbnail` (with the exported `withoutWordPressSize` helper), every selector (`selectors`), the
`configureClient` rate limit (`requestsPerSecond`, through `context.httpPolicies`) and the `fetchChapters` override
(`chapterLoader`).

- Popular, latest and search use `madara_load_more` with the upstream form fields, page size and next-page rule.
  A non-blank query runs the title search and the alternative-name meta query and merges them by work.
- Filters: author, artist and year taxonomies, status (including `upcoming`), order, adult content, genre condition
  and genres. Genres come from the archive page's genre widget (`getFilters`, dynamic), as upstream
  `fetchFilterData`. The status and adult content queries follow the later upstream
  `e251d16956bc8dd6bedddec7ed1e9dace6411509`: the site's `manga_adult_content` field also exists, empty, on works that
  are not adult, so the filter compares its value instead of asking whether it exists.
- Details: title (own text), authors and artists without "Updating", alternative name, description paragraphs,
  cover (`data-src`, `data-lazy-src`, `data-lzl-src`, `data-cfsrc`, `data-manga-src`, largest `srcset`, `src`),
  status words, genres, tags and series type. The post ID comes from the chapter holder, the rating input, `data-post`
  or the `p` query parameter of the (possibly relative) shortlink. `titleHasTypeSuffix` removes a `>> TYPE` suffix.
- Chapters: the six upstream chapter modes (work page, `manga_get_chapters`, `wp-manga-get-chapters` with its JSON
  `data.html`, `ajax/chapters/`, its paginated form with the configurable page parameter and the `index.php` query)
  and the upstream date precedence (`img:not(.thumb)` alt, `span a` title, date selector) with relative dates in the
  upstream languages, parsed against the injected clock in UTC. Locked premium chapters that link to `#` or
  `javascript:` are skipped. With `chapterDatesWithoutYear`, `MM/dd` dates fall in the current year (the previous one
  when in the future), and the work-page list, newest first, moves an older chapter whose day falls after a newer
  one's into an earlier year, every dated chapter at the start of its UTC day; a `chapterLoader` gets the `MM/dd`
  parser but places its own years.
- Pages: the list reader, the `#single-pager` switch to `?style=list` and the WP Manga chapter protector
  (`EVP_BytesToKey` with a pure MD5, AES-256-CBC through Web Crypto). A chapter without images that shows the WP
  Manga login notice (`.content-blocked.login-required`) fails with `UNSUPPORTED_CAPABILITY`
  (`reason: login_required`), since the platform has no account sessions; other empty readers stay
  `INVALID_RESPONSE`.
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
- Related works, deep links (`getMangaByUrl`), the post-ID redirect fallback and `MadaraNoAjax` are not ported; no
  source using the platform here needs them. Their newer upstream changes (post URLs as
  `/?post_type=wp-manga&p=<id>`, `memoPath` ignoring a stored `/`, and per-card RSS post IDs in the `MadaraNoAjax`
  search) therefore have nothing to apply to: the platform always requests the work's archive path and keeps no memo.
- `renderChapterDocument` (a WebView render of the chapter's inline scripts with every subresource blocked) is not
  ported: the SDK has no script-running document render outside browser verification. Sources that need it are
  not on this platform.
- The Imunify360 WebShield interceptor (`WebShieldInterceptor.kt`, `answerWebShield`) is not ported: it computes and
  stores a site cookie inside an OkHttp interceptor, while the host owns cookies and challenge recovery. The upstream
  sources that enable it are not on this platform.
- Newer upstream members that only the sources enabling them use are not ported: `archivePathFromHome` (series
  archives under the path the home page links to), `answerReaderChecks` (`ReaderCheckInterceptor.kt`, a Turnstile
  check and proof-of-work welcome cards inside an OkHttp interceptor) and the `MadaraNoAjax` search by path for sites
  without post IDs. None of the sources on this platform enables them.
- The `ar` and `tr` filter labels are not ported: the platform's languages are `en` and `pt-BR`.
- WP admin-ajax answers `0`/`-1` (unknown or refused action) are `INVALID_RESPONSE` instead of an empty list. A
  `wp-manga-get-chapters` answer without `data.html` (or not JSON) is `INVALID_RESPONSE` without the site's
  `message`, which upstream shows as the error. The
  paginated chapter mode stops after 500 pages with `INVALID_RESPONSE` instead of looping.
- Descriptions are plain text paragraphs instead of Markdown, and the alternative name goes to `alternateTitles`.

## Upstream identity

Works convert from `/<sub>/<slug>/` (absolute on the site's host or its `www.` variant, relative, or without the
leading slash). Numeric post IDs, which newer upstream versions store, need the network and stay unrecognized.
Chapters convert from bare slugs and from `/<sub>/<slug>/<chapter>/` of the same work, absolute or relative,
ignoring queries such as `?style=list`; other chapters keep their number or stay unmatched. Exports use
`/<sub>/<slug>/` and the bare chapter slug, or the chapter path for sources whose upstream keeps paths.

Fixtures in `fixtures/` are synthetic; see `fixtures/README.md`.
