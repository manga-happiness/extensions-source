# Repository format

A catalog is a static `index.json` plus immutable package archives, served over HTTPS. Manga Happiness reads it with no credentials: [manga-happiness/extensions](https://github.com/manga-happiness/extensions) serves it from `raw.githubusercontent.com`. This page describes the format for anyone who hosts another catalog.

## Index

```json
{
  "indexVersion": 1,
  "name": "Manga Happiness Sources",
  "sources": [
    {
      "manifest": {
        "manifestVersion": 1,
        "id": "pt.example",
        "name": "Example",
        "language": "pt-BR",
        "version": "1.0.0",
        "entrypoint": "index.mjs",
        "capabilities": {
          "popular": true,
          "latestUpdates": true,
          "filters": false,
          "dynamicFilters": false,
          "preferences": false,
          "browserVerification": false,
          "imageUrlResolution": false
        }
      },
      "package": {
        "packageVersion": 1,
        "url": "https://raw.githubusercontent.com/manga-happiness/extensions/master/releases/pt.example/1.0.0/source.tar.gz",
        "bytes": 2048,
        "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      }
    }
  ]
}
```

- `name` is required, at most 160 characters; the application shows it on the repository card.
- An index holds at most 10,000 offers and one offer per source ID. A package with several sources gets one offer per source, all with the same URL, size and hash.
- `url` is an absolute HTTPS URL without credentials, query or fragment. `bytes` is the archive size and `sha256` the lowercase SHA-256 of those bytes.
- Source IDs are stable strings of 1–200 ASCII letters, digits, dots, underscores or hyphens. `version` is strict SemVer 2.0.0.

Publish every archive before the index that points to it. The bytes at a published URL never change: a changed package gets a new version and a new URL.

## Package

A package is a gzip-compressed tar archive (`packageVersion: 1`) with:

- `sources.json`: `{ "sources": [<manifest>, …] }`, one manifest per source, all with the same version and entrypoint;
- the bundled ESM entrypoint, which exports `sources: { [id]: { manifest, createSource } }`;
- `LICENSE`, plus `THIRD_PARTY_NOTICES.md`, `PORT_NOTES.md` and the `LICENSES/` texts they cite for an adapted source.

Archive paths use `/` and portable ASCII segments; absolute paths, backslashes, `.`/`..` segments and links are refused. The host supplies the SDK (`@manga-happiness/extractor-sdk`); every other dependency is bundled. Installation never runs scripts, resolves dependencies or compiles code.

`manifestVersion` covers the manifest format and the SDK execution API together. Adapted sources also declare `upstream` (`repository`, `revision`, `path`, `license` and an optional `sourceId`).

## Build a catalog with these tools

```sh
npm run package:sources
node scripts/publish.mjs --name "My sources" --base-url https://example.org/catalog/ --destination dist/publication
```

`dist/publication` then holds `index.json` and `releases/<package>/<version>/source.tar.gz`, ready to upload as static files. Upload the packages first, then the index.

## The Manga Happiness catalog

The publish workflow of this repository writes to `manga-happiness/extensions`. Besides the index and the packages, that repository keeps `publication.json`:

```json
{
  "formatVersion": 1,
  "sourceCommit": "<commit of extensions-source of the last publication>",
  "retired": { "releases/pt.example/1.0.0/source.tar.gz": "2027-01-01" }
}
```

- `sourceCommit` is the base of the next run: the checks cover the sources changed since it.
- `retired` records the day a package left the index. The daily maintenance deletes it 30 days later, so an instance with an older index can still install what that index offers.
- A manual maintenance run can compact the catalog history into one commit; every path and every byte stays the same.
