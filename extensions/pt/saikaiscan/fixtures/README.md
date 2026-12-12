# Saikai Scan controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`ef952a64df831c33c29c276d9c283b4cd7633ce1`. They are deterministic contract/parsing fixtures, not captured
evidence of current website availability. No credentials or downloaded manga
content are included.

- `stories.json`, `latest.json` and `story.json` follow `PaginatedStories`
  (`Result<List<Story>>` with `Meta`), `release.json` follows `ReleaseResult`
  and `genres.json` follows `GenresResult`, all from `Dto.kt`.
