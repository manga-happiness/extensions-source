# Independent manga source repository

Use Node 26.13.0, npm 12.2.2, strict TypeScript and exact dependency versions.
Prefix interactive shell commands with `rtk` (`rtk proxy` for raw commands).
Maintain one root npm lockfile and preserve reproducible `npm ci --ignore-scripts`.

Production ports depend only on the public SDK and explicitly published helpers;
the publisher bundles dependencies except for the host SDK. Tests may use the
published runtime/testkit with injected clocks, HTTP and browser capabilities.
Do not import another source, application checkout, production runner, Kotlin,
Angular, SQL, business storage or application globals. Use the same TypeScript
network/recovery implementation for standalone tooling and installed execution.

Preserve textual source/upstream IDs, JSON opaque references, cancellation,
binary image streams and backpressure. Never convert challenge HTML into images
or manufacture successful empty results for failures. No APK execution, reader,
trackers, automatic downloads or source updates.

ESLint checks maintained JS/TS, Prettier formats other supported maintained files,
actionlint (a pinned release checked by SHA-256 in `scripts/actionlint.mjs`, run by
`npm run lint`) checks the workflows, and the architecture check enforces source boundaries. Check commands do not
rewrite files; run correction explicitly and repeat affected checks. Generated
archives/extracted package tests, dependencies and runtime data are excluded.
Every change MUST run `rtk proxy npm run codestyle:fix`
(`npm run format && npm run lint:fix && npm run format`) before it is
considered complete.

Use `manifestVersion` for the manifest format and SDK execution API together.
Source code, archive format and index versions are independent. Archives and
their source/version URLs are immutable. Generate the
index from validated actual archives; publish packages before the index. Hosting
and repository URLs are configurable. No repository is official or implicitly
registered/installed by the application.

Workspaces are found by convention and never listed by hand: sources at
`extensions/<language>/<name>` and platforms at `platforms/<family>/<name>/v<major>`.
Adding a source or platform touches only its own folder. Each adapted workspace
keeps its upstream declarations in its own `upstream.json`, which the scripts
write and `npm test` uses to verify its Tachiyomi/Mihon ID offline. A source ID
that was ever published never disappears or changes: `scripts/catalog.mjs`
compares the IDs with the index of the catalog repository, and a deliberately
removed ID goes to `retired-sources.json` with its reason and is never reused.
Checks that need only declarations (IDs, `upstream.json`, provenance, notices)
read every source from one esbuild bundle of `src/` (`loadSourceEntries`), never
from a compiled `dist/`.

A platform is the software many sites run (adapted from `lib-multisrc/<name>`),
grouped by family: `wordpress` for WordPress themes and plugins, `standalone`
for sites that are their own application. Its package
`@manga-happiness-sources/platform-<family>-<name>-v<major>` is never published:
sources pin it exactly and the publisher bundles it into each package. Changes
inside a major must keep every source on it working and require new versions of
those sources; a change that would alter behaviour some sources rely on goes to
a new major (`import:scaffold -- --platform <family>/<name> --next-major`), and
sources move to it one at a time with their own version bump. Remove a major
once no source uses it.

Each workspace is one package, and every package uses the one format
`packageVersion: 1`: `sources.json` declares its sources and the bundle always
exports `sources`, each source by its ID (a one-source workspace gets a generated
entry around its `{ manifest, createSource }`). A one-source package is
`releases/<source ID>/<version>/`; a workspace exporting `sources` (one source per
language) is `releases/<folder>.<workspace>/<version>/`, all its sources share one
version, and the index gets one offer per source pointing at that archive.
Never publish a package per language again.
Each package carries only the root `LICENSE`, its source's own
`THIRD_PARTY_NOTICES.md` and `PORT_NOTES.md`, and the `LICENSES/` texts its
notices cite; never package repository-wide notices or unrelated licenses.
An original source (no `upstream` in its manifest) is MIT code and its package carries only the declaration, bundle and `LICENSE`.
Any change that alters a source's package (bundled code, platform, manifest, its
notices or cited licenses) MUST bump that source's `version` in its `manifest.ts`;
`rtk proxy npm run version:bump` raises the patch of every changed package whose
bytes differ from its published version, and only those. Every version starts at
`1.0.0`.

The catalog is the repository `manga-happiness/extensions`, branch `master`, read
anonymously through
`https://raw.githubusercontent.com/manga-happiness/extensions/master/index.json` and
plain package URLs without a query. It holds only `index.json`, `releases/`,
`publication.json`, `README.md` and `LICENSE`; never commit packages or the index
here. `.github/workflows/publish.yml` runs on every push to `master` except one that
changes only `**.md` or `.github/**` (besides itself): it checks the affected
sources, adds to the catalog only the versions it does not have yet (packages
before the index, one commit as `happiness-bot[bot]` with a one-hour token of the
`happiness-bot` GitHub App limited to that repository) and commits nothing when no
version changed. `publication.json` records the source commit of the last
publication and the day each package left the index. The bytes at a published path
never change; a package is deleted 30 days after it left the index by
`catalog-maintenance.yml`, which also compacts the catalog history on demand without
moving any file. Only that tooling writes to the catalog, one writer at a time
(`catalog-write`), and pull requests never get its token.

