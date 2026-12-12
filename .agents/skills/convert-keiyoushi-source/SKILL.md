---
name: convert-keiyoushi-source
description: Convert Keiyoushi (Tachiyomi/Mihon) extensions into Manga Happiness sources, alone or for every source a Mihon/Komikku backup needs. Use when asked to port, convert or add a Keiyoushi source or multisrc platform (such as Madara), to make a backup importable, or when the user says "convert source", "port source" or "import backup sources".
---

# Convert Keiyoushi sources

The deterministic part is scripted in `scripts/import-sources/` (identification, IDs, scaffolding, provenance). The
port itself (Kotlin to TypeScript on the public SDK) is yours. Follow every step; skipping the plan or the scaffold
is not allowed.

## 1. Decide what to port

Requires a local Keiyoushi checkout that contains the pinned commit (`pinnedUpstreams` in `scripts/sources.mjs`).
The scripts read its git objects only, never its working tree, and never use the network.

- From a backup: `npm run import:plan -- --backup <file.tachibk> --upstream <checkout> --markdown <outside the repo>`.
  - `convert`: portable at the pinned revision; port it.
  - `old-id`: an earlier ID of a live source; it goes to `acceptedUpstreamSourceIds` of that port.
  - `ported`: already matches; nothing to do.
  - `removed`, `app-internal` and `unknown`: never ported. They are resolved by manual search in the application.
- From a single upstream path: `npm run import:index -- --upstream <checkout> --find <mihon id,…>` to confirm it.

Never commit a real backup, its report or its plan: they carry personal reading data.

## 2. Scaffold

- Each platform the plan lists (its `Multisrc` column, Keiyoushi's `lib-multisrc/<name>`), once:
  `npm run import:scaffold -- --upstream <checkout> --platform <family>/<name>`. The family groups platforms by the
  software they run on: `wordpress` for WordPress themes and plugins (Madara), `standalone` for sites that are their
  own application; add a new family only when several platforms share one host software. Reuse a platform that
  already exists; new sources pin its newest major.
- Each source: `npm run import:scaffold -- --upstream <checkout> --path src/<lang>/<dir> [--id <lang>.<name>]
[--accept <id,…>]`. Pass `--accept` with the plan's `old-id` entries.
- Then `npm install --ignore-scripts` to link the workspace.

The scaffold writes the manifest with the computed `upstream.sourceId`, provenance headers, notices, `PORT_NOTES.md`,
an identity test, stub code marked `PORT_PENDING` and the workspace `upstream.json` that `npm test` uses to verify the
ID offline. Workspaces are discovered by convention: never add them to shared lists, and never edit those IDs by hand.

## 3. Port

Read the upstream only as `git -C <checkout> show <pinned revision>:<path>`.

- Study the reference ports first: `extensions/pt/mangaflix` (JSON API, rate limit, identity),
  `extensions/pt/taosect` (HTML with the SDK helpers, two URL forms of two upstream IDs),
  `extensions/all/mangaplus` (multi-language package) and the platform closest to yours.
- A platform exports a factory whose options mirror the Kotlin `open` members its sources override. A source is the
  platform factory plus its subclass overrides.
- Use only the public SDK (`node_modules/@manga-happiness/extractor-sdk/dist/**/*.d.ts`). No npm dependencies,
  bundled parsers, Node built-ins or Cookie headers in source code. Tests may import only relative files, the SDK,
  `vitest`, `@manga-happiness/source-runtime` and `@manga-happiness/extractor-testkit`.
- Keep the SPDX Apache-2.0 header (upstream path, revision, changes) on every adapted file.
- Set the manifest capabilities to what you actually implement. Implement the offline `upstreamIdentity` for every
  URL form the backup shows (`npm run import:report` samples), both directions; anything else is `manga: null` or
  `unmatched`, never a guessed ID.
- Errors are typed `SourceError`s, never empty successes. Cancel through `options.signal`, stream images with
  `fetchImage`, apply the upstream rate limit, and map challenges to the SDK's browser verification.
- Write synthetic fixtures shaped like the pinned DTOs or selectors (no real content) and tests for each implemented
  operation and the identity. Fixtures and code use English names. Add `fixtures/package-check.mjs` exporting
  `packageCheck(sourceId)` with a controlled search for `npm run packages:check`.
- Describe the port, adaptations and gaps in `PORT_NOTES.md`; keep its "Upstream identity" section.
- Remove every `PORT_PENDING`.

### Lessons already learned

- Hashing or encryption: use the platform `globalThis.crypto.subtle` (or a small pure TypeScript transcription), and
  fail with `UNSUPPORTED_CAPABILITY` when it is missing.
- Images served as `application/octet-stream`: tell the real type by the first bytes, as `platforms/wordpress/madara/v1` does.
- Sites that redirect to another host: read IDs from the link path, not the host.
- `toLocal` receives the backup ID it converts as `upstreamSourceId`: read the URL layout of an older version from
  it (or `urlTemplateIdentity`'s `accepted` templates), and return a version whose IDs no longer map as unrecognized,
  documenting why.
- Image decoding (tiles), session cookies and automatic captcha solvers are not available: port the rest and report
  the gap with `UNSUPPORTED_CAPABILITY`.
- Fake clocks in tests must advance on `sleep` (`now += ms`). The SDK request gate waits until the clock reaches the
  next start, so a frozen clock (`now: () => 0` with an instant `sleep`) spins forever on the second rate-limited
  request, and the test hangs instead of failing.
- Prettier rewrites scripts in HTML fixtures: put `<!-- prettier-ignore -->` before a script the parser depends on.
- Stop and ask when something needs a dependency, a new SDK capability or a site that is gone.

## 4. Verify

For each workspace you touched: `npx tsc -p <ws>/tsconfig.json --noEmit`, `npm run test --workspace <package>` (build a
platform first: `npm run build --workspace <platform package>`), `npx eslint <ws>`, `npx prettier --check <ws>` and no
`PORT_PENDING` left. Then, from the root: `npm run codestyle:fix`, `npm run lint`, `npm run format:check`,
`npm run architecture:check`, `npm test` and `npm run packages:check`.

Finally run one real smoke per new source with `node scripts/smoke-source.mjs --source <id> --query <title>`: a
disposable session, one attempt, no retries, and stop on cooldowns or challenges. Fix only real port bugs and record
the outcome; a site outage or protection is not a port failure.

## Changing a platform

Every change to a platform changes the bundle of each source on it, so those sources need new versions and their tests
must keep passing: `npm run version:bump` raises the patch of each source whose package bytes changed. When a change would alter behaviour some of its sources rely on (for example a site that moved to
a newer upstream Madara while others did not), do not edit the major in place:

1. `npm run import:scaffold -- --platform <family>/<name> --next-major` copies the newest major to `v<N+1>`.
2. Change the new major, and move only the sources that need it: point their dependency to the new package at its
   exact version, adjust them and bump their versions.
3. Remove an old major once no source depends on it.

## Parallel work

Sources and platforms are independent workspaces, so several agents can port them at once. Run the plan and every
scaffold yourself first, then give each agent one platform with its sources, or a group of independent sources, with
this skill, the backup URL samples for its sources and an explicit list of the directories it may touch.
