# Third-party notices

The root MIT license applies to original Manga Happiness code. It does not
replace the terms of adapted upstream code or bundled dependencies.

## Keiyoushi extensions-source

- Upstream: https://github.com/keiyoushi/extensions-source
- Reference: `ef952a64df831c33c29c276d9c283b4cd7633ce1`
- Paths: `src/pt/mangalivre/` (ToonLivre), `src/pt/mangaflix/` (MangaFlix),
  `src/all/mangaplus/` (MANGA Plus by SHUEISHA) and
  `core/src/main/kotlin/keiyoushi/network/XorInterceptor.kt` (MANGA Plus image decryption).
- Attribution: Keiyoushi extensions-source and its contributors, including the
  Tachiyomi extensions contributors whose work the project continues.
- Terms: Apache License 2.0; the exact upstream license is retained in
  `LICENSES/Keiyoushi-Apache-2.0.txt`.
- Adaptations: TypeScript ports of discovery, metadata, page acquisition,
  and reader verification behavior, replacing Android APIs with SDK capabilities.
  Each adapted file must identify the upstream path/revision and modifications.

## Komikku

- Upstream: https://github.com/komikku-app/komikku
- Reference: `290267dd4c99f5b46812240fb0e4bc6b3ee8c562`
- Paths: `core/common/src/main/kotlin/tachiyomi/core/common/util/system/ImageUtil.kt`
  and `app/src/main/java/eu/kanade/tachiyomi/data/download/Downloader.kt`.
- Attribution: Komikku and Tachiyomi contributors.
- Terms: Apache License 2.0; the exact upstream license is retained in
  `LICENSES/Komikku-Apache-2.0.txt`.
- Adaptations: JVM image processing with a configured server target
  height, integer aspect-ratio classification, ordered equal-height parts,
  preservation of animations, and JPEG output. No Android UI is included.

Neither reference has a root `NOTICE` file at the pinned revision (GitHub contents
API checked during bootstrap). Preserve any additional notices found in adapted
subdirectories/files. Retain upstream copyright/license notices verbatim where
present. Describe modifications prominently in adapted source files. Apache-2.0
adaptations are not represented as exclusively MIT.

## Distribution

Source packages from this repository do not carry this file. Each one carries
the root `LICENSE`, its source's own `THIRD_PARTY_NOTICES.md` and `PORT_NOTES.md`,
and only the `LICENSES/` texts those notices cite. The rest of this file records
the application's distribution terms: every application distribution must contain `LICENSE`, this file, and the entire `LICENSES/`
directory. Run `node scripts/package-notices.mjs <distribution-directory>` as a
packaging step; the script fails if a required notice is missing. Backend and
container packaging must invoke/include this same bundle.

The packaging script also copies license/NOTICE files for every external
production npm entry in the root lockfile, including nested versions, into
`third-party/npm/` and records names/versions/SPDX terms in `npm-inventory.json`.
It fails if an installed version differs or license text is absent. The container
images carry this bundle under `/app/distribution/`; JVM dependencies retain their
original embedded license/NOTICE files inside the Spring executable JAR.

## TypeScript, UI and browser libraries

The production npm inventory currently contains 33 entries. Principal components:

| Components                        | Version       | Terms                                                        |
| --------------------------------- | ------------- | ------------------------------------------------------------ |
| Angular / CDK                     | 22.3.0        | MIT                                                          |
| Optimus UI and companion packages | 2.0.2         | MIT                                                          |
| RxJS                              | 7.8.2         | Apache-2.0                                                   |
| noVNC                             | 1.7.0         | MPL-2.0 core; bundled portions have their own retained terms |
| Playwright / Playwright Core      | 1.65.1        | Apache-2.0, Microsoft and Puppeteer notices retained         |
| ws                                | 8.23.0        | MIT                                                          |
| tough-cookie                      | 6.1.0         | BSD-3-Clause                                                 |
| undici                            | 8.13.1        | MIT                                                          |
| parse5                            | 8.1.1         | MIT                                                          |
| entities                          | 9.0.0         | BSD-2-Clause                                                 |
| Ajv                               | 8.20.0        | MIT                                                          |
| Zod                               | 4.6.7         | MIT                                                          |
| tslib                             | 2.8.1 / 2.9.1 | 0BSD                                                         |