Checks run on every push and pull request (`checks.yml`). Source checks cover the
affected set of `scripts/affected.mjs`: the changed sources and every source of a
changed platform since the catalog's source commit on `master`, or since the
merge-base with `master` elsewhere; central files, an unclassified path or a base
outside the history affect every source. `scripts/check-sources.mjs` runs one
`tsc -b`, one `vitest` and one packaging process per batch of at most 100 sources,
in at most 19 parallel batches, a weekly run checks every source, and `rtk proxy npm
run catalog:check` compares the packages with the published catalog. Windows
packages the affected sources again and must produce the same bytes as Linux, so
archives must be byte-reproducible on every platform: no timestamps, absolute paths
or host-dependent bytes (the gzip OS byte is pinned in `scripts/archive.mjs`), and LF
line endings, enforced by `.gitattributes`. A pinned gitleaks scans every push;
exceptions are exact reviewed values in `.gitleaks.toml`. `master` is the main
branch, workflows use only standard GitHub-hosted runners, and planning artifacts
stay out of Git.

Public documentation is in English and covers only using, writing and contributing
sources: a short `README.md`, `CONTRIBUTING.md` and the guides in `docs/`. Commit
messages and pull request titles follow
[Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/)
(`<type>[optional scope]: <description>`, the types `feat`, `fix`, `docs`, `style`,
`refactor`, `perf`, `test`, `build`, `ci`, `chore` and `revert`, the scope naming the
source ID or area), in English, one kind of change per commit.

## Converting Keiyoushi sources

Port or convert Keiyoushi sources, alone or for a Mihon/Komikku backup, only
through the `convert-keiyoushi-source` skill
(`.agents/skills/convert-keiyoushi-source/SKILL.md`). Choose sources with
`npm run import:plan`, create every workspace with `npm run import:scaffold`
and never edit the generated upstream IDs by hand. Never commit a real backup
or its plan: backups carry personal reading data. Code, fixtures and file names
are in English.

## Reviewing upstream updates

`upstream-reviews.json`, at the root and ignored by Git, records what was already
analysed in Keiyoushi for each workspace: the last commit analysed, whether our code
was updated and why. Read it before looking for or analysing any upstream update, and
never analyse again what it already covers.

1. Fetch the upstream branch in the local checkout the file names, then for each
   workspace run `git -C <checkout> log --oneline <reviewedCommit>..upstream/main -- <watch>`.
   No output means nothing to review.
2. Analyse only those commits, with
   `git -C <checkout> diff <reviewedCommit> upstream/main -- <watch>`, against our code.
   Update ours only for a change readers would notice (a fix, a site change, new data the
   SDK can carry, another stored URL form), never for a refactoring of the Kotlin code.
3. Leave the changes listed in `skipped` alone unless their `reconsiderWhen` happened or
   the user asks. `waitingForSdk` lists what to revisit when the SDK gains a field.
4. Write the result in the same task, also when nothing was updated: `reviewedCommit` (the
   upstream head analysed), `reviewedOn`, `upstreamVersion`, `lastChange`, `decision`,
   `ourVersion`, `reason` and `skipped`. Keep the skipped changes that still apply.

A new port adds its entry, with every shared core file it adapts in `watch`, and a
retired source loses it. `revision` in a workspace's `upstream.json` is what our code
follows; `reviewedCommit` is how far upstream was read, so a review without an update
changes only the latter. The file is in English and exists only in the maintainer's main
checkout: from a worktree, read and write it there. When it is missing, create it again
starting from each `revision`.

## Upstream references

Keiyoushi references: `8ca05b73ada878e8619bd9ed342171bffda107f4` (default for new ports),
`3b0a5e269ddf1284eaf99422f3100951f0aeb9fa`,
`f8f1cfa97451f0920ede37d9c9e092fc859abe65`, `755aba3059995425eeab7353ea83990c944e5032`,
`ef952a64df831c33c29c276d9c283b4cd7633ce1` and `8f3b1eaca08074f3f7d10cc036d6a4339461ee6f`; a port cites the one
it follows.
Pin every upstream repository in `pinnedUpstreams` (`scripts/sources.mjs`); the
first revision of each is the default for new ports.
Komikku notice reference: `290267dd4c99f5b46812240fb0e4bc6b3ee8c562`.
Preserve Apache-2.0, copyright, modification notices and applicable upstream
NOTICE files for adaptations; original infrastructure remains MIT. Include all
terms and notices in published artifacts.

Controlled fixtures/local HTTP are CI evidence. Real smoke is separate and uses
disposable sessions/profiles unless `--keep-session` is explicit. Close owned
resources and discard owned temporary state after every outcome; never remove
personal browser data. Stop on upstream cooldowns without retry loops. Never
commit or log credentials, CookieJars or Chromium profiles.
