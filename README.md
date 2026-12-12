# Manga Happiness extensions (source code)

The manga sources of [Manga Happiness](https://github.com/manga-happiness/manga-happiness), written in TypeScript against its public SDK. Each source is an independent package, and nothing is installed until a user chooses it.

This repository holds the code, tests and publishing scripts. The packages and the index live in [manga-happiness/extensions](https://github.com/manga-happiness/extensions).

## Use the sources

In Manga Happiness, open **Sources → Repositories** and add this index, with no headers:

```text
https://raw.githubusercontent.com/manga-happiness/extensions/master/index.json
```

Then install the sources you want, one at a time.

## How a change is published

1. A pull request changes a source under `extensions/<language>/<name>/` or a platform under `platforms/<family>/<name>/v<major>/`. A changed package needs a new version in its `src/manifest.ts`; `npm run version:bump` sets it.
2. The checks build, test and package only the affected sources and compare them with the published catalog.
3. After the merge into `master`, the publish workflow adds the versions the catalog does not have yet. A published version never changes, and a package that leaves the index is deleted 30 days later.

## Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md) to set up the repository, and [docs/writing-a-source.md](docs/writing-a-source.md) to write a source. To host another catalog with these tools, see [docs/repository-format.md](docs/repository-format.md).

## License

Original code is MIT ([LICENSE](LICENSE)). Most sources adapt [Keiyoushi extensions-source](https://github.com/keiyoushi/extensions-source) under Apache-2.0; each of them carries its own `THIRD_PARTY_NOTICES.md` and `PORT_NOTES.md`, which also go into its package. The project-wide notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
