# MangaFire controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`8f3b1eaca08074f3f7d10cc036d6a4339461ee6f`. They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included.

Files: `titles.json` (title list), `tags.json` (author/artist lookup), `details.json`
(title details with rating, year, alternative titles and a `links` list),
`details-without-links.json` (a title whose `links` list is empty and whose
rating has no votes), `chapters-page1.json`/`chapters-page2.json` (paged chapters),
`volumes.json`, `pages.json`, `captcha.json` (the 403 body of the WAF
captcha) and `key-retired.json` (the 403 body once the site retired its keys), all in the `/api/v2/` shape and served unencrypted; tests encrypt them
the way the site marks `x-enc: 1`. Hosts under `.test` and every title, name and
synopsis are invented.
