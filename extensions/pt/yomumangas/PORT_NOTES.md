# Yomu Mangás port notes

Reference: Keiyoushi `src/pt/yomumangas` at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

Upstream identity:

- `pt.yomumangas`: `upstream.sourceId` `1636954121036022614`, the first 8 MD5 bytes of `yomu mangás/pt-BR/1`, sign bit cleared (MD5 16b7a119a1f6c35683dda67d2ce8f70d).

## Port

The port follows `YomuMangas.kt`, `Dto.kt` and `Filters.kt` against the API at
`https://api.yomumangas.com`:

- Popular is the unfiltered `/search/medias` (as upstream); latest is
  `/home/updates?page=N` with the upstream limit of 20 pages; search sends
  `q`, `type`, `status`, `nsfw` and comma-separated `genres`/`tags` IDs.
- Filters: the three fixed selects and two dynamic multi-selects (genres and
  tags, sorted by name) loaded from `/genres` and `/tags`. The upstream keeps
  them in a three-day file cache; the port keeps them in memory for five
  minutes and fails explicitly when they cannot be loaded.
- Details (`/mangas/<id>`) and chapters (`/mangas/<id>/chapters`, reversed to
  newest first) honour the update flags; a reference without a slug takes it
  from the details or fails with `INVALID_ARGUMENT`.
- Pages are every `b2://chapters/...` reference of the reader HTML
  (`/mangas/<id>/<slug>/<chapter>`), rewritten to `https://b2.yomumangas.com/`,
  in document order. No reference is an `INVALID_RESPONSE`, never an empty
  chapter. Images are fetched with the SDK `fetchImage` (binary validation,
  challenge HTML rejected) and the site Referer.

Identities: the work ID is the numeric API ID as text, its slug lives in
`metadata.slug`; the chapter ID is the API `chapter` text (`81.0` stays
`81.0`), unique within a work. Dates use upstream `Instant.tryParse`
semantics: only zoned ISO instants become UTC ISO dates. The upstream has no
rate limit, so the port adds none. API and image responses go through
`inspectChallenge`; failures are typed `HTTP_ERROR`, `CHALLENGE` or
`INVALID_RESPONSE`.

Not ported: Mihon-only deep links (`getMangaByUrl`) and related-manga search.

## Backup URL conversion

The offline `upstreamIdentity` reads the current work form `<id>#<slug>` and
the site path `/mangas/<id>/<slug>` kept by earlier backups (relative or on
`yomumangas.com`). Chapters `/mangas/<id>/<slug>/<chapter>` of the same work
ID map to the chapter ID; a chapter of another work ID is unmatched; other
forms fall back to the backup's chapter number when present. Exports use
`<id>#<slug>` and `/mangas/<id>/<slug>/<chapter>`, and `null` when the slug
is unknown.

Fixtures are synthetic responses following the pinned DTOs; real-site smoke
evidence is recorded separately.
