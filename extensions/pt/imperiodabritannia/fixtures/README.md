# Sagrado Império da Britannia controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`ef952a64df831c33c29c276d9c283b4cd7633ce1` (`src/pt/imperiodabritannia` and
`lib-multisrc/mangotheme`). They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included; the API token is an invented placeholder.

- `home.html`: a home page linking the env script (`link[href*=env]`).
- `env-script.txt`: a minified env script carrying the `apiToken` template literal (plain text so
  formatters keep it minified).
- `details.json`, `pages.json`: work details with chapters and a chapter's pages.
