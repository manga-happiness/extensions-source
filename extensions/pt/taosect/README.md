# TaoSect standalone extractor

Public factory: `createSource` from `@manga-happiness/taosect`. Identity:
`pt.taosect`, language `pt-BR`. Original MIT code; HTML is read with the SDK
helpers (`parseHtml`, `selectAll`, `selectFirst`, `htmlText`, `htmlAttribute`).

From the repository root (Windows/Linux):

```sh
npm ci --ignore-scripts
npm run build
npm run test --workspace @manga-happiness/taosect
npm run smoke --workspace @manga-happiness/taosect -- --query "Takamine"
```

The smoke script directly imports this factory, then performs search, details /
chapters, page listing and one binary image. It starts no application services.
Reports and private method artifacts go under `.build/standalone-smoke/`; a blocked
stage has exit code 2, and later stages are explicitly marked not reached. Fixture
success is never recorded as real-site success.

For browser recovery and optional FlareSolverr, pass a runtime config whose source
ID is `pt.taosect`:

```sh
npm run smoke --workspace @manga-happiness/taosect -- --runtime-config docs/examples/standalone-runtime.example.json --query "Takamine"
```

See [the guide to writing a source](../../../docs/writing-a-source.md#try-it-against-the-site) for identity/proxy
policies and clearance transfer limits. Smoke attempts use fresh temporary
sessions/profiles and discard them in `finally`; saved sessions are ignored unless
`--keep-session` is explicitly supplied. Local cleanup does not reset
server-side/IP cooldowns.

Individual methods are available through the testkit:

```sh
npm run extractor -- --factory @manga-happiness/taosect --method getSearchManga --input search.json
```

`search.json` can contain `{ "page": 1, "query": "Takamine", "filters": { "category": "26" } }`.
`getFilters` lists the categories (WordPress `generos` term IDs). Popular works come
from the reader page; latest updates are not offered.

Mihon backups: the source is original MIT code but accepts backups of the
equivalent Keiyoushi extensions through `acceptedUpstreamSourceIds`:
`784276282691018699` (`Tao Sect`, the MD5 of `tao sect/pt-BR/1`; also the ID
used for exports) and `2254206691424219256` (the older `TaoSect`, MD5 of
`taosect/pt-BR/1`). The offline `upstreamIdentity` reads both URL forms
(`/projeto/<slug>/` and the older `projeto/<slug>/` with absolute reader URLs)
and exports the current one.
