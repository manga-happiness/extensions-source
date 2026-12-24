# MangaFire port notes

Reference: Keiyoushi `src/all/mangafire` at
`3b0a5e269ddf1284eaf99422f3100951f0aeb9fa` (extension version code 44), under
Apache-2.0: `MangaFire.kt`, `Dto.kt`, `Filters.kt`, `VrfSigner.kt` and
`ChallengeSolverInterceptor.kt`. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms. Version 1.1.0 follows that revision after the site
replaced its `/api/` routes (they answer 404) with `/api/v2/`; version 1.2.0 reads
the site's current keys, as upstream does from that revision.

Like upstream, the workspace yields one source per language (`en`, `es`,
`es-419`, `fr`, `ja`, `pt`, `pt-BR`), all on `https://mangafire.to`, published
together in one package and keyed by stable textual IDs (`en.mangafire` …
`pt-br.mangafire`). The API language code follows upstream: `es-419` is `es-la`
and `pt-BR` is `pt-br`. `nsfw` follows the upstream `ContentWarning.MIXED`.

The port preserves the JSON API of the pinned revision: popular (`views_30d`)
and latest (`chapter_updated_at`) lists of 50 per page with the preferred content
ratings (`content_ratings[]`), search with keyword, author/artist lookup through
`/api/v2/tags` (an access-ordered cache of 20 names; the first author or artist
tag is searched as `authors[]` or `artists[]` by its type; an unknown name is an
empty page, as upstream), every filter of `Filters.kt` (the tri-state genres
become include and exclude multi-selects, a genre in both counts as included),
details (posters large > medium > small, type, genres, demographics, themes and
formats as genres, status, alternative titles, description), chapter and volume lists of
200 per page in the source language fetched in full (`with_total`), the volume
display preference (falling back to chapters when the language has no volume; a
volume's `poster_url` is its `thumbnailUrl`),
duplicate merging with the official preference (a chapter is official when its
`type` is exactly `official`), and chapter or volume pages. Chapters follow
`Dto.kt`: the number is always the site's `number`, the name is `Ch. {number}`
followed by ` - {name}` when the site has one, the scanlator is the chapter `type`
only when present, and the upload date (ISO UTC) only when `created_at` exists;
volumes are `Vol. {number}` plus their name, without a scanlator. Requests to
`mangafire.to` are limited to two per second through the shared context quotas
(`hosts` scoped to the site host, like `rateLimit(2) { it.host == baseUrlHost }`);
image CDN requests are not throttled.

Description: upstream builds Markdown with `MarkdownDescription` (rating stars,
year, synopsis, alternative names, links). The SDK description is plain text,
so the port keeps the same order without Markdown: a first block with
`Rating: {average}/10 ({count} votes)` (rounded half-up to two decimals, only
when `rating.count` is above zero, as upstream) and `Year: {year}` on their own
lines, then the synopsis paragraphs, then `Links:` with one `- {name}: {url}`
line per entry of the `links` list, in API order (entries without a name or an
address are dropped). Stars are not reproduced, since they repeat the score.
Alternative titles go to the SDK `alternateTitles` (trimmed, without blanks and
repeats) instead of the description, so they are not duplicated. Malformed
optional extras (year, rating, alternative titles, links) are ignored rather
than failing the details. The upstream content rating and tracker IDs read from
the links have no SDK field and are not mapped.

Filters: upstream fetches the genre, theme and demographic options from
`/api/v2/filter-options` (`supportsFilterFetching`). The port keeps a static
copy of that response instead (capability `dynamicFilters: false`), so a search
never costs an extra request and saved filters keep resolving; the copy must be
refreshed when the site changes its options. Upstream's `Filter.Sort` arrow
becomes one choice per field and direction (`{field}:desc`, `{field}:asc`), the
default is "Best match" descending, and rank keeps upstream's inversion (its
descending choice sends `order[rank]=asc`, rank 1 first).

VRF: `VrfSigner.kt` is ported with the platform Web Crypto (`src/vrf.ts`, no
Node built-ins): every `/api/` URL gets `vrf=utl.{period}.{mac}`, where the
period is the number of 10-minute periods since the epoch in base 36 (in the site's
time, signed again for each attempt) and the MAC the first 16 URL-safe
base64 characters of HMAC-SHA256 over `{period}\n{path}?{query}`, the path and
query exactly as sent (OkHttp's `addQueryParameter` encoding, in insertion
order). A response marked `x-enc: 1` is a 12-byte IV followed by AES-GCM over
raw deflate; the source decrypts it with Web Crypto and inflates it with
`DecompressionStream('deflate-raw')` before parsing, within 8 MiB encrypted and
32 MiB inflated, and fails with `UNSUPPORTED_CAPABILITY` when the platform lacks
either. Other responses pass unchanged, as upstream. Tests compare the signature
with a Node `crypto` transcription and decrypt bodies encrypted the same way.

Site time: the site refuses requests signed with a time more than one period off its
own. As upstream, the `Date` of the home page read for the keys corrects the host's
clock (`src/site-clock.ts`). The offset is kept against the injected clock, so the
`Date` of every 403 corrects it again, in case the host's clock changed meanwhile; the
refused request itself is not repeated for that. Without a usable `Date` the clock
stays as it is.

Formats as genres, volume covers and the site time follow the later upstream
`a8f1fea0d8e43c73ad87c4cd2bb986a464fd162c` (version code 45). Its other new details
(followers, reading mode, original language, the upcoming status, the volume of a
chapter) have no SDK field and are not mapped.

