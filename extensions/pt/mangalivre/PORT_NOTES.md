# ToonLivre port notes

Reference: Keiyoushi `src/pt/mangalivre`, configured as ToonLivre, at
`8ca05b73ada878e8619bd9ed342171bffda107f4`, under Apache-2.0 (first ported at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, then moved to
`755aba3059995425eeab7353ea83990c944e5032`). Upstream source ID
`2834885536325274328` remains text and is unchanged. The reader collector and
page validation keep code adapted from the earlier revision's Android
Activity/WebView, on the shared TypeScript SDK browser capability, with
file-level modification notes.

Preserved behavior includes 24-item search pages, the sort and checkbox filters,
popular/latest, Accept-Language, alternative-title preference, details,
canonical-title reader slug, opaque manga/chapter IDs and the direct access POST.

The access POST includes the source `Origin` and chapter `Referer`, matching the
published reader (upstream `Fetch.XHR.from(chapterUrl)`). Without `Origin`, the
observed server returned 404; with it, the expected 403 verification response
was reached. A JSON refusal with `requiresTurnstile: true` means the reader must
pass verification, as upstream reads it since
`5b8bd40827ccab3d241b9b44e65a56e4de433a87`. A refusal that makes readers wait
(below) opens no verification. Any other refusal, such as a chapter for registered users, is an HTTP error with the
site's message, because a person passing the verification would not solve it.

## Update to `755aba3059995425eeab7353ea83990c944e5032`

