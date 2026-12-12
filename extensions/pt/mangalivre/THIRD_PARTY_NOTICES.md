# Third-party notices: ToonLivre (`pt.toonlivre`)

This package contains only the notices and license texts that apply to it. The
MIT license in `LICENSE` covers original Manga Happiness code; it does not
replace the terms of the adapted upstream code below.

## Keiyoushi extensions-source

- Upstream: https://github.com/keiyoushi/extensions-source
- Reference: `755aba3059995425eeab7353ea83990c944e5032`; the reader collector and
  page validation keep code adapted from `ef952a64df831c33c29c276d9c283b4cd7633ce1`
  (`ReaderVerificationActivity.java` and the page filtering of `MangaLivre.kt`,
  both removed upstream since).
- Paths: `src/pt/mangalivre/`; the description builder adapts
  `core/src/main/kotlin/keiyoushi/utils/Markdown.kt`.
- Attribution: Keiyoushi extensions-source and its contributors, including the
  Tachiyomi extensions contributors whose work the project continues.
- Terms: Apache License 2.0; the exact upstream license is retained in
  `LICENSES/Keiyoushi-Apache-2.0.txt`.
- Adaptations: TypeScript port of discovery, filters, metadata, page acquisition
  and reader verification, replacing Android APIs with SDK capabilities.
  Each adapted file identifies the upstream path/revision and its
  modifications; `PORT_NOTES.md` describes the port.

The pinned reference has no root `NOTICE` file. Upstream copyright and license
notices are retained verbatim where present. These Apache-2.0 adaptations are not
represented as exclusively MIT.
