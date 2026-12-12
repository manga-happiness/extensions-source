# Mugiwaras Oficial controlled fixtures

Synthetic responses following the pages and DTOs of `lib-multisrc/aurora` at Keiyoushi commit
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, addressed to `mugiwarasoficial.org`: catalogue and latest pages with
Next.js flight pushes, a work page with `ComicSeries` JSON-LD and chapter list, an RSC chapter response whose page
URLs were encrypted offline with the invented key in `key.json` (they decrypt to `urls.json`). Titles, slugs, IDs
and URLs are invented. They are deterministic contract/parsing fixtures, not captured evidence of current website
availability. No credentials or downloaded manga content are included.

The HTML pages are raw fixtures: `<!-- prettier-ignore -->` keeps their scripts byte for byte (split pushes, escaped
JSON), which the parser reads as the site sends them.
