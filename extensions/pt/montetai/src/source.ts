// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/montetai (MonteTai.kt, MonteTaiDto.kt) and lib-multisrc/madara,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript port on the public SDK through the madara platform with the upstream overrides; the
// `mt_get_summary_chapters` loader validates its JSON and reports typed errors.
import { createMadaraSource } from '@manga-happiness-sources/platform-wordpress-madara-v1';
import type { MadaraChapterLoader } from '@manga-happiness-sources/platform-wordpress-madara-v1';
import { selectFirst, SourceError } from '@manga-happiness/extractor-sdk';
import type { Chapter, SourceFactory, SourceManifest } from '@manga-happiness/extractor-sdk';

export const BASE_URL = 'https://montetaiscanlator.xyz';

const NONCE = /(?:nonce"[^"]+")([^"]+)/;

interface ChapterDto {
  url?: unknown;
  title?: unknown;
  meta?: unknown;
}

/** Script data of an element; `htmlText` skips scripts. */
const scriptData = (element: { children?: unknown[] } | undefined) =>
  ((element?.children ?? []) as Array<{ value?: unknown }>).map((child) => (typeof child.value === 'string' ? child.value : '')).join('');

/** Upstream `fetchChapters`: the chapter summary of the platform's `admin-ajax.php` action, signed by the page nonce. */
const chapterLoader: MadaraChapterLoader = {
  needsDocument: true,
  async load(request) {
    const url = `${request.baseUrl}/wp-admin/admin-ajax.php`;
    const script = scriptData(request.document ? selectFirst(request.document, '#mt-header-js-js-extra') : undefined);
    const nonce = NONCE.exec(script)?.[1];

    if (!nonce) {
      throw new SourceError('INVALID_RESPONSE', 'Monte Tai chapter nonce is missing', { url: `${request.baseUrl}${request.mangaPath}` });
    }

    if (!request.postId) {
      throw new SourceError('INVALID_RESPONSE', 'Monte Tai work page has no post ID', { url: `${request.baseUrl}${request.mangaPath}` });
    }

    const body = new URLSearchParams({ action: 'mt_get_summary_chapters', nonce, manga_id: request.postId });
    const text = await request.fetchText(
      {
        url,
        method: 'POST',
        headers: { ...request.xhrHeaders(request.mangaPath), Accept: 'application/json, */*' },
        body: body.toString(),
      },
      request.options,
    );
    let rows: unknown;

    try {
      rows = (JSON.parse(text) as { data?: { rows?: unknown } } | null)?.data?.rows;
    } catch {
      throw new SourceError('INVALID_RESPONSE', 'Monte Tai chapter list is not JSON', { url });
    }

    if (!Array.isArray(rows)) throw new SourceError('INVALID_RESPONSE', 'Monte Tai chapter list changed', { url });

    return (rows as ChapterDto[]).map((row): Chapter => {
      if (typeof row?.url !== 'string' || typeof row.title !== 'string') {
        throw new SourceError('INVALID_RESPONSE', 'Monte Tai chapter entry changed', { url });
      }

      const chapter = request.chapter({
        url: row.url,
        name: row.title.trim(),
        date: typeof row.meta === 'string' ? row.meta : undefined,
        // Upstream `getChapterUrl` is the site origin followed by the chapter's own path.
        keepPath: true,
      });

      if (!chapter) throw new SourceError('INVALID_RESPONSE', 'Monte Tai chapter URL is not on the site', { url });

      return chapter;
    });
  },
};

/** Monte Tai: the madara platform with its own details selectors and AJAX chapter summary. */
export const createMonteTaiSource = (manifest: SourceManifest): SourceFactory =>
  createMadaraSource(manifest, {
    baseUrl: BASE_URL,
    language: 'pt-BR',
    chapterDateFormat: 'dd/MM/yyyy',
    chapterDateLocale: 'pt',
    pageSize: 16,
    requestsPerSecond: 3,
    selectors: {
      detailsThumbnail: '.mtx-cover img',
      detailsAuthor: '.mtx-side-item:contains(Autor) .mtx-side-value',
      detailsArtist: '.mtx-side-item:contains(Artista) .mtx-side-value',
      detailsGenre: '.mtx-chip-list a',
      detailsDescription: '.mtx-synopsis',
      detailsStatus: '.mtx-pill-status',
    },
    chapterLoader,
    upstreamChapterUrlForm: 'path',
  });