noVNC is unmodified. Its complete installed npm source, AUTHORS, nested license
texts and vendor source are included in `third-party/novnc-source/`. The Angular
application also serves that same source at `/third-party/novnc/`. This preserves
MPL corresponding-source access without relicensing noVNC as MIT. Individual
vendor/file notices remain in their source files.

## JVM libraries

The executable JAR includes Kotlin stdlib/reflect 2.4.21 and JetBrains annotations
13.0 (Apache-2.0); Spring Boot 4.2.0 and Spring Framework 7.1.0 (Apache-2.0);
Jackson 3.1.8 and annotations 2.21 (Apache-2.0, including embedded parser notices);
Tomcat 11.0.27, Micrometer 1.18.0, Commons Logging 1.4.0, SnakeYAML 2.7 and
JSpecify 1.0.1 (Apache-2.0); SLF4J 2.0.20 (MIT); SQLite JDBC 3.54.1.0
(Apache-2.0 and retained Zentus BSD terms, SQLite public domain); and Jakarta
Annotations 3.0.0 (EPL-2.0 with upstream secondary-license notice retained).
JetBrains, Spring, Apache, FasterXML, Eclipse and other upstream attributions
remain applicable. The pinned Apache-2.0 text in `LICENSES/` covers the standard
license; dependency-specific notices embedded in JARs remain intact.

Logback Classic/Core 1.6.6 is used under its EPL-2.0 option. Its exact upstream
dual-license notice and the EPL text are in `LICENSES/Logback-NOTICE.txt` and
`LICENSES/EPL-2.0.txt`. It is unmodified. Packaging includes both corresponding
source JARs from Maven Central, checks their pinned SHA-256 hashes, and records
them under `third-party/jvm-sources/`. Upstream: <https://github.com/qos-ch/logback>.

## Container platform

The server uses Node.js 26.13.0/npm 12.2.2 and Eclipse Temurin OpenJDK 25.0.2+10.
Node/npm terms and the JRE `legal/` tree remain in the images and are copied into
the distribution bundle. OpenJDK has GPL-2.0 with the Classpath Exception and
additional component notices; it is a separate unmodified runtime.

The runner installs Debian Chromium **156.0.8078.79-1~deb12u1** and controls it
with Playwright. It does not install the Playwright-downloaded Chrome/Widevine
bundle. Chromium's Debian copyright file preserves its BSD and third-party terms.
Display components are Debian Xvfb 2:21.1.7-3+deb12u13 (X.Org/component terms),
Openbox 3.6.1-10 (GPL-2.0-or-later and retained portions), x11vnc 0.9.16-9
(GPL-2.0), websockify 0.10.0+dfsg1-4+b1 (LGPL-3.0 and retained portion licenses),
and tini 0.19.0-1+b3 (MIT/Expat).

`infra/capture-platform-notices.sh` captures the actual installed Debian package
and source-package versions, all `/usr/share/doc/*/copyright` files and common
license texts under `third-party/platform/`. This inventory, not the examples
above, is authoritative for each rebuilt image. The platform programs run as
separate processes; their copyleft terms do not change the original application
license. The project supplies Docker build recipes for local installations.
Redistributors of platform binaries must also provide the corresponding sources
or applicable source offer under those packages' terms; retain the captured source
package/version inventory and obtain sources from the Debian repositories/snapshot
matching the build. These platform source archives are not represented as bundled
by the application notice script.

## TwelveMonkeys ImageIO

The JVM includes TwelveMonkeys ImageIO WebP support, version 3.12.0, under the
BSD 3-Clause License. Copyright (c) 2008-2020, Harald Kuhr. Its license is included
in `LICENSES/TwelveMonkeys-BSD-3-Clause.txt` and distributed with backend artifacts.
Upstream: <https://github.com/haraldk/TwelveMonkeys/tree/twelvemonkeys-3.12.0>.
