# NoxManga port notes

Reference: Keiyoushi `src/pt/remangas` at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

Upstream identity:

- `pt.noxmanga`: `upstream.sourceId` `7462657023971681136`, the explicit upstream `id = 7462657023971681136`.

Port:

- `src/source.ts` ports `NoxManga.kt` and `Dto.kt`; `src/filters.ts` ports
  `Filters.kt` (sort, type, status, demographic, adult content and the genre
  filter, whose choices come from `/genres` without empty slugs, cached for five
  minutes). Search validation accepts any genre text so a search needs no genre
  request first; the sort defaults to `popular`, the upstream first choice.
- `src/signer.ts` ports `SignatureInterceptor.kt`: every `/api/v1/` request is
  signed with `X-Site-ID`, `X-Web-Slot`, `X-Web-Token` and `X-Web-Signature`,
  the unpadded base64url SHA-256 of `METHOD|encoded path|site id|slot|token|key`.
  Slot, key and token come from the reversed strings of `/_nix/signer.js`,
  read with the upstream regexes and kept for the source instance; concurrent
  callers share one signer download. A 401 refreshes the signer and retries the
  request once, as upstream; a second 401 is an `HTTP_ERROR`, never a loop.
  SHA-256 uses the platform Web Crypto global (`globalThis.crypto.subtle`);
  without it signing fails with `UNSUPPORTED_CAPABILITY`. The tests check the
  signature against fixed vectors computed outside the repository with an
  independent SHA-256.
- Requests on `/api/` paths share a 3 requests/second limit, as upstream; the
  signer, covers and images are not limited.
- Popular lists `/comics`, latest the unique works of `/chapters/recent`, both
  24 per page with `page < total_pages`. Details come from `/comics/slug/<slug>`
  (the type, capitalized, leads the genres; alternative titles go to
  `alternateTitles` instead of the description) and chapters from
  `/comics/slug/<slug>/chapters?per_page=10000&sort=newest`. The chapter ID is
  the API chapter id, as the upstream chapter URL; names follow upstream
  (`Capítulo <n>` plus a distinct title). Dates without an explicit offset are
  omitted. Pages come from `/chapters/<id>?skip_view=true`, ordered by number.
- An empty page list, a changed payload, an unreadable signer, a challenge or an
  HTTP failure is a typed `SourceError`, never an empty result. Images stream
  through the SDK with the site referer, unsigned.
- Not ported: `getMangaByUrl` (deep links) and `getChapterUrl`; the
  application has no deep-link entry.

Identity conversion: works are `/manga/<slug>` now and were `/manga/<slug>/`
on the earlier Madara site. The current site keys works by that slug
(`/comics/slug/<slug>`, and upstream `getMangaByUrl` takes the second path
segment of `/manga`, `/read` or `/ler` URLs as the slug), so the slug is the
work ID; the backend still confirms it through details and the chapter list.
URLs may be relative or on `noxmangas.org`, `noxmanga.co`, `noxtoons.com`,
`xodneo.site` or `remangas.net`, the hosts in the history of the upstream path.
Current chapter URLs are the API chapter id and convert exactly. Earlier chapter
URLs (`/manga/<slug>/capitulo-<n>/`, `-10-5` is 10.5) carry no API id, so they
convert by number for confirmation against the chapter list, never to a guessed
ID; other forms of the work use the backup number when present and are
unmatched otherwise. Exports use `/manga/<slug>` and the API chapter id.
