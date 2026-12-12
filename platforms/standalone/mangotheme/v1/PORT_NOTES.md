# mangotheme platform port notes

Reference: Keiyoushi `lib-multisrc/mangotheme` at `ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. Sources that
use this platform bundle it into their own package and cite `lib-multisrc/mangotheme/` in their
`THIRD_PARTY_NOTICES.md` and `PORT_NOTES.md`.

## Port

- `createMangoThemeSource(options)` returns an SDK `SourceFactory`. Its options mirror the Kotlin `open`
  and `abstract` members a source overrides: `baseUrl`, `apiUrl`, `cdnUrl`, `encryptionKey`,
  `webMangaPathSegment`, `webChapterPathSegment`, `webUrlSalt`, `webUrlWindowMillis`,
  `buildTimedWebMangaReference`, `latestPageSize`, `searchPageSize`, the status/format/tag filter
  options and a `headers` hook for `configureHeaders` (built once per source instance, so a source can
  keep lazy state such as an API token).
- Catalog: popular (`/obras/top10/views?periodo=total`), latest (`/capitulos/recentes`) and search
  (`/obras` with `busca`, `status_id`, `formato_id`, `min_capitulos` and `tag_ids`), with the
  upstream page sizes and `pagination.hasNextPage`. Filters are static SDK definitions (`status`,
  `format`, `minChapters`, `tags`), validated with `resolveFilters`.
- Details and chapters come from one request (`/obras/{id}`), chapters sorted by number, newest first
  (non-numeric numbers last), named `Capitulo {n}` as upstream. Pages come from
  `/obras/{id}/capitulos/{n}`, ordered by number, blank URLs skipped, relative paths resolved against
  the CDN; an empty list is `INVALID_RESPONSE`. Images go through `fetchImage`, so challenge HTML is
  never accepted as an image.
- The JSON readers accept the upstream `@JsonNames` alternatives (`dados`/`obras`/`obra`/...,
  `nome`/`title`, `numero`/`number`, `cdn_id`/`imagem`/...). A missing payload, id or title is
  `INVALID_RESPONSE`; HTTP failures are `HTTP_ERROR`; challenge pages are `CHALLENGE`.
- Dates follow `parseApiDate`: ISO instants with an explicit timezone become UTC ISO strings, a
  `T24:` time moves to the next day, anything else leaves the chapter without a date (upstream 0).
- `x-encrypted: true` bodies (`<iv hex>:<ciphertext hex>`) are decrypted with Web Crypto: SHA-256 of
  `encryptionKey + "salt"` as the AES-CBC key, as `MangoThemeDecrypt.kt`.
- Rate limit: 2 requests per second on every host (`rateLimit(2)`), through `context.httpPolicies`.
  Every request carries the operation's `signal`.
- References: the work ID is the numeric API `id`; the stored slug goes in `metadata.slug`; the
  chapter ID is the formatted chapter number (scoped by `Chapter.mangaId`, the API `obra_id` in
  `metadata.mangaId`). `Manga.url`/`Chapter.url` are the public web URLs (`getMangaUrl`/`getChapterUrl`),
  including the timed `webUrlSalt` reference when a source sets one.
- `mangoThemeIdentity` converts the upstream internal URLs offline: `/obra/{id}?slug={slug}` and
  `/obra/{id}/capitulo/{number}?slug={slug}`, in both directions; other forms are unmatched/`null`.

## Not ported

- The optional login (`requiresLogin`, e-mail/password preferences, bearer token and 401 retry): it
  stores credentials in preferences and no source using this platform at the pinned revision enables it.
- `formatChapterNumber` uses JavaScript numbers instead of Kotlin `Float`, so very large numbers are
  written without the `Float` exponent form.