Site keys: the site changes its signing and response keys with each rebuild (at
least daily) and answers `403 {"code":"key_retired"}` to requests signed with old
ones. As upstream, the source reads the current keys before its first API request:
it finds the address of the site's `polyfill-*.js` module in the home page, then an
automatic browser task of the SDK (`context.browser.run`, capability
`browserAutomation`, which needs SDK 1.2.0) opens `/robots.txt` of the site and
evaluates the upstream page script there. The script hooks
`SubtleCrypto.prototype.importKey`, imports the module and asks its signing function
for one URL, which yields the `vrf` prefix, the HMAC key and the AES-GCM key. No
person, verification or remote desktop is involved, and cookies the site sets in the
task never reach the session. The keys stay in memory for the source instance; a
`key_retired` answer reads them again once (unless another request already did) and
repeats the request once, and a second `key_retired` is an `HTTP_ERROR`. Keys that
are not a short alphanumeric prefix and two 64-digit hex keys are an
`INVALID_RESPONSE`. On a host without automatic browser tasks the source signs with
the keys of revision `8f3b1eaca08074f3f7d10cc036d6a4339461ee6f` and reports
`key_retired` as the non-retryable `UNSUPPORTED_CAPABILITY` (`reason:
"key_retired"`); other 403 bodies stay `HTTP_ERROR`.

Challenge: a 403 whose JSON body is `{"error":"captcha_required"}` is the
MangaFire shape-selecting captcha. The source asks the SDK browser verification
(`context.browser.resolve`, capability `browserVerification`) for the work page
(or the site home), and a person solves it in the runtime's managed browser. The
collector waits until the site's own `/api/` calls answer 2xx (observed through
`BrowserPage.observeResponses`), the runtime synchronizes the browser cookies
into the shared session, and the source retries the request once. Concurrent
requests share one verification, like the upstream write lock. Without a browser
capability, or if the captcha persists after verification, the operation fails
with `INTERVENTION_REQUIRED` (never a loop, never the challenge body as a
result or image); a verification that never passes ends with
`INTERVENTION_EXPIRED` after two minutes. Cloudflare challenges stay with the SDK
transport and recovery.

Not ported, deliberately: the `solve_captcha` preference and its automatic
solver (`assets/solver.html` loads OpenCV.js from a third-party host and runs
injected script in a WebView to solve a captcha meant for people, and
automatic captcha solving is out of scope), the replay of the WebView's
`sec-ch-ua` client hints (the runtime owns the browser identity and headers),
the deep link `getMangaByUrl` and related works (`getRelatedMangaList` through
`/api/v2/titles/{hid}/recommendations`; no SDK counterpart). The
content rating preference is one switch per rating (the SDK has no multi-select
preference); with none on, every rating is shown, as upstream. A chapter
without pages is an `INVALID_RESPONSE` error instead of an empty list.

References: works use the API title ID (`hid`, unchanged by the v2 API) as ID
and keep `hid`/`slug` in metadata; chapters use the API chapter ID, volumes
`volume-{id}`, both textual (letters and digits) with `api: "v2"` in metadata,
and the reader page `{work}/chapter/{id}` or `{work}/volume/{id}` as URL. The v2
API replaced the numeric chapter and volume IDs of earlier versions, which now
answer 404: a page list for a reference without `api: "v2"` fails with
`INVALID_ARGUMENT` asking to refresh the work, as upstream's "Refresh manga".
Refreshing a library work lists every chapter under its new ID; the application
pairs each with the vanished chapter of the same number as a repost, so keys,
read state and downloads carry over and nothing is discovered again.

Upstream identity:

- `en.mangafire`: `upstream.sourceId` `6084907896154116083`, the first 8 MD5 bytes of `mangafire/en/1`, sign bit cleared (MD5 5471ef7e093c4ff3329d666081e31056).
- `es.mangafire`: `upstream.sourceId` `8098539940032331958`, the first 8 MD5 bytes of `mangafire/es/1`, sign bit cleared (MD5 f063cb2ae4f0c0b69e34189bf886af21).
- `es-419.mangafire`: `upstream.sourceId` `3849324770075062403`, the first 8 MD5 bytes of `mangafire/es-419/1`, sign bit cleared (MD5 b56b8c7bd96fb0832057fb4f8a439b05).
- `fr.mangafire`: `upstream.sourceId` `6228021941803932286`, the first 8 MD5 bytes of `mangafire/fr/1`, sign bit cleared (MD5 566e60f5668fda7eb7dbcb1f4538fe44).
- `ja.mangafire`: `upstream.sourceId` `524110931382140732`, the first 8 MD5 bytes of `mangafire/ja/1`, sign bit cleared (MD5 8746041d7fee7f3c8d46897060dc7532).
- `pt.mangafire`: `upstream.sourceId` `758400875161895515`, the first 8 MD5 bytes of `mangafire/pt/1`, sign bit cleared (MD5 8a866193e95ec25beaed27c28f52571f).
- `pt-br.mangafire`: `upstream.sourceId` `7842137233968841729`, the first 8 MD5 bytes of `mangafire/pt-BR/1`, sign bit cleared (MD5 6cd4de43ce93c401da2cccbeaa04469d).

Conversion (`upstreamIdentity: 'offline'`): works are recognised in the older
`/manga/{slug}.{hid}` form that backups keep (the pinned `getHid` still reads
it) and in the pinned `/title/{hid}[-{slug}]` form; chapters as their bare API ID
and volumes as `volume/{id}`, the URLs upstream stores at the pinned revision.
Chapter URLs of earlier revisions (`{work}/{numeric id}-chapter-{number}-{lang}`,
`{work}/volume/{numeric id}`) name IDs the site no longer serves, so they stay
unmatched, as does anything else. Back to upstream, a work is
`/title/{hid}-{slug}` when the reference keeps the slug, else `/title/{hid}`; a
chapter is its ID and a volume `volume/{id}`, and a reference of an earlier API
generation gets `null` rather than an approximate URL.
