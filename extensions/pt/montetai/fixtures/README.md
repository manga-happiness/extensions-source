# Monte Tai controlled fixtures

Synthetic responses following the pages and DTOs at Keiyoushi commit
`ef952a64df831c33c29c276d9c283b4cd7633ce1` (`lib-multisrc/madara` with the Monte Tai details selectors and
the `mt_get_summary_chapters` DTO of `MonteTaiDto.kt`). They are deterministic contract/parsing fixtures,
not captured evidence of current website availability. No credentials or downloaded manga content are
included.

- `archive.html`: `madara_load_more` fragment.
- `details.html`: work page with the `mtx-*` layout and the nonce script.
- `chapters.json`: `mt_get_summary_chapters` response.
- `chapter.html`: list reader.
