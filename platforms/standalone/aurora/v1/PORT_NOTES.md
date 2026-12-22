# aurora platform port notes

Reference: Keiyoushi `lib-multisrc/aurora` at `ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. Sources that
use this platform bundle it into their own package and cite `lib-multisrc/aurora/` in their
`THIRD_PARTY_NOTICES.md` and `PORT_NOTES.md`.

## Port

`createAuroraSource(options)` (`src/source.ts`) is the TypeScript counterpart of the abstract `Aurora` class. Its
options mirror what sources can change: `baseUrl`, `requestsPerSecond` (`configureClient`: 3 per second for every
request of the source), the gate constants `gateWaitMs` (10 s), `gateRetryDelayMs` (2 s) and `gateAttempts` (3), an
`upstreamIdentity` replacement and an `override` hook that receives the platform methods.

- `src/next-js.ts` ports the parts of `keiyoushi.utils.NextJs` the platform uses: App Router pushes joined before
  parsing (text and Base64 slices), RSC rows (JSON by bracket depth and `T` text chunks counted in UTF-8 bytes), the
  Pages Router `__NEXT_DATA__` fallback, React Flight markers (`$undefined`, `$D`, `$n`, `$Q`, `$W`, `$L`, `$@`,
  `$<id>:<path>` with element tuples and cycle guard) and dispatch by content type. Predicates name the required keys
  and their `@JsonNames` alternatives instead of reading a serial descriptor; `src/dto.ts` validates what they match.
- Popular reads `/catalogo` and latest `/novidades` (`series`/`updates` flight data), both whole lists without
  further pages. Search filters the catalogue by title, ignoring case, as upstream; there are no filters.
- Works use the slug (the last segment of the work URL, upstream `SManga.url`) as ID and keep the lower-case type
  (`manga`, `manhwa`...) in metadata to build `<baseUrl>/<type>/<slug>`. Details come from the `ComicSeries` JSON-LD
  of the work page (alternate name as `alternateTitles`, author, genres, cover, description); without it, the upstream
  regular expressions read description, genres and author from the script that mentions `ComicSeries`. A work whose
  metadata lacks the type (restored from a backup, which stores only the slug) is looked up in the catalogue once per
  update; a work missing from it fails with `INVALID_RESPONSE`.
- Chapters come from the `ChapterListDto` of the same page, in site order, named `Capítulo <number>`. The chapter ID
  is the site's ID; the number builds the reader address. Dates `d 'de' MMM 'de' yyyy` (pt-BR) become UTC midnight
  (upstream used the device zone); other formats leave the date empty, as `tryParseDate` returning 0.
- Pages: the reader address is requested as RSC (`rsc: 1`, `next-url`, work Referer). Without pages the chapter is
  locked and opened through the gate: `POST /api/gate/start`, one request to the returned gate link without following
  redirects (`redirect: 'error'`, its outcome ignored as upstream), a cancellable wait of `gateWaitMs` from the start,
  then `/gate/callback?token=` up to `gateAttempts` times, retrying only `gate_error=too_fast`. Each image URL is
  decrypted with the chapter key of `/api/atfield/key?v=&e=` (cached per source instance by `v`/`e`): a pure
  TypeScript HMAC-SHA256 keystream (`src/hmac-sha256.ts`), because source code has no Node or JVM crypto.
- Human check: since December 2026 `gate/start` answers 403 `captcha_required` until a person passes the reader's
  Turnstile, which then holds for some hours in that browser. On 2026-12-22 it passed in a personal browser and failed
  for the same person, computer and network in browsers a program drives: the runtime's verification window and the
  remote desktop of the application's container, tried with a port that opened a verification there. The port does not
  disguise that browser, so it asks for no verification: these chapters fail with `SERVER_BLOCKED`, while lists,
  search and details keep working. Upstream fails there with the plain HTTP error.
- Requests carry the browser headers of their upstream `Fetch` kind (`src/fetch-headers.ts`, from core
  `keiyoushi/network/BrowserHeaders.kt`): work and list pages and the gate link as `Fetch.DOCUMENT`
  (`Upgrade-Insecure-Requests`, the Chrome document `Accept`, `Sec-Fetch-Site`/`Mode: navigate`/`User: ?1`/`Dest:
document`), the reader RSC, gate start and callback and the key as `Fetch.XHR` (`Accept: */*`, `Sec-Fetch-Mode: cors`,
  `Sec-Fetch-Dest: empty`), each with the `Referer` and `Origin` browsers send from the page upstream names and
  `Accept-Language: pt-BR,pt;q=0.9`. They are Chrome's over HTTP/1.1, the SDK transport's protocol, so without
  `Priority`.
- Images go through the SDK `fetchImage` with the site Referer, which rejects challenge HTML. `Alt-Used` is sent only
  to the site's own host.
- Errors: HTTP failures and gate refusals are `HTTP_ERROR`, missing or changed flight data and empty page lists are
  `INVALID_RESPONSE` (upstream returned empty lists), references of another source or without a work address are
  `INVALID_ARGUMENT`. Every request and wait carries the operation's `signal`.
- `auroraIdentity(baseUrl)` (`src/identity.ts`) converts offline the URLs the platform stores: the bare work slug and the
  bare chapter ID, plus absolute `<baseUrl>/<type>/<slug>` work addresses (`getMangaByUrl`, `www.` ignored). Any other
  form is unmatched; exports write the slug and the chapter ID.

## Not ported

- The `mnx_adulto=1` cookie (`configureClient`): the SDK forbids sources from setting Cookie headers and offers no
  cookie API, so adult works the site hides without it may be missing from the catalogue, the search and the type
  lookup of restored works.
- `getMangaByUrl`, `getMangaUrl` and `getChapterUrl`: the SDK has no deep-link operations; manga and chapter `url`
  fields carry the same addresses.
- Client hints (`Sec-CH-UA*`) and the browser's header order: the host owns the User-Agent the hints describe and the
  transport the order. `Accept-Language` is the site's language, not the device's locales.
- Browser headers on images: upstream leaves them to the app's default image request; the port keeps the SDK
  `fetchImage` request with the site Referer.
