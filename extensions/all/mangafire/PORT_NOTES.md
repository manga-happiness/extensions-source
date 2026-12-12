# MangaFire port notes

Reference: Keiyoushi `src/all/mangafire` at
`755aba3059995425eeab7353ea83990c944e5032` (extension version code 42), under
Apache-2.0: `MangaFire.kt`, `Dto.kt`, `Filters.kt`, `VrfSigner.kt` and
`ChallengeSolverInterceptor.kt`. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

Like upstream, the workspace yields one source per language (`en`, `es`,
`es-419`, `fr`, `ja`, `pt`, `pt-BR`), all on `https://mangafire.to`, published
together in one package and keyed by stable textual IDs (`en.mangafire` …
`pt-br.mangafire`). The API language code follows upstream: `es-419` is `es-la`
and `pt-BR` is `pt-br`. `nsfw` follows the upstream `ContentWarning.MIXED`.

The port preserves the JSON API of the pinned revision: popular (`views_30d`)
and latest (`chapter_updated_at`) lists of 50 per page with the preferred content
ratings, search with keyword, author/artist lookup through `/api/tags` (an
access-ordered cache of 20 names; an unknown author is an empty page, as
upstream), every filter of `Filters.kt` (the tri-state genres become include and
exclude multi-selects, a genre in both counts as included), details (posters
large > medium > small, type, genres, demographics and themes as genres, status,
alternative titles, description), chapter lists of 200 per page fetched in full,
the volume display preference (volumes of the source language only, falling back
to chapters when none is in that language), duplicate merging with the official
preference (a chapter is official when its `type` is exactly `official`), and
chapter or volume pages. Chapters follow `Dto.kt`: the number is always the
site's `number`, the name is `Ch. {number}` followed by ` - {name}` when the
site has one, the scanlator is the chapter `type` only when present, and the
upload date (ISO UTC) only when `createdAt` exists; volumes are `Vol. {number}`
plus their name, without a scanlator. Requests to `mangafire.to` are limited to
two per second through the shared context quotas (`hosts` scoped to the site
host, like `rateLimit(2) { it.host == baseUrlHost }`); image CDN requests are not
throttled.

Description: upstream builds Markdown with `MarkdownDescription` (rating stars,
year, synopsis, alternative names, links). The SDK description is plain text,
so the port keeps the same order without Markdown: a first block with
`Rating: {score}/10 ({votes} votes)` (score rounded half-up to two decimals,
only when `ratingCount` is above zero, as upstream) and `Year: {year}` on their
own lines, then the synopsis paragraphs, then `Links:` with one `- {site}: {url}`
line per known key of the `links` object (`mal` MyAnimeList, `al` AniList, `mu`
MangaUpdates, `md` MangaDex, `mb` MangaBaka, in the API's order; unknown keys and
blank URLs are dropped). Stars are not reproduced, since they repeat the score.
Alternative titles go to the SDK `alternateTitles` (trimmed, without blanks and
repeats) instead of the description, so they are not duplicated. `links` is an
empty array when a title has none (upstream #21439): any value other than an
object adds no links, and malformed optional extras (year, rating, alternative
titles, links) are ignored rather than failing the details.

VRF: `VrfSigner.kt` is ported as pure TypeScript (`src/vrf.ts`, no Node
built-ins): the path without `/api` and the decoded query sorted by key, with
`[]` keys indexed per key, go through the three table/key/IV substitution stages
and unpadded URL-safe base64. The source builds every `/api/` URL with its sorted
query and `vrf` before handing it to the SDK transport, instead of an OkHttp
interceptor. Tests compare it with a Buffer transcription of the Kotlin and with
vectors computed offline from a third transcription.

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
injected script in a WebView; the SDK gives sources no script execution, and
automatic captcha solving is out of scope), the replay of the WebView's
`sec-ch-ua` client hints (the runtime owns the browser identity and headers),
the deep link `getMangaByUrl` and related-manga search (no SDK counterpart). The
content rating preference is one switch per rating (the SDK has no multi-select
preference); with none on, every rating is shown, as upstream. A chapter
without pages is an `INVALID_RESPONSE` error instead of an empty list.

References: works use the `hid` as ID and keep `hid`/`slug` in metadata; chapters
use the API chapter ID, volumes `volume-{id}`, and keep the number upstream
writes in its chapter URL (`urlNumber`).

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
it) and in the pinned `/title/{hid}[-{slug}]` form; chapters as
`{work}/{id}-chapter-{number}-{lang}` of the same work and this source's API
language, and volumes as `{work}/volume/{id}`. Anything else is unmatched. Back
to upstream, a work is `/title/{hid}-{slug}` when the reference keeps the slug,
else `/title/{hid}`; a chapter needs its `urlNumber`, otherwise its URL is
`null` rather than approximate.
