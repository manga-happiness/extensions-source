# MangaFire controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`ef952a64df831c33c29c276d9c283b4cd7633ce1`. They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included.

Files: `titles.json` (title list), `tags.json` (author lookup), `details.json`
(title details), `chapters-page1.json`/`chapters-page2.json` (paged chapters),
`volumes.json`, `pages.json` and `captcha.json` (the 403 body of the WAF
captcha). Hosts under `.test` and every title, name and synopsis are invented.
