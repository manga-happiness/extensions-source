# TopManhua.net port notes

Reference: Keiyoushi `src/en/topmanhuanet` and `lib-multisrc/madara` at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

## Port

The source is the madara platform (`platforms/wordpress/madara/v1`, a port of `lib-multisrc/madara`) configured with the only
override of `TopManhuaNet.kt`: `chapterMode = ChapterMode.MangaAjax`, so chapters come from
`POST /manga/<slug>/ajax/chapters/`. Everything else is the platform's default behaviour: popular, latest and
search through `madara_load_more`, the platform filters with genres loaded from `/manga/`, the default details
selectors, English chapter dates (`MMMM d, yyyy` and relative dates), the list reader and image acquisition with
the chapter as `Referer`. The upstream configures no rate limit, so none is added. The platform's deliberate
differences (slug identities, no view counter, no related works or deep links) are listed in its
`PORT_NOTES.md`.

Capabilities: popular, latest updates, filters (dynamic genres), image URL resolution and offline upstream
identity.

Upstream identity:

- `en.topmanhuanet`: `upstream.sourceId` `6421630287504544593`, the first 8 MD5 bytes of `topmanhua.net/en/1`, sign bit cleared (MD5 591e36b925991351d6dbb5d70284879e).

Offline conversion (`platforms/wordpress/madara/v1` `madaraIdentity`): works `/manga/<slug>/` become the slug; chapters
`https://topmanhua.net/manga/<slug>/<chapter>/?style=list` (the backup form) and bare chapter slugs of the same
work become the chapter slug. Numeric post IDs, other hosts and chapters of another work stay unrecognized (or
keep their number). Exports use `/manga/<slug>/` and the bare chapter slug of the pinned revision.

Fixtures in `fixtures/` are synthetic; see `fixtures/README.md`.