Upstream restored the source (#21338) after removing it (#21283), replaced the
reader WebView with Cloudflare Turnstile and added filters. Mapped as follows:

- Reader access. Upstream posts `{mangaId, chapterId, turnstileToken}`: first
  without a token, again under a mutex, then with a token from
  `getTurnstileToken(chapterUrl, siteKey, action = "reader-chapter")`, a helper
  that loads its own page with the Turnstile widget into a WebView. The SDK
  `BrowserPage` can only navigate, observe resources and responses and list
  image URLs; it cannot inject a widget page or read a token back, and no other
  SDK capability solves Turnstile. Inventing one is out of scope, so the port
  keeps its browser collector: it opens the real chapter page, the site's own
  reader passes Turnstile and posts the access request with the token, and the
  collector takes that authorized response (any request carrying the same
  manga and chapter IDs, with or without a token). The direct POST body stays
  `{mangaId, chapterId}`: upstream's `null` token is dropped by the app's JSON
  settings (`explicitNulls = false`), so the wire request is the same. The
  unconditional second POST is not ported; the shared intervention already
  serializes concurrent readers, and no retry loop is started.
- Catalog. Upstream's one sort over popular, release, updated, rating and title
  stays the two selects `sortBy` and `sortOrder` that earlier versions
  published, so kept search criteria still apply; the multi-selects `type`, `status`, `year` (this UTC year
  and the ten before, from the injected clock) and `genres`, each sent as one
  repeated parameter per selected value. Genres are fetched from
  `/api/mangas?lite=1&includeRecentChapters=0`, flattened, deduplicated and
  sorted, and kept for five minutes; searches accept any nonempty genre so they
  never fetch the list. Latest is `updated` descending, as upstream's sort
  index 2.
- Details. Genres are the type followed by the genres, without repeats; status
  adds hiatus and cancelled. The description follows upstream's builder: the
  rating out of 5 with the vote count (left out when there are no votes), type
  and release year, a separator, the synopsis and the alternative titles (the
  alternative and original titles minus the one shown, also in
  `alternateTitles`). The application shows descriptions as plain text, so the
  port does not apply upstream's Markdown escaping or bold label, and an empty
  result leaves the description out instead of sending an empty text.
- Chapters already carried the textual number; the server's canonical chapter
  number interprets it, as upstream's numeric `chapterNumber`.
- Not ported: `getMangaByUrl` (deep links for `/read/<slug>/…`,
  `/manga/…/<slug>` and `/<slug>`); the application has no deep-link entry, and
  those site URLs are not backup URLs, so the offline identity is unchanged.
- Accept-Language stays the fixed `pt-BR,en-US;q=0.9,en;q=0.8`. Upstream builds
  it from the device locales and adds Portuguese because the site redirects
  requests without it; a server has no reader device, and the fixed value is
  what a Brazilian Portuguese device sends.
- Upstream now uses the access page list as it comes; the port keeps its
  CDN/chapter validation and ordering of the earlier revision.

## Update to `8ca05b73ada878e8619bd9ed342171bffda107f4`

- A chapter with a `label` carries it after its number in the name, as upstream.
- Upstream moved the reader to an interceptor that downloads the whole chapter to a
  disk cache, reads page handles from `/api/<token>` and asks for a check only on
  `requiresTurnstile`. The port already follows those site rules (below) and
  streams each image on demand, so there is no cache to port; `startPage`, which
  upstream uses to resume that download, is not sent.
- Upstream marks the extension as mixed content (`ContentWarning.MIXED`) and reads
  `adultOnly` per work, because the site now also has adult works. The SDK has no
  per-work rating, so the manifest marks the whole source with `nsfw: true`.
- The view count, rating and year fields have no SDK counterpart; the rating and
  the year stay in the description.

## Reader check without a person

Since SDK 1.3.0 the source also offers an automatic way through the reader check
(`src/reader-check.ts`), used by hosts with a trawl for the checks of a site and
ignored by any other host, where a person solves it as before. It is original code
based on the site's published frontend; no Keiyoushi code is used.

- One browser does the whole action, with the cookies of the source's session. It opens
  the page of the work, clicks the link of the chapter and lets the site's own reader ask
  for it. When the answer asks for the Turnstile, the host passes it in that page and the
  reader asks again by itself. The source never sees the token: the site binds it to the
  `turnstileCData` of its own refusal, so a token used outside that page is refused and
  counts as a restart.
- A script of the site's advertisements swallows the first click, so the link is clicked
  until the page moves, at most four times. A chapter the page of the work does not list
  opens by its address.
- The scripts of `src/reader-scripts.ts` only record the access answers of the chapter and
  hold the reader's page requests, because a handle may work only once and the server is
  who fetches the pages. They are text because the bundler would rewrite functions.
- The access answer goes through the same validation as every other one. The authorization
  is bound to the session after the verification answers, since the session then takes the
  identity of the browser that passed the check.
- While the last chapter needed the check, the next one goes to the browser at once: a
  direct access first would only start the reader one more time. When the reader opens
  without asking, or a check fails, the direct access comes first again. Measured on the real site on
  2026-12-30 with trawl 2.0.1, two chapters in a row: one direct access before the browser
  did not reach the restart limit, and the second chapter asked for the check again although
  the session kept the cookies of the first, so each chapter needs its own. Each took about
  nine seconds from the browser opening to the first image.

An unfinished check matters too: when the widget needs an interaction, the site's reader
reports it to `/api/reader/turnstile/interactive`, and the site then answers
`interactivePending` for up to six hours unless that check ends.

## Waits of the site

The site limits how often a reader may restart its check (`readerRestartLimited`) and how
many chapters it opens (`readerChapterQuotaLimited`), and answers `interactivePending`, or
a 429 with `Interactive verification already in progress`, while a check is open elsewhere.
Its reader shows only a wait in those cases, with `retryAfterSeconds` or six hours without
it, so a person would find no check to pass. The source fails with `SOURCE_LIMITED` and that
time, wherever it finds the limit, and until then answers for every chapter without a
request. A log record names the limit. Searches, details and chapter lists go on. The time is kept in memory only.

The legacy reader collector observes resources and DOM image URLs. It accepts direct CDN
URLs or the known edgecompute proxy, requires HTTPS and the exact manga/chapter
path, removes canonical URL duplicates, and sorts numeric filename suffixes before
lexical fallback. Matching image resources may be aborted after recording their
URL. It waits one second without new valid pages, polls DOM images at 500 ms and
times out after two minutes. Empty or unrelated page lists are never success.

Deliberate server adaptations: public references are JSON, dates are ISO UTC,
update flags avoid unrequested work, and no Android package is executed. A browser
result is scoped to operation/session generation/chapter and retained for five
minutes. A resumed call with that operation ID uses it before the access POST;
wrong/expired reuse is explicit. Collecting reader URLs does not claim all HTTP
source URLs are unlocked; image acquisition still goes through the SDK.

The current reader additionally supports canvas presentation and private access
metadata observed through the shared browser capability. An authorized access
response provides the complete chapter manifest: either a complete CDN URL list,
or a page count with a grant/first protected handle. Viewport image requests are
not evidence of a complete current manifest. A successful response must match the
requested manga/chapter; protected page indices/counts and next-handle order are
checked on every resolution. Known reader handle requests are reserved for SDK
resolution instead of being consumed by the intervention UI first.

Since 2026-12-23 the site serves each protected page descriptor at `/api/<handle token>`; the earlier
`/api/reader/p/<handle token>` no longer exists. The access response, the 43-character handle tokens, the
descriptor fields and the image edge did not change. Keiyoushi moved to the same endpoint in
`5b8bd40827` (#22237); the port follows the published frontend and takes no code from it.

`fixtures/current-access-grant.json` is the sanitized real 2026-11-21 response:
twelve CDN pages and a grant, with its token replaced. The protected sequence
fixture is synthetic, based on the published frontend's access/handle contract
and the observed handle and edge image requests; it is not
presented as a fresh protected-mode server response. No undocumented decryption
or canvas screenshot acquisition is used.

Private grants, handles and resolved URLs live in the context's bounded volatile
reference store. Public Page JSON contains logical page identity and an opaque
reference ID, preserving order without serializing bearer tokens. A copied Page
works with a source sharing the same live context, session generation and private
store. Restart, store eviction, cleanup, an expired grant or an upstream rejected
handle requires explicit chapter re-resolution. Browser result retention does not
extend upstream token validity. No access POST or verification retry loop is
started by image acquisition. One-use binary reader responses use `getImage`;
they cannot be exported as a replayable URL by `getImageUrl`.

Image acquisition follows the SDK transport with scoped cookies, User-Agent,
Origin/Referer as required, cancellation and backpressure. Protected edge targets
must match the observed HTTPS origin and exact image route, without credentials,
query or fragment; redirects are rejected. Other resources are rejected even if
their URL resembles an allowed route. Image bytes are streamed, and private
token URLs are removed from returned acquisition error details. A failed browser
collector is terminal for that operation, so it does not reload verification.

Fixture tests prove controlled behavior. Real-source availability and human
verification outcomes are recorded separately by the standalone smoke task.

Upstream identity: the offline `upstreamIdentity` reads the work ID from the
upstream work URL (`{id}`, the same ID the port uses) and returns chapters by
number from the last segment of `/{slug}/{number}`, because the upstream chapter
URL carries no chapter ID; the server matches them through the canonical chapter
number. `toUpstream` rebuilds `/{slug(canonical title)}/{number}` with the port's
slug function and returns `null` for any chapter it cannot rebuild exactly.
Chapter URLs from older extension versions carry a JSON fragment after the number;
it is ignored. Legacy Manga Livre entries under the same source ID (`/manga/{slug}/`
with absolute `mangalivre.tv` chapter URLs) are not recognized and stay pending.
Fixtures use URLs from a real Komikku backup (no personal data).
