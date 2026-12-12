# MANGA Plus standalone extractor

Public export: `sources` from `@manga-happiness/mangaplus`, a record keyed by
source ID whose entries are `{ manifest, createSource }`. All languages are
published together in one package (`all.mangaplus`), with one index offer per
source: `en.mangaplus`, `es.mangaplus`, `fr.mangaplus`, `id.mangaplus`,
`pt.mangaplus` (`pt-BR`), `ru.mangaplus`, `th.mangaplus`, `vi.mangaplus` and
`de.mangaplus`. See `PORT_NOTES.md` for the pinned Apache-2.0
reference and deliberate adaptations.

From the repository root (Windows/Linux):

```sh
npm ci --ignore-scripts
npm run build
npm run test --workspace @manga-happiness/mangaplus
npm run smoke --workspace @manga-happiness/mangaplus -- --source en.mangaplus --query "One Piece"
```

The smoke script performs search, details/chapters, page listing and one
decrypted binary image for the selected source. It starts no application
services. Reports go under `.build/standalone-smoke/`; a blocked stage has exit
code 2. Fixture success is never recorded as real-site success. Smoke attempts use
fresh temporary sessions and discard them afterwards unless `--keep-session` is
explicit. Local cleanup does not reset server-side/IP cooldowns.

Preferences: `imageResolution` (`low`, `high`, `super_high`; default
`super_high`), `splitImage` (default `true`) and `subtitleOnly` (default `false`).
Filters: `type` (`serializing`, `completed`, `one-shot`) and the dynamic `genre`
list returned by `getFilters`. A text query with default filters searches every
title; any other combination searches the selected type.
