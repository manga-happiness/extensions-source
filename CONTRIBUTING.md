# Contributing

Thanks for helping. This repository holds the sources of Manga Happiness; the application itself is [manga-happiness/manga-happiness](https://github.com/manga-happiness/manga-happiness). Open pull requests here, never in `manga-happiness/extensions`, which only the publish workflow writes.

## Requirements

- Node.js 26.13.0 and npm 12.2.2 (`npm install --global npm@12.2.2`).
- Git. Windows and Linux both work.

```sh
npm ci --ignore-scripts
```

## Checks

```sh
npm run codestyle:fix        # format, fix lint, format again
npm run lint                 # ESLint, then actionlint on the workflows
npm run format:check
npm run architecture:check
npm test                     # types, tests and packages of every source, provenance and script tests
npm run packages:check       # package every source and run each package from its own bytes
```

Run `npm run codestyle:fix` before every commit. The check commands never rewrite files. The first `npm run lint` downloads the pinned actionlint release into `.build/tools/` and checks its SHA-256.

To work on one source, `node scripts/check-sources.mjs --sources extensions/pt/example` checks only it and the platform it uses, the way the CI checks the sources a change affects. [docs/writing-a-source.md](docs/writing-a-source.md) explains how to write and test a source.

## Versions

A published package never changes. When a change alters a package (its code, its platform, its manifest, its notices or the license texts they cite), the package needs a new version:

```sh
npm run version:bump
```

It packages the sources changed since `master`, compares them with the published catalog and raises the patch version in `src/manifest.ts` of each package whose bytes would differ. Sources not published yet and packages with the same bytes keep their version. `npm run catalog:check` runs the same comparison the CI runs, without changing anything.

A platform change usually changes the packages of every source that uses it; `version:bump` finds them. A change that would break sources relying on the current behavior goes to a new platform major (`npm run import:scaffold -- --platform <family>/<name> --next-major`), and sources move to it one at a time with their own version bump.

Source IDs that were published never change or disappear. To remove one, list it in `retired-sources.json` with the reason.

## Converting Keiyoushi sources

Sources are mostly adaptations of [Keiyoushi extensions-source](https://github.com/keiyoushi/extensions-source) at the pinned revision. Convert them only with the `convert-keiyoushi-source` skill in `.agents/skills/convert-keiyoushi-source/SKILL.md`, which uses:

```sh
npm run import:report -- backup.tachibk
npm run import:plan -- --backup backup.tachibk --upstream ../extensions-source --markdown .build/plan.md
npm run import:scaffold -- --upstream ../extensions-source --path src/pt/montetai
```

The scripts read a local Keiyoushi checkout and never use the network. Never commit a real backup or its plan: backups carry personal reading data. Keep the Apache-2.0 notices, `PORT_NOTES.md` and `upstream.json` the scaffold creates.

## Pull requests

- Keep each pull request to one source or one topic, with tests against fixtures.
- Write commit messages and the title as [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), in English: `fix(pt.mangaflix): read the new chapter list`.
- Never commit credentials, cookies, sessions, browser profiles or backups. The checks run a secret scan.
- Real smoke tests against a site use a disposable session; stop when a site imposes a cooldown.

## License

By contributing you agree that original code is MIT. Adapted code keeps the license and notices of its origin.
