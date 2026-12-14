# Writing a source

A source is a workspace under `extensions/<language>/<name>/` (`all` for a site in several languages). It depends only on the Manga Happiness SDK (`@manga-happiness/extractor-sdk`) and, when the site runs common software, on a platform under `platforms/<family>/<name>/v<major>/`. The SDK reference is its README, installed at `node_modules/@manga-happiness/extractor-sdk/README.md`.

## Layout

```text
extensions/pt/example/
  package.json          name, the exact SDK version and any platform it uses
  tsconfig.json         extends ../../../tsconfig.node.json
  src/manifest.ts       the manifest, with the version of the package
  src/source.ts         the source
  src/index.ts          exports { manifest, createSource } (or `sources` for several languages)
  src/*.test.ts         tests against the fixtures
  fixtures/             saved pages and responses of the site
  README.md
```

An adaptation of a Keiyoushi extension also has `upstream.json`, `THIRD_PARTY_NOTICES.md` and `PORT_NOTES.md`; create it with the conversion workflow in [CONTRIBUTING.md](../CONTRIBUTING.md) instead of by hand. An original source is MIT and has none of them.

## The source

`createSource(context)` returns an object with the SDK methods (`getPopularManga`, `getSearchManga`, `getMangaUpdate`, `getPageList`, `getImage`, …) for the capabilities its manifest declares. Every request goes through `context.http`; the host owns the User-Agent, cookies, rate limits and challenge recovery, so a source never sets them. Parse HTML with the SDK helpers (`parseHtml`, `selectAll`, `selectFirst`, `htmlText`, `htmlAttribute`), keep IDs as strings and return images as streams with `fetchImage`. Fail with a typed SDK error instead of returning an empty result.

Say what each request is for with `destination`: `'document'` to open a page, `'empty'` for an API call, `'image'` for an image (`fetchImage` and the default `getCover` already do), and `initiator` for the page that makes it when it is not the `Referer`. The host then sends the fetch metadata a browser sends (`Sec-Fetch-*`, `Upgrade-Insecure-Requests`, the browser `Accept`) and the `Referer` as a browser would, so a source never writes those headers. Sites behind Cloudflare often challenge a page fetched as an API call or refuse an image without image metadata.

## Tests

Tests run against saved fixtures with an injected transport and clock, never against the site:

```sh
npm run test --workspace @manga-happiness/example
node scripts/check-sources.mjs --sources extensions/pt/example
```

The second command type-checks, tests and packages the source with its platform, as the CI does. Before a pull request, run the full `npm test`.

## Try it against the site

The testkit runs one method of a source:

```sh
npm run extractor -- --factory ./extensions/pt/example/dist/index.js --method getSearchManga --input search.json
```

For a real smoke test, `scripts/smoke-source.mjs` uses a disposable session and browser profile on every attempt and removes them afterwards. Copy `docs/examples/standalone-runtime.example.json`, set `sourceId`, and run:

```sh
npm run build --workspace @manga-happiness/example
node scripts/smoke-source.mjs --source pt.example --runtime-config .build/runtime.json --output .build/smoke
```

`--keep-session` keeps the session only when you ask for it. If the site imposes a cooldown, stop instead of retrying in a loop. Never commit cookies, sessions or browser profiles.

## Versions

Every source starts at `1.0.0`. A published version never changes its bytes, so any change that alters the package (the bundled code, its platform, the manifest, the notices) needs a new version in `src/manifest.ts`. `npm run version:bump` compares the changed sources with the published catalog and raises the patch of each package whose bytes would differ. The checks fail when a published version would change.

The root `package.json` pins the three contracts to the same exact npm version. The packager uses the SDK version without its prerelease suffix as `minimumSdk` in the source declaration and bundle. For example, pinning `1.1.0-edge.26` requires a runner with SDK `1.1.0` or newer.

A source ID that was published never disappears or changes. To remove a source on purpose, list its ID in `retired-sources.json` with the reason; a retired ID is never used again.
