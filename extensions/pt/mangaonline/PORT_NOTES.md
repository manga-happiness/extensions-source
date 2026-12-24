# Manga Online port notes

Reference: Keiyoushi `src/pt/mangaonline` at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

Upstream identity:

- `pt.mangaonline`: `upstream.sourceId` `2253598980094211710`, the first 8 MD5 bytes of `manga online/pt-BR/3`, sign bit cleared (MD5 9f46645512b2b67e18a294ebcc87bdd3).
- Accepted earlier IDs: `3930085636692943299`, `7203957529449460928`.

## Port

The port follows `MangaOnline.kt` (versionId 3, WordPress site
`https://mangaonline.love`) with the SDK HTML helpers:

- Rate limit as upstream: three requests per second, except paths under
  `/wp-content/` (static images), which bypass it.
- Popular and latest are `/manga/[page/N/]?ordem=popular|recentes`; search is
  `/[page/N/]?s=<text>`. Cards are `article.home-manga-card, .manga-card`, the
  first link containing `/manga/`, the `h3` title and the cover without its
  `-WxH` size suffix. The next page exists when `a.next.page-numbers` does.
  The upstream has no filters; the port rejects any filter with `INVALID_FILTER`.
- Details and chapters come from the same work page `/manga/<slug>/`: own text
  of `h1.manga-title`, cover, synopsis paragraphs, `.manga-tag` genres without
  numeric terms and the "Status" meta value. Chapters keep page order.
- Chapter dates port `parseDate`: the grid day without a year ("26 DE OUT.")
  placed within six months of the list's relative date ("há 2 semanas") in
  America/Sao_Paulo (UTC-03:00), computed from the injected clock. A chapter
  without a grid day, or with an impossible day, has no date. The chapter
  number is read from the name ("Capítulo 11,5" is `11.5`) when present.
- Pages are the `img.chapter-image` sources of `/capitulo/<slug>/`; none is
  `INVALID_RESPONSE`. Images go through the SDK `fetchImage`.
- Page images and covers are requested without a `Referer`. Since 2026-12-24
  the site, now on `mangaonline.dog`, was seen to answer 403 to images whose
  `Referer` is another site, its previous `mangaonline.love` included; it serves
  them with its current domain or with none. Without one, an image address kept
  from the previous domain also works after its redirect.

Identities: the work ID is the `/manga/<slug>/` slug and the chapter ID the
`/capitulo/<slug>/` slug; a chapter link in another form is
`INVALID_RESPONSE`.
As upstream `setUrlWithoutDomain`, list and chapter links are read by path
whatever their host: the site redirects `mangaonline.love` to its current
domain, whose links carry the new host, while requests keep the upstream base
URL. Typed failures: `HTTP_ERROR`, `CHALLENGE`,
`INVALID_RESPONSE`, `INVALID_ARGUMENT`.

Not ported: Mihon-only deep links (`getMangasByUrl` for `/manga/`,
`/capitulo/` and `/genre/` links).

## Backup URL conversion and earlier versions

The SDK does not say which accepted ID a backup work came from, so the
offline `upstreamIdentity` tells the versions apart by URL form:

- versionId 3 (`2253598980094211710`): works `/manga/<slug>/` and chapters
  `/capitulo/<slug>/`, relative or on `mangaonline.love`, map to the slugs.
- versionId 1 (`3930085636692943299`) covers two upstream sites. The 2024
  `mangaonline.biz` source (removed in 2025-11) used `/manga/<slug>/` and
  `/capitulo/<slug>/` paths; the Madara source (2025-12 to 2026-08, revisions
  433e754107 to 4027be0653: `mangaonline.app`, `mangasonline.blog`,
  `mangaonline.red`, `mangaonline.blue`) used `/manga/<slug>/` and absolute
  chapter URLs `/manga/<slug>/<chapter slug>/`. Works map by slug because
  the work path is the same as the current one; the backend confirms each
  candidate against the current details and chapter list. Madara chapters
  have no counterpart ID on the WordPress site, so they map by the backup's
  chapter number, or by the number of an unambiguous `capitulo-<n>` /
  `capitulo-<n>-pt-br` slug; anything else (for example `capitulo-310-5`,
  which may be 310.5 or another numbering) is unmatched rather than guessed.
  A Madara chapter of another work is unmatched.
- versionId 2 (`7203957529449460928`, `mangaonline.green`, 2026-08 to
  2026-11): the upstream code builds its URLs from the site's own links and
  the pinned history holds no sample of them, and the versionId 3 bump says
  its entries cannot be opened on the new site. Absolute `mangaonline.green`
  URLs are therefore returned unrecognized; a relative URL cannot be told
  apart from the forms above and follows their rules.

Exports always use the current form (`/manga/<slug>/`, `/capitulo/<slug>/`).

Fixtures are synthetic pages carrying only the selectors the pinned code
reads; real-site smoke evidence is recorded separately.
