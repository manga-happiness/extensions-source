// SPDX-License-Identifier: Apache-2.0
// Adapted from ReaderVerificationActivity.java, Keiyoushi/Tachiyomi contributors,
// ef952a64df831c33c29c276d9c283b4cd7633ce1. Changes: shared response metadata,
// current canvas-reader manifests, scoped authorization and explicit cleanup.
// Upstream removed this activity at 755aba3059995425eeab7353ea83990c944e5032 for a
// Turnstile token helper the SDK has no counterpart for; the site's own reader passes
// Turnstile in the browser and this collector observes its access response.
import { SourceError } from '@manga-happiness/extractor-sdk';
import type { Chapter, OperationOptions, SourceContext } from '@manga-happiness/extractor-sdk';
import { normalizeChapterImage, normalizedPages } from './pages.js';
import { checkReaderScope, parseReaderAccess, record, READER_API, READER_SITE } from './reader-data.js';
import type { ReaderResult, ReaderScope } from './reader-data.js';

export async function collectReader(
  context: SourceContext,
  chapter: Chapter,
  mangaId: string,
  chapterNumber: string,
  scope: ReaderScope,
  options: OperationOptions = {},
): Promise<ReaderResult> {
  if (!context.browser) {
    throw new SourceError('READER_VERIFICATION_REQUIRED', 'Reader verification required', {
      url: chapter.url,
      reference: { mangaId, chapterId: chapter.id, chapterNumber },
    });
  }

  return context.browser.resolve<ReaderResult>({
    url: chapter.url,
    origin: READER_SITE,
    reason: 'Reader verification required',
    reference: { mangaId, chapterId: chapter.id, chapterNumber },
    timeoutMs: 120000,
    ...(options.operationId ? { operationId: options.operationId } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    async collect(page, signal) {
      const found = new Set<string>();
      let changedAt = context.clock.now();
      const deadline = changedAt + 120000;
      let manifest: ReaderResult | undefined;
      let failure: unknown;
      const add = (candidate: string) => {
        const url = normalizeChapterImage(candidate, mangaId, chapterNumber);

        if (!url) return false;
        if (!found.has(url)) {
          found.add(url);
          changedAt = context.clock.now();
        }

        return true;
      };
      const stopResponses = page.observeResponses?.(
        { urlPrefix: `${READER_API}/chapter/access`, maxBodyBytes: 256 * 1024, maxResponses: 16 },
        (response) => {
          if (
            response.url !== `${READER_API}/chapter/access` ||
            response.requestUrl !== response.url ||
            response.requestMethod !== 'POST'
          ) {
            return;
          }

          const request = record(response.requestJson);

          if (request.mangaId !== mangaId || request.chapterId !== chapter.id || response.status !== 200) return;

          try {
            if (response.error) {
              throw new SourceError('INVALID_RESPONSE', 'Reader access metadata could not be collected', {
                observationError: response.error,
              });
            }

            manifest = parseReaderAccess(response.json, chapter, mangaId, chapterNumber, scope, context.clock.now());
          } catch (error) {
            failure = error;
          }
        },
      );
      const stopResources = page.observeResources((resource) => {
        const url = new URL(resource.url);

        // The SDK will resolve authorized handles; do not consume them in the UI first.
        if (
          url.origin === READER_SITE &&
          (/^\/api\/reader\/p\/[A-Za-z0-9_-]{43}$/.test(url.pathname) ||
            url.pathname.startsWith(`/api/reader/chapter/${encodeURIComponent(mangaId)}/${encodeURIComponent(chapter.id)}/page/`))
        ) {
          return true;
        }

        return add(resource.url);
      });

      try {
        await page.goto(chapter.url, signal);

        for (;;) {
          signal.throwIfAborted();

          if (failure) throw failure;
          if (manifest !== undefined) return manifest;

          for (const url of await page.imageUrls()) add(url);

          if (found.size && context.clock.now() - changedAt >= 1000) return normalizedPages([...found], mangaId, chapterNumber);
          if (context.clock.now() >= deadline) throw new SourceError('INTERVENTION_EXPIRED', 'ToonLivre reader verification timed out');
          await context.clock.sleep(500, signal);
        }
      } finally {
        stopResources();
        stopResponses?.();
      }
    },
    validate(result) {
      if (Array.isArray(result)) return result.length > 0 && normalizedPages(result, mangaId, chapterNumber).length === result.length;
      checkReaderScope(result, scope, context.clock.now());

      return (
        result.mangaId === mangaId &&
        result.chapterId === chapter.id &&
        result.chapterNumber === chapterNumber &&
        result.readerUrl === chapter.url &&
        result.pageCount > 0
      );
    },
  });
}
