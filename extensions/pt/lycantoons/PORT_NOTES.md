# Lycan Toons port notes

Reference: Keiyoushi `src/pt/lycantoons` at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

Upstream identity:

- `pt.lycantoons`: `upstream.sourceId` `9117178890425713139`, the first 8 MD5 bytes of `lycan toons/pt-BR/1`, sign bit cleared (MD5 fe86b9e55d83c1f3bf8e213700e9b843).

Port:

- `src/source.ts` ports `LycanToons.kt` and `Dto.kt`; `src/filters.ts` ports
  `Filters.kt` (type, status and tag values and labels; tag values become genre
  labels); `src/next-js.ts` ports the Keiyoushi core `NextJs.kt` reader of
  App Router flight data (`self.__next_f.push` text and base64 pushes, `T` rows,
  `$` references including `$Q`, `$W`, `$L`, `$@` and `<id>:<path>`), its Pages
  Router `__NEXT_DATA__` fallback and raw `text/x-component` bodies. Instead of a
  serializer-inferred predicate, each call names the required keys (`title` and
  `slug`; `capitulos`; `capituloId`) and validates the match.
- Every request goes through one shared 2 requests/second limit (upstream
  `rateLimit(2)` on the whole client) and carries the fetch metadata a browser
  sends for it, which the site requires: API calls as same-origin XHRs, the
  `/series` pages as navigations (document `Accept`, `Accept-Language`,
  `Sec-Fetch-Mode: navigate`, `Sec-Fetch-User`, `Upgrade-Insecure-Requests`),
  and covers and chapter images from `cdn.lycantoons.com` as image loads
  (`Sec-Fetch-Dest: image`, `Sec-Fetch-Mode: no-cors`, same-site). The site
  challenges a page fetched as an XHR and refuses an image without that
  metadata. Covers use the source's own `getCover` for the same reason.
- Popular and latest read `/api/metrics/popular` and
  `/api/metrics/recently-updated` (20 per page, `pagination.hasNext`). Search
  posts the upstream JSON body to `/api/series`; a query equal to a tag label
  (case-insensitive) searches that tag with blank text, as upstream.
- Details come from the flight data of `/series/<slug>`; chapters from the
  `capitulos` of `/series/<slug>/1`, deduplicated by number and ordered by
  number, highest first (non-numeric labels last, as upstream `-1`). The chapter
  ID is the textual `numero`; `pageCount` is kept in metadata and in the
  `?pages=` of the chapter URL. Dates without an explicit offset are omitted
  (upstream `Instant.tryParse` gives 0).
- Pages read `capituloId` from the reader page, then
  `/api/chapters/<id>/view-pages`. An empty list, missing data, a non-JSON or
  non-Next.js body, a challenge or an HTTP failure is a typed `SourceError`,
  never an empty result. Images stream through the SDK with the site referer.
- Not ported: `getMangaByUrl` (deep links); the application has no deep-link
  entry. The offline identity in `src/identity.ts` covers the same URL forms.

Identity conversion: works `/series/<slug>` and chapters
`/series/<slug>/<number>[?pages=<count>]`, relative or on `lycantoons.com`.
Exports add `?pages=` when the chapter recorded its page count. A chapter URL of
another work becomes its number when the backup has one; other hosts and forms
are unmatched.
