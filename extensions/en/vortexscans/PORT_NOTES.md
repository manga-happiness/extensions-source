# Vortex Scans port notes

Reference: Keiyoushi `src/en/vortexscans` and `lib-multisrc/iken` at
`3b0a5e269ddf1284eaf99422f3100951f0aeb9fa`, under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

Upstream identity:

- `en.vortexscans`: `upstream.sourceId` `2559570015828016575`, the first 8 MD5 bytes of `vortex scans/en/1`, sign bit cleared (MD5 a3856b5e432b7dbfc7f50db9cdad8b22).

## Port

`VortexScans.kt` only sets `hideNovelsListedAsComics = true` and `chapterPagesFromHtml = true` on top of the iken
platform, with the base URL `https://vortexscans.org` (API `https://api.vortexscans.org`). The site's `api/chapter`
answers 401, so upstream reads the pages from the chapter HTML since `3b0a5e269d` ("Vortexscans : fix 401"), and so does
this port. The source calls the `platforms/standalone/iken/v1` factory with those values; the behavior (catalog, filters, details, chapters, locked chapters, pages, images, errors and what was not
ported) is described in `platforms/standalone/iken/v1/PORT_NOTES.md`.

Capabilities: popular, latest updates, filters with dynamic genres, the "Show inaccessible chapters" preference,
image URL resolution and the offline upstream identity. No browser verification: upstream has no challenge handling
of its own.

The offline identity converts the upstream URL forms of a backup: work `tog-urek-mazino#352` becomes the work `352`
(slug kept in metadata) and chapters `/series/tog-urek-mazino/chapter-28#21853` and
`/series/tog-urek-mazino/chapter-27#21760` become the chapters `21853` and `21760`; the reverse conversion rebuilds
the same URLs. Any other form is unmatched.

Fixtures are synthetic (`fixtures/README.md`); tests never use the network.
