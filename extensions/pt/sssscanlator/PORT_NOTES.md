# Yomu Comics port notes

Reference: Keiyoushi `src/pt/sssscanlator` at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

Upstream identity:

- `pt.yomucomics`: `upstream.sourceId` `1497838059713668619`, the explicit upstream `id = 1497838059713668619`.

Port:

- `src/source.ts` ports `YomuComics.kt` and `Dto.kt`; `src/filters.ts` ports
  `Filters.kt` (sort, type and status values and labels, and the genre filter
  whose choices come from `/genres`, cached for five minutes). Search validation
  accepts any genre text so a search needs no genre request first.
- Every call reads the dedicated API `https://yomu.tauruus.com`, limited to 5
  requests/second on that host only, as upstream. Popular and latest are
  `/list?sort=popular|newest`; search sends `q` and every non-empty filter, with
  `sort=newest` by default, as the upstream first choice.
- Details and chapters come from one `/manga/<slug>` response; the port only
  requests it when an update flag asks for it. The chapter ID is the textual
  chapter number (`number.toString().removeSuffix(".0")`), because pages are
  read by work and number (`/chapter/<slug>/<number>`); the API chapter id is
  kept in metadata (`apiId`) for exports. A repeated number keeps the first
  chapter. Dates come from `releaseAt` (with an explicit offset) or else from
  `releaseDate` `dd/MM/yyyy` at midnight in Brasília (UTC-03:00).
- An empty page list, a changed payload, a challenge or an HTTP failure is a
  typed `SourceError`, never an empty result. Images stream through the SDK
  with the site referer.
- Not ported: `getMangaByUrl` (deep links); the application has no deep-link
  entry. The offline identity in `src/identity.ts` covers the same URL forms.

Identity conversion: works are `/obra/<slug>` now and were `/manga/<slug>/`
under the earlier MangaThemesia site; chapters were
`/<slug>-capitulo-<number>/` (`-10-5` is 10.5) and `/ler/<slug>/<number>` is the
site reader. URLs may be relative or on `yomu.com.br`, `yomucomics.com`,
`ssstoons.com` or `sssscanlator.com.br`, the hosts in the history of the
upstream path. The current upstream chapter URL is an opaque API id, which
converts by number when the backup has one and is unmatched otherwise. Exports
use `/obra/<slug>` and the recorded `apiId` (or `null` without one).
