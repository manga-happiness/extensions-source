# Asura Scans port notes

Reference: Keiyoushi `src/en/asurascans` at
`8ca05b73ada878e8619bd9ed342171bffda107f4`, under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

Upstream identity:

- `en.asurascans`: `upstream.sourceId` `6247824327199706550`, the first 8 MD5 bytes of `asura scans/en/1`, sign bit cleared (MD5 d6b4bb1f89c84db65c118bd8529043fc).

Upstream URL samples from a Komikku backup: works `/series/<series slug>` and chapters
`/series/<series slug>/chapter/<number>`. `upstreamIdentity` is `offline`
(`urlTemplateIdentity`): the work ID is the stable series slug and the chapter ID the
chapter number, exactly as upstream builds them in `MangaDto.toSManga`, `MangaUrlDto.apply`
and `ChapterDto.toSChapter`. The site's random slug suffix (`<slug>-<8 characters>`) is
never part of an upstream URL, so the conversion neither adds nor strips it; a converted
work carries no random slug and the next details read finds it through the redirect below.
Any other form (absolute URLs, `/comics/…`, the legacy `/manga/…`, a chapter of another
work) returns `manga: null` / `unmatched`.

## Port

- Search, popular and latest use `GET https://api.asurascans.com/api/series` with
  `offset`/`limit=20`, `search`, and the upstream filters in upstream order: sort and order,
  status, type, genres (comma separated), creator (`artist` or `author`) and
  `min_chapters`. Popular and latest are the `popular`/`latest` sorts, descending.
  `meta.has_more` drives the next page; a missing `meta` is `INVALID_RESPONSE`.
- Genres (`availableGenres` Astro prop of `/browse`) and creators (`/api/creators`) are
  dynamic filters, cached for five minutes; a failed load propagates its typed error.
- Details and chapters come from the Astro island props of
  `https://asurascans.com/comics/<random slug>` (`title`+`description`, `publicUrl`,
  `chapters`), unwrapped like upstream `unwrapAstro`. A failed request is retried once
  without the random suffix, which the site redirects to the current one. The work ID is
  `seriesSlug`; `metadata.slug` and `url` keep the current random slug, and each chapter
  keeps it in `metadata.mangaSlug` (upstream `memo`). Chapter IDs are the chapter numbers
  with upstream's `Float.toString().removeSuffix(".0")` text. The description starts
  with the rank, rating and bookmarks, which upstream moved to fields the SDK does not have,
  followed by the site's paragraphs as plain text; a paragraph the site closes without
  opening is still read. Alternative titles are `alternateTitles`, not part of the
  description. The SDK has no dropped status, original language or content access either:
  dropped works stay cancelled and locked chapters keep the lock in their name.
- Preference `hidePremiumChapters` (upstream `pref_hide_premium_chapters`, default on)
  hides premium chapters and those still in early access by the injected clock; when it is
  off they are listed with the upstream lock marker.
- Pages come from the `pages` Astro prop of the reader page and images are streamed with
  `fetchImage` (site referer); challenge HTML is never accepted as an image.
- Rate limit: upstream `rateLimit(2, 2.seconds)` on every request except paths containing
  `/covers/`; the port uses the shared context quota at one request per second and sends
  `/covers/` requests outside it.

## Not ported

- Scrambled tile pages: upstream decodes the image, reorders the `tiles` grid with Android
  `Bitmap`/`Canvas` and re-encodes WebP in an interceptor. The SDK has no image decoder or
  encoder and sources may not bundle one, so a chapter with tiled pages fails with
  `UNSUPPORTED_CAPABILITY` (`details.capability: scrambledImages`) instead of serving
  scrambled images.
- Subscriber page API: when the reader page has no pages, upstream reads the
  `access_token` cookie from its CookieJar and calls `/api/series/<slug>/chapters/<n>` with
  `Authorization: Bearer` and `X-Page-Token`. Sources cannot read session cookies, so such a
  chapter fails with `UNSUPPORTED_CAPABILITY` (`details.capability: premiumChapters`)
  instead of upstream's empty page list.
- Related works (`fetchRelatedMangaList`) and deep links (`getMangaByUrl` for `/comics/…`):
  the SDK has no such operations.
- Upstream's one-time cleanup of old preference keys and its legacy `slug_map_v2`
  preference: they only migrate Android preferences of older extension versions.
- Deviation: the creator filter lists artists then authors; upstream listed the artists
  twice while sending authors for the second half. Its first choice, blank upstream, is
  named "All" like the other filters.
