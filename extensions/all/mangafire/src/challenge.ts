// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire/.../ChallengeSolverInterceptor.kt,
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: the shape-selecting captcha (403 `{"error":"captcha_required"}`) is resolved through the SDK
// browser verification (`SourceContext.browser.resolve`) by a person, never by an own WebView, OpenCV
// solver or injected script; concurrent requests share one verification, and the request is retried once.
import { SourceError } from '@manga-happiness/extractor-sdk';
import type { JsonObject, OperationOptions, SourceContext } from '@manga-happiness/extractor-sdk';

export const VERIFICATION_TIMEOUT_MS = 120000;

/** The JSON body the MangaFire WAF answers with a 403 when its captcha must be solved. */
export function isCaptchaRequired(status: number, body: string): boolean {
  if (status !== 403) return false;

  try {
    const value: unknown = JSON.parse(body);

    return typeof value === 'object' && value !== null && (value as Record<string, unknown>).error === 'captcha_required';
  } catch {
    return false;
  }
}

interface VerificationResult extends JsonObject {
  verified: true;
  pageUrl: string;
}

/**
 * Upstream solves the captcha in a WebView under a write lock and retries the request. Here a person
 * solves it in the runtime's managed browser: the collector waits until the site's own `/api/` calls
 * succeed, then the runtime synchronizes the browser cookies (`waf_pass`) into the shared session.
 */
export class CaptchaVerification {
  private pending: Promise<void> | undefined;

  constructor(
    private readonly context: SourceContext,
    private readonly site: string,
  ) {}

  /** Wait for a verification already running, or start one; never loops on its own. */
  async verify(pageUrl: string, options: OperationOptions = {}): Promise<void> {
    if (!this.pending) {
      this.pending = this.run(pageUrl, options).finally(() => {
        this.pending = undefined;
      });
    }

    const pending = this.pending;

    if (!options.signal) return pending;

    options.signal.throwIfAborted();

    return new Promise<void>((resolve, reject) => {
      const abort = () => reject(options.signal!.reason);

      options.signal!.addEventListener('abort', abort, { once: true });
      pending.then(resolve, reject).finally(() => options.signal!.removeEventListener('abort', abort));
    });
  }

  private async run(pageUrl: string, options: OperationOptions): Promise<void> {
    const { browser, clock } = this.context;
    const site = this.site;

    if (!browser) {
      throw new SourceError('INTERVENTION_REQUIRED', 'MangaFire requires its captcha to be solved in a browser', {
        url: pageUrl,
        reason: 'captcha_required',
      });
    }

    await browser.resolve<VerificationResult>({
      url: pageUrl,
      origin: site,
      reason: 'MangaFire captcha verification required',
      reference: { kind: 'mangafire-captcha', pageUrl },
      timeoutMs: VERIFICATION_TIMEOUT_MS,
      ...(options.operationId ? { operationId: options.operationId } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      async collect(page, signal) {
        if (!page.observeResponses) {
          throw new SourceError('UNSUPPORTED_CAPABILITY', 'The browser cannot observe MangaFire verification responses');
        }

        let passed = false;
        const deadline = clock.now() + VERIFICATION_TIMEOUT_MS;
        const stop = page.observeResponses({ urlPrefix: `${site}/api/`, maxBodyBytes: 64 * 1024, maxResponses: 64 }, (response) => {
          // The site's own API answering 2xx means the WAF let this browser session through.
          if (response.status >= 200 && response.status < 300) passed = true;
        });

        try {
          await page.goto(pageUrl, signal);

          for (;;) {
            signal.throwIfAborted();

            if (passed) return { verified: true, pageUrl };
            if (clock.now() >= deadline) throw new SourceError('INTERVENTION_EXPIRED', 'MangaFire captcha verification timed out');
            await clock.sleep(500, signal);
          }
        } finally {
          stop();
        }
      },
      validate(result) {
        return result.verified === true && result.pageUrl === pageUrl;
      },
    });
  }
}
