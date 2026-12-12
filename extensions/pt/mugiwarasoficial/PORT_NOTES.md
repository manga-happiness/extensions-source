# Mugiwaras Oficial port notes

Reference: Keiyoushi `src/pt/mugiwarasoficial` and `lib-multisrc/aurora` at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

Upstream identity:

- `pt.mugiwarasoficial`: `upstream.sourceId` `5560103996308474844`, the first 8 MD5 bytes of `mugiwaras oficial/pt-BR/2`, sign bit cleared (MD5 cd2975203e324bdcb2ec0ef29aec8de8).
- Accepted earlier IDs: `2079534153507614534`.

## Port

Upstream `MugiwarasOficial : Aurora()` overrides nothing, so the source is the `lib-multisrc/aurora` platform
(`platforms/standalone/aurora/v1`, bundled into this package) with the `baseUrl` `https://mugiwarasoficial.org`. See
`platforms/standalone/aurora/v1/PORT_NOTES.md` for the platform: whole-list catalogue (`/catalogo`) and latest updates (`/novidades`),
title search over the catalogue without filters, details from the `ComicSeries` JSON-LD, chapters from the Next.js
flight data, the reader gate and the HMAC-SHA256 page URL decryption, images through the SDK with the site Referer,
and the upstream limit of 3 requests per second. Capabilities: popular, latest updates, image URL resolution and the
offline upstream identity; no filters, preferences or browser verification.

Not ported, as in the platform: the `mnx_adulto=1` cookie (the SDK forbids source Cookie headers, so adult works the
site hides without it may be missing) and the `getMangaByUrl` deep links.

## Backup identity

- Version 2 (`5560103996308474844`, Aurora): a backup stores the work slug (`SManga.url`) and the chapter ID
  (`SChapter.url`). Both are the local IDs, converted offline in both directions; an absolute
  `https://mugiwarasoficial.org/<type>/<slug>` work address is also read. A restored work has no type in its metadata,
  so its first update finds it in the catalogue (one request) before reading the work page.
- Version 1 (`2079534153507614534`): the source was a Madara site on `mugiwarasoficial.com` (Keiyoushi history up to
  `89779f6112`), storing works as `/manga/<slug>/` and chapters as
  `https://mugiwarasoficial.com/manga/<slug>/capitulo-<n>/?style=list`. These works are returned unrecognized,
  with their chapters unmatched, for manual search in the application. Upstream bumped `versionId` to 2 when it
  moved the source to the Aurora site (`f49d9ab1f9`), the new chapter IDs are opaque site IDs unrelated to the Madara
  chapter slugs, the new work address needs a type the old URL lacks, and nothing at the pinned revision shows that
  a WordPress work slug equals the new site's slug for the same work. Converting them would be a guess.

Fixtures are synthetic pages based on the pinned platform (see `fixtures/README.md`). Real-site smoke evidence is
recorded separately.
