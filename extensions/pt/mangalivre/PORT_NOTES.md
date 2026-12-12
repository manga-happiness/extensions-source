# ToonLivre port notes

Reference: Keiyoushi `src/pt/mangalivre`, configured as ToonLivre, at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. Upstream source ID
`2834885536325274328` remains text. Android Activity/WebView code is adapted to
the shared TypeScript SDK browser capability, with file-level modification notes.

Preserved behavior includes 24-item search pages, sort/direction, popular/latest,
Accept-Language, alternative-title preference, details, canonical-title reader
slug, opaque manga/chapter IDs, direct access POST, and the specific 403
`Reader verification required` response.

The access POST includes the source `Origin` and chapter `Referer`, matching the
published reader. Without `Origin`, the observed server returned 404; with it,
the expected 403 verification response was reached. The specific 429
`Interactive verification already in progress` uses the same shared reader
intervention. Other 403/404/429 responses remain HTTP errors.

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

`fixtures/current-access-grant.json` is the sanitized real 2026-11-21 response:
twelve CDN pages and a grant, with its token replaced. The protected sequence
fixture is synthetic, based on the published frontend's access/handle contract
and the earlier observed `/api/reader/p/…` and edge image requests; it is not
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
