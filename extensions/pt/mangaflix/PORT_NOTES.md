# MangaFlix port notes

Reference: Keiyoushi `src/pt/mangaflix` at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. The TypeScript files
identify their origin/modifications; the package carries this
source's THIRD_PARTY_NOTICES.md and exact license terms.

The port preserves browse/most-read, pt-br latest/search, dynamic genres,
20-item genre pagination, details, chapter IDs/scans/names and API image order.
The genre control is a single selection, matching the upstream request's use of
the first checked genre. Search can load genres on its first call. If optional
genre loading fails, results declare unresolved genre IDs in opaque metadata;
filter loading remains an explicit recoverable error.

Deliberate adaptations: timestamps carrying `Z` are parsed as UTC instants,
correcting the upstream formatter's literal-Z/São-Paulo ambiguity. ISO offsets
are also normalized to UTC; timezone-free dates are rejected. Update flags avoid
unrequested network/detail/chapter work. Textual IDs and numbers survive JSON;
images use cancellable SDK streams and source Referer. Empty page lists and
challenge HTML are errors rather than completed chapters.

Fixtures are synthetic responses based on the pinned DTOs. Real-site smoke
evidence is recorded separately by the standalone smoke task.

Upstream identity: the manifest declares `upstream.sourceId` `6813136769153267900`,
the Tachiyomi source ID of the pinned extension computed by the Keiyoushi build
formula (first 8 MD5 bytes of `mangaflix/pt-BR/1`, sign bit cleared; source name
`MangaFlix`, `pt-BR`, default `versionId` 1). The offline `upstreamIdentity`
converts the upstream `/br/manga/{_id}` URLs of works and chapters exactly, using
the SDK `urlTemplateIdentity` helper, and never touches the network.
The source ID was confirmed against a real Komikku backup (2026-12-03), whose
MangaFlix works carry `6813136769153267900`; the fixtures use URLs from it.
