# Manga Livre.to port notes

Reference: Keiyoushi `src/pt/mangalivreto` at `ef952a64df831c33c29c276d9c283b4cd7633ce1` and `lib-multisrc/madara` at
`755aba3059995425eeab7353ea83990c944e5032` (the platform it bundles), under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

## Port

The source is the madara platform (`platforms/wordpress/madara/v1`, a port of `lib-multisrc/madara`) configured with the overrides
of `MangaLivreTo.kt`: chapter dates `dd 'de' MMMM 'de' yyyy` with Portuguese month names, the chapter list
selector `.listing-chapters-wrap .chapter-box`, the date selector `.chapter-date` and `rateLimit(2)` (two requests
per second through `context.httpPolicies`). Chapters come from the work page (the platform's default
`ChapterMode.MangaPage`). Everything else is the platform's default behaviour; its deliberate differences (slug
identities, no view counter, no related works or deep links) are listed in its `PORT_NOTES.md`.

Capabilities: popular, latest updates, filters (dynamic genres), image URL resolution and offline upstream
identity.

Upstream identity:

- `pt.mangalivreto`: `upstream.sourceId` `1281902081932329042`, the first 8 MD5 bytes of `manga livre.to/pt-BR/1`, sign bit cleared (MD5 11ca3b26d6690052e58fdceff728765a).

Offline conversion (`platforms/wordpress/madara/v1` `madaraIdentity`): works `/manga/<slug>/` become the slug; chapters as bare
slugs (`capitulo-68`, the pinned form) and as older absolute URLs
(`https://mangalivre.to/manga/<slug>/capitulo-137/?style=list`) of the same work become the chapter slug.
Numeric post IDs, other hosts and chapters of another work stay unrecognized (or keep their number). Exports use
`/manga/<slug>/` and the bare chapter slug.

Fixtures in `fixtures/` are synthetic; see `fixtures/README.md`.
