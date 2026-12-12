# MangaFire controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`755aba3059995425eeab7353ea83990c944e5032`. They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included.

Files: `titles.json` (title list), `tags.json` (author lookup), `details.json`
(title details with rating, year, alternative titles and a `links` object),
`details-without-links.json` (a title whose `links` is an empty array and whose
rating has no votes), `chapters-page1.json`/`chapters-page2.json` (paged chapters),
`volumes.json`, `pages.json` and `captcha.json` (the 403 body of the WAF
captcha). Hosts under `.test` and every title, name and synopsis are invented.
