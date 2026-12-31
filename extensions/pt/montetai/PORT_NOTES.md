# Monte Tai port notes

Reference: Keiyoushi `src/pt/montetai` at `8ca05b73ada878e8619bd9ed342171bffda107f4`, under Apache-2.0. The TypeScript
files identify their origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md and exact
license terms.

## Theme change

Version 1.0 bundled the madara platform (`lib-multisrc/madara`), with the `mtx-*` details selectors and the
`mt_get_summary_chapters` AJAX list of the site's Madara theme. The site then moved to a theme of its own, and upstream
left Madara in `1be2d08be1` ("Monte Tai: move off Madara to the site's new theme"). Version 1.1 follows it as a
standalone source on the public SDK and no longer depends on `platform-wordpress-madara-v1`.

## Port

- Requests: `rateLimit(3, 1.seconds)` of `MonteTai.kt` covers every request, images included; pages are requested
  as documents.
- Catalog: `/obras/` with `mt_sort` (`views` for popular, `latest` for latest updates), the search text in `s` and
  `mt_page`. Cards are `article.mtv-card`: the work slug comes from the card link `/obra/<slug>/`, the title from `h3`,
  the status from `p` and the cover from its `img`. A next page exists when the pagination has a link right after its
  page label (upstream `.mtv-pagination span + a`, checked by hand: the SDK selectors have no sibling combinator).
- Filters: dynamic, one select per `select` of `form.mtv-filters` on `/obras/` (its `name` as the parameter, the
  label's own text as the name, its options), cached in memory for an hour. A search with filters adds every select
  whose value is not empty, as upstream; a search without filters sends only the text.
- Details: `/obra/<slug>/`, from the slug in metadata, the work address (`/obra/<slug>/` or the legacy
  `/manga/<slug>/`) or the ID. Title `#mtv-work-title`, cover `img.mtv-work-cover`, status
  `.mtv-work-copy .mtv-status` (upstream `toStatus`) and the description as the plain text of
  `.mtv-work-synopsis-copy`; upstream's Markdown rating line is not ported. The work metadata is `{ slug, postId }`,
  the post ID read from `/media/<post id>/` in the cover (upstream `POST_ID_REGEX`), kept from the stored work when the
  cover has none; a work without a cover is listed and opened by its slug alone. A slug the site now redirects to another slug is an `IDENTITY_CONFLICT`.
- Chapters: `a.mtv-chapter` of every page of the work, the page count read from the last number of
  `#mtv-chapters .mtv-pagination span` and pages 2 onwards from `?mt_chapter_page=<n>`, one after the other under the
  rate limit (upstream reads them in parallel). The chapter ID is its slug, its address `/obra/<slug>/<chapter>/`, its
  name the own text of `.mtv-chapter-title` (without the "Novo" badge) and its date the `datetime` of `time`. A chapter
  listed on two pages keeps its first copy.
- Pages: the `src` of `.mtv-reader-pages img` on `/obra/<slug>/<chapter>/`, built from the chapter's work and ID
  whatever path it was stored with.
- Errors: a page without its container (catalog form, work title, chapter section, reader), a card or chapter without
  its link or title, a chapter of another work, an empty chapter list or reader and an image without `src` are
  `INVALID_RESPONSE`, never an empty success; HTTP failures are `HTTP_ERROR`, and the SDK reports challenges. Images are
  validated by the SDK `readImageResponse`, which rejects challenge HTML.
- Image types: the CDN answers many images as `application/octet-stream`, which upstream ignores because it decodes
  whatever bytes arrive. A generic content type takes the image type of the file signature (JPEG, PNG, GIF, WebP,
  AVIF); other bytes stay `INVALID_IMAGE`.

Capabilities: popular, latest updates, filters (dynamic), image URL resolution and the online upstream identity.

## ID compatibility

The local IDs did not change: works are still their slug and chapters their chapter slug, and the work metadata
keeps `postId` as version 1.0 did, so installed works, library links, read state and downloads keep working without a
migration. Works stored with `/manga/<slug>/` addresses and chapters with `/manga/<slug>/<chapter>/` addresses are read
from their `/obra/` addresses; the next update stores the new ones.

## Upstream identity

- `pt.montetai`: `upstream.sourceId` `7427054289018024291`, the first 8 MD5 bytes of `monte tai/pt-BR/1`, sign bit cleared (MD5 e71232869075f1636f242eb8aad02e3b).

The identity is `online`. Upstream stores a work as its numeric post ID since the redesign, as `/obra/<slug>/` when it
has no cover to read the ID from, or as `/manga/<slug>/` from the Madara theme, and keeps `/manga/<slug>/<chapter>/` chapter paths. A `/manga/<slug>/` (or `/obra/<slug>/`)
work converts without a request; a post ID asks the site for `?p=<id>` and reads the slug from the work page it
redirects to (a post the site does not know, answered with 404 or not redirected to a work, stays unrecognized, and
other failures are typed errors). Chapters convert from `/manga/<slug>/<chapter>/` or `/obra/<slug>/<chapter>/` of the
same work; others keep their number or stay unmatched. `toUpstream` exports the post ID when the work metadata has it,
else `/obra/<slug>/`, and chapters as `/manga/<slug>/<chapter>/`.

Fixtures in `fixtures/` are synthetic; see `fixtures/README.md`.
