# iken platform port notes

Reference: Keiyoushi `lib-multisrc/iken` at `8ca05b73ada878e8619bd9ed342171bffda107f4`, under Apache-2.0. Sources that
use this platform bundle it into their own package and cite `lib-multisrc/iken/` in their
`THIRD_PARTY_NOTICES.md` and `PORT_NOTES.md`.

## Port

`createIkenSource(options)` (`src/source.ts`) is the TypeScript counterpart of the abstract `Iken` class; its options
(`src/options.ts`) mirror the `open` members: `apiUrl` (default `baseUrl` with `https://` replaced by `https://api.`),
`perPage` (18), `sortPagesByFilename`, `hideNovelsListedAsComics`, `chapterPagesFromHtml` (default false), the filter
keys and the status, type and sort options (English labels of `messages_en.properties`).

- Popular and latest call `api/query` with only `orderBy` (`totalViews` and `lastChapterAddedAt`, the second and
  first sort options). Search adds `searchTerm`, the status, type, sort key/direction and the checked genre IDs in
  the upstream order. Results drop novels (`isNovel` or a `novel` series type) and, with
  `hideNovelsListedAsComics`, the IDs listed by `api/posts` (cached in memory for one hour). Server pages that held
  only novels are skipped and remembered per query, as upstream, in a map bounded to 64 queries.
- Filters: status and type selects, one SDK `sort` filter for `orderBy` + `orderDirection`, and a dynamic
  multi-select of the genres of `api/genres` (cached for one hour, omitted when empty, errors propagated).
- Details come from `api/post?postSlug=`. Works use the numeric post ID as local ID and keep the slug in metadata;
  a slug now pointing to another post is an `IDENTITY_CONFLICT`, novels are `UNSUPPORTED_CAPABILITY`.
- The alternative titles are `alternateTitles`, not part of the description. Upstream passes the site's text as one
  title; the platform splits the names it lists with `/` between them, so searches match each one. The SDK has no
  upcoming or dropped status, so `COMING_SOON` stays ongoing and `DROPPED` cancelled.
- Chapters come from the post. When `totalChapterCount` exceeds the embedded list, the platform also reads
  `api/chapters?postId=` and keeps the longer list. Upstream persisted that switch in a hidden preference; the port
  decides on every update instead.
- Locked chapters (`isLocked`, `isTimeLocked`, or not purchased with a non-zero or null price) are hidden unless the
  `showLockedChapters` preference (upstream "Show inaccessible chapters") is on; then their name carries the upstream
  lock prefix and their metadata `locked: true`. The page list of a locked chapter (short link, coins or permanent)
  fails with `UNSUPPORTED_CAPABILITY` and a `locked` detail, never with an empty success.
- With `chapterPagesFromHtml`, pages come from the chapter page `<baseUrl>/series/<series slug>/<chapter slug>` (the
  upstream `getChapterUrl`, from the chapter metadata or, failing that, its URL) requested as a document: the `src` of
  `img[data-reader-page-image], .comic-images-wrapper img` in document order, resolved against the page address.
  Upstream added the option when a site's `api/chapter` started answering 401. A page without reader images, or an
  image without a usable `src`, is an `INVALID_RESPONSE`, never an empty success; upstream would return an empty list.
  Without the option, sources keep reading `api/chapter` as before.
- A chapter's non-empty `featuredImage` is its `thumbnailUrl` (SDK 1.2.0), as upstream's chapter thumbnail; the
  upstream aspect ratio has no SDK field and is left out.
- Pages from `api/chapter` are ordered by `order` (or by the first number of the file name with `sortPagesByFilename`), spaces are
  escaped as `%20`, and images go through the SDK `fetchImage` with the site Referer, which rejects challenge HTML.
- Errors: HTTP failures are `HTTP_ERROR`, a Cloudflare body is `CHALLENGE`, a changed shape is `INVALID_RESPONSE`.
  Every request carries the operation's `signal`. Upstream declares no rate limit for this platform, so none is added.
- `ikenIdentity(baseUrl)` (`src/identity.ts`) converts upstream `<slug>#<post id>` works and
  `/series/<series slug>/<chapter slug>#<chapter id>` chapters offline. Chapter IDs are global, so a chapter matches
  by ID even if the series slug in its URL differs; any other form is unmatched.

## Not ported

- `analytics/updateViews`: upstream fires an unawaited POST after details and page lists to raise the site's view
  counters. It adds traffic without affecting the result (scheduled checks would inflate the counters), so the port
  sends nothing.
- The shield cookie (`vShield`): on a 403 without that cookie upstream loads the home page and repeats the request. A
  source cannot see the host's cookies, and Vortex Scans answered every stage of a real run on 2026-12-29 without it.
- Related works (`api/recommendations`) and `getMangaByUrl` deep links: the SDK has no such operations.
- Arabic labels (`messages_ar.properties`): no Iken source in this repository uses Arabic yet.
