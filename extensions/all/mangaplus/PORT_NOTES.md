# MANGA Plus port notes

Reference: Keiyoushi `src/all/mangaplus` at
`3b0a5e269ddf1284eaf99422f3100951f0aeb9fa` (extension version code 70), under
Apache-2.0, plus the `core` `XorInterceptor` it composes. The TypeScript files
identify their origin/modifications; the package carries this
source's THIRD_PARTY_NOTICES.md and exact license terms.

Like upstream, the workspace yields one source per language: `en`, `es`, `fr`,
`id`, `pt-BR`, `ru`, `th`, `vi` and `de`. They share one package, and each is
installed independently with a stable textual ID (`en.mangaplus` … `de.mangaplus`; `pt-BR`
is `pt.mangaplus`). Every variant requests the API with its `lang`/`clang` value
and keeps only titles carrying its numeric language code, deduplicated by title ID.

The port preserves hottest ranking (popular), web home updates ordered by update
time including the featured entry (latest), `allV2` text search over name/author
for a default query, `all_v3` type (serializing, completed, one-shot) and dynamic
genre filters, title details (overview, viewing period, genres plus magazine label,
release schedule and hiatus text), unexpired chapters newest first with the
subtitle-only preference, and viewer pages with image quality and double-page
split preferences. Upstream filter labels are English-only and are kept as is;
preference labels use the upstream `en`, `pt-BR` and `vi` catalogues.

Transport follows upstream: a random `SESSION-TOKEN` per source instance on the
API host only, one request per second to the API and two per second to the site.
Responses are decoded by a minimal protobuf wire reader over the field numbers of
`Dto.kt`; HTML is reported as a challenge or invalid response, and API error
popups become typed errors (English popup, Spanish for `es`).

Deliberate adaptations: the viewer token and per-image XOR keys stay in private,
short-lived SDK acquisition references; public page JSON carries only the chapter
ID, quality, split choice and the reference key. If the reference expired, the
image call re-resolves the chapter explicitly with the same settings. Images are
decrypted as a cancellable pull stream (no buffering) and their content type comes
from the decrypted signature (JPEG, PNG, GIF or WebP); anything else is an
`INVALID_IMAGE` error. `getImageUrl` is not offered because the raw URL serves
encrypted bytes. Chapter numbers stay text (leading zeros removed) and are omitted
when the name has no numeric `#` part; a zero start timestamp has no upload date.
Each chapter carries its thumbnail, field 5 of the protobuf chapter, as `thumbnailUrl`
when the API sends one (the upstream 450:250 aspect ratio has no SDK field). Each chapter also carries `commentsUrl`, the site's public `/comments/{id}` page
for the same textual chapter ID used by `/viewer/{id}` (an addition of this port;
upstream has no SDK field for it).
Search results and lists are single pages, as upstream. Deep-link resolution and
related titles are not part of the SDK and are not ported.

Fixtures are synthetic protobuf responses built from the pinned DTO field numbers.
Real-site smoke evidence is recorded separately by the standalone smoke task.

Upstream identity: each language declares `upstream.sourceId`, the Tachiyomi
source ID of the pinned extension for that language (first 8 MD5 bytes of
`manga plus by shueisha/<lang>/1`, sign bit cleared; `pt-BR` is
`3444662672352788181`), recorded in this workspace's `upstream.json`.
The offline `upstreamIdentity` converts the upstream `#/titles/{titleId}` and
`#/viewer/{chapterId}` URLs exactly and never touches the network; non-numeric
IDs are returned as unrecognized.
