# Saikai Scan port notes

Reference: Keiyoushi `src/pt/saikaiscan` at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

Upstream identity:

- `pt.saikaiscan`: `upstream.sourceId` `273341846992513187`, the first 8 MD5 bytes of `saikai scan/pt-BR/1`, sign bit cleared (MD5 03cb1af62c3ce8a3cb348ba360ffd9f7).

## Port

The port follows `SaikaiScan.kt`, `Dto.kt` and `Filters.kt` against the API at
`https://api.housesaikai.net` and the storage at `https://s3-beta.housesaikai.net`:

- Rate limits as upstream, through `context.httpPolicies`: one API request
  every two seconds and one storage request per second.
- Popular is `/api/stories` sorted by `pageViews` descending; search adds the
  text and the filter list, whose order (default "Visualizações", descending)
  replaces it as upstream. Latest is `/api/lancamentos`. Pagination follows
  `meta.current_page < meta.last_page`.
- Filters: country, status, sort and a dynamic genre multi-select from
  `/api/genres`, kept in memory for five minutes (upstream: three-day file
  cache). The upstream sends an empty `genres=` parameter when no genre is
  checked; the port omits it.
- Details and chapters come from `/api/stories?slug=<slug>&per_page=1`. A
  missing story is `INVALID_RESPONSE`, never an empty work. Only active
  releases are listed, highest number first (non-numeric numbers last, as the
  upstream `-1f`), with `scanlator` "Saikai Scan" and the synopsis paragraphs
  read with the SDK HTML helpers.
- Pages are `/api/releases/<id>?relationships=releaseImages` in API order; no
  images is `INVALID_RESPONSE`. Images go through the SDK `fetchImage`.

Identities: the work ID is the story slug; the chapter ID is the numeric
release ID as text, with the release slug in `metadata.releaseSlug`. Dates
use upstream `Instant.tryParse` semantics (zoned instants only, as UTC ISO).

Not ported: Mihon-only deep links (`getMangaByUrl`) and related-manga search.

## Backup URL conversion

The offline `upstreamIdentity` reads `/comics/<slug>` and
`/ler/comics/<slug>/<release ID>/<release slug>`, relative or on
`housesaikai.net` / the earlier `saikaiscans.net`. A chapter of the same
story maps to its release ID; a chapter of another story is unmatched; other
forms fall back to the backup's chapter number when present. Exports rebuild
the same paths, with `null` for a chapter whose release slug is unknown.

Fixtures are synthetic responses following the pinned DTOs; real-site smoke
evidence is recorded separately.
