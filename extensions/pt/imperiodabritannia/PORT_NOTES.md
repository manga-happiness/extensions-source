# Sagrado Império da Britannia port notes

Reference: Keiyoushi `src/pt/imperiodabritannia` and `lib-multisrc/mangotheme` at
`ef952a64df831c33c29c276d9c283b4cd7633ce1`, under Apache-2.0. The TypeScript files identify their
origin/modifications; the package carries this source's THIRD_PARTY_NOTICES.md
and exact license terms.

Upstream identity:

- `pt.imperiodabritannia`: `upstream.sourceId` `7355004027880350247`, the explicit upstream `id = 7355004027880350247`.

## Port

The source composes the `platforms/standalone/mangotheme/v1` port of `lib-multisrc/mangotheme` with the
`ImperioDaBritannia.kt` overrides:

- `baseUrl` `https://imperiodabritannia.net`, `apiUrl` `https://api.imperiodabritannia.net/api`,
  `cdnUrl` `https://cdn.imperiodabritannia.net`, web path `manga` and the upstream `encryptionKey`.
- Headers: `X-API-Token`, `X-Brit-Cache: true` and `X-Noencryptionbritta: 1` on every request of the
  platform. The token is read lazily, once per source instance, as upstream: the home page's first
  `link[href*=env]`, then the `apiToken` template literal of that script. A page without the link or
  a script without the token gives an empty token, as upstream; an HTTP failure is `HTTP_ERROR` and
  the next operation tries again.
- Filters: the upstream status, format and tag options (`ImperioDaBritanniaFilters.kt`).
- Capabilities: popular, latest, static filters, image URL resolution and the offline upstream
  identity. No preferences (the platform login is off for this source) and no browser verification.
- Identity: backup works `/obra/{id}?slug={slug}` become the work `{id}` with `metadata.slug`, and
  chapters `/obra/{id}/capitulo/{number}?slug={slug}` become the chapter `{number}`; the reverse
  conversion rebuilds the same URLs. Other forms are unmatched.

Rate limit: 2 requests per second, from the platform. Fixtures are synthetic (see `fixtures/README.md`).
