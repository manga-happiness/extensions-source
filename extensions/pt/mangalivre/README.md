# ToonLivre (mangalivre) standalone extractor

Public factory: `createSource` from `@manga-happiness/mangalivre`. Identity:
`pt.toonlivre`, language `pt-BR`; the package directory preserves upstream origin.
See `PORT_NOTES.md` for the pinned Apache-2.0 reference and browser collection.

From the repository root (Windows/Linux):

```sh
npm ci --ignore-scripts
npm run build
npm run test --workspace @manga-happiness/mangalivre
npm run smoke --workspace @manga-happiness/mangalivre -- --query "One Piece"
```

This directly imported journey performs search, details / chapters, pages and one
binary image without Spring, Angular, SQLite or a runner. Its reports distinguish
passed, blocked and not-reached stages under `.build/standalone-smoke/`. Exit code
2 is a blocked real smoke, never success inferred from fixtures.

The site can ask for a Turnstile check before it opens a chapter. With a trawl in the
`solvers` of the runtime config (`"service": "TRAWL"`), the source passes it without a
person; otherwise a visible browser waits for one. When the site makes readers wait, the
source fails with `SOURCE_LIMITED` and the time, and asks the site for no chapter until then.

For either verification, use a full runtime config whose
`sourceId` is **`pt.toonlivre`** (change the MangaFlix sample before using it):

```sh
npm run smoke --workspace @manga-happiness/mangalivre -- --runtime-config .build/runtime-toonlivre.json --query "One Piece"
```

See [the guide to writing a source](../../../docs/writing-a-source.md#try-it-against-the-site) for session files, visible Chromium, private CDP,
User-Agent/proxy matching and optional solvers. A context without the browser
adapter returns `READER_VERIFICATION_REQUIRED` instead of inventing an empty chapter.
Config/output CLI paths are relative to the repository root, while paths in config
are relative to that file. Set `browser.executablePath` for an installed Chromium
when the downloaded browser is unavailable on the local machine.

Smoke runs discard their temporary session/cookies/profile in `finally`, including
blocked or cancelled attempts. Each run starts fresh and ignores saved runtime
sessions; `--keep-session` explicitly opts into persistence. Reports include the
cleanup outcome. This does not guarantee resetting a server-side/IP cooldown.

An optional preferences file contains `{ "alternativeTitlePref": true }` or
`false`. Filters use `sortBy` (`popular`, `release`, `updated`, `rating`, `title`)
and `sortOrder` (`desc`, `asc`). Opaque chapter `metadata` must survive JSON unchanged.

```sh
npm run extractor -- --factory @manga-happiness/mangalivre --method getSearchManga --input search.json
```

Use the same `operationId` only when resuming the corresponding browser result.
The shared capability checks session generation and chapter identity and avoids
another access POST. Expiration or a different reference requires an explicit new
operation, and image bytes always use the SDK acquisition path.

The current canvas reader can return a complete CDN manifest or opaque protected
page references. `getPageList` preserves logical page order; `getImage` resolves
and streams the original image through the SDK. Serialized pages contain a
private-reference ID rather than grants or handle tokens. Reuse the same live
context for pages and images; a new source factory can share that context.
After cleanup, restart, eviction or expiry, resolve the chapter explicitly again.
Only a successful binary acquisition proves that browser authorization transferred
to the source transport. See `PORT_NOTES.md` for fixture provenance and limits.
