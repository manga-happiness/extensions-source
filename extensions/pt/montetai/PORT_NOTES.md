# Monte Tai port notes

Reference: Keiyoushi `src/pt/montetai` at `ef952a64df831c33c29c276d9c283b4cd7633ce1` and `lib-multisrc/madara` at
`755aba3059995425eeab7353ea83990c944e5032` (the platform it bundles), under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

## Port

The source is the madara platform (`platforms/wordpress/madara/v1`, a port of `lib-multisrc/madara`) configured with the overrides
of `MonteTai.kt`: chapter dates `dd/MM/yyyy`, pages of 16 works, `rateLimit(3, 1.seconds)`, the `mtx-*` details
selectors (cover, author, artist, genres, synopsis and status) and its own `fetchChapters`. The chapter loader
reads the nonce of `#mt-header-js-js-extra` from the work page and posts `mt_get_summary_chapters` with the post
ID to `admin-ajax.php`; the JSON rows of `MonteTaiDto.kt` (`url`, `title`, `meta`) become chapters that keep their
own path, as upstream `getChapterUrl` (`baseUrl` + path). A missing nonce or post ID, malformed JSON or a chapter
URL outside the site is `INVALID_RESPONSE` instead of a crash. Everything else is the platform's default behaviour;
its deliberate differences are listed in its `PORT_NOTES.md`.

Capabilities: popular, latest updates, filters (dynamic genres), image URL resolution and offline upstream
identity.

Upstream identity:

- `pt.montetai`: `upstream.sourceId` `7427054289018024291`, the first 8 MD5 bytes of `monte tai/pt-BR/1`, sign bit cleared (MD5 e71232869075f1636f242eb8aad02e3b).

Offline conversion (`platforms/wordpress/madara/v1` `madaraIdentity`): works `/manga/<slug>/` become the slug; chapter paths
`/manga/<slug>/<chapter>/` (the upstream `encodedPath` form) of the same work become the chapter slug. Numeric
post IDs, other hosts and chapters of another work stay unrecognized (or keep their number). Exports use
`/manga/<slug>/` and `/manga/<slug>/<chapter>/`.

Fixtures in `fixtures/` are synthetic; see `fixtures/README.md`.
