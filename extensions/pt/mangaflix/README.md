# MangaFlix standalone extractor

Public factory: `createSource` from `@manga-happiness/mangaflix`. Identity:
`pt.mangaflix`, language `pt-BR`. See `PORT_NOTES.md` for the pinned Apache-2.0
reference and deliberate parsing adaptations.

From the repository root (Windows/Linux):

```sh
npm ci --ignore-scripts
npm run build
npm run test --workspace @manga-happiness/mangaflix
npm run smoke --workspace @manga-happiness/mangaflix -- --query "One Piece"
```

The smoke script directly imports this factory, then performs search, details /
chapters, page listing and one binary image. It starts no application services.
Reports and private method artifacts go under `.build/standalone-smoke/`; a blocked
stage has exit code 2, and later stages are explicitly marked not reached. Fixture
success is never recorded as real-site success.

For browser recovery and optional FlareSolverr:

```sh
npm run smoke --workspace @manga-happiness/mangaflix -- --runtime-config docs/examples/standalone-runtime.example.json --query "One Piece"
```

The config source ID must be `pt.mangaflix`. See [the guide to writing a source](../../../docs/writing-a-source.md#try-it-against-the-site) for identity/proxy policies and clearance transfer limits.
Config/output CLI paths are resolved from the repository root; paths inside the
config are relative to its file.

Smoke attempts use fresh temporary sessions/profiles and discard them in `finally`,
including failures or cancellation. Configured saved sessions are ignored unless
`--keep-session` is explicitly supplied. Reports record the cleanup outcome.
Local cleanup does not reset server-side/IP cooldowns.

Individual methods are available through the testkit:

```sh
npm run extractor -- --factory @manga-happiness/mangaflix --method getSearchManga --input search.json
```

`search.json` can contain `{ "page": 1, "query": "One Piece" }`. Search can be the
first call; genres load lazily. `getFilters` supplies the dynamic genre choices.
For direct import without browser recovery, `createSource()` supplies the SDK
memory context and returns typed blocks when external access is unavailable.
