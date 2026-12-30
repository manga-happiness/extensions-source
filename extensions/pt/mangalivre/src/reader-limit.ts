// SPDX-License-Identifier: MIT
// The waits ToonLivre imposes on readers, independently implemented from its published frontend.
import { SourceError } from '@manga-happiness/extractor-sdk';
import type { SourceLogger } from '@manga-happiness/extractor-sdk';

/** The wait the site's own reader shows when an answer brings none. */
const DEFAULT_WAIT_SECONDS = 6 * 60 * 60;

/** Which wait of the site a refusal names, or nothing for any other refusal. */
function limitOf(status: number, body: Readonly<Record<string, unknown>>): string | undefined {
  if (body.readerRestartLimited === true) return 'check restarts';
  if (body.readerChapterQuotaLimited === true) return 'chapters';
  if (body.interactivePending === true || (status === 429 && body.error === 'Interactive verification already in progress')) {
    return 'unfinished check';
  }

  return undefined;
}

/**
 * How long the site makes this visitor wait before it opens another chapter. Until then the reader answers without a
 * request, because insisting only extends the wait; searches and chapter lists have no such limit.
 */
export class ReaderLimit {
  private until = 0;

  constructor(
    private readonly now: () => number,
    private readonly log: Pick<SourceLogger, 'warn'>,
  ) {}

  /** Fails while the site makes this visitor wait. */
  check(): void {
    if (this.now() < this.until) throw this.failure();
  }

  /**
   * The failure of an access the site refused with [status] and [body] because the visitor has to wait, or nothing for
   * any other refusal. A verification still open elsewhere counts: the site's reader shows only the wait then, with no
   * check to pass.
   */
  refusal(status: number, body: Readonly<Record<string, unknown>>): SourceError | undefined {
    const limit = limitOf(status, body);

    if (!limit) return undefined;
    const seconds = body.retryAfterSeconds;
    const wait = typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_WAIT_SECONDS;

    this.until = this.now() + Math.ceil(wait * 1000);
    this.log.warn('The site makes readers wait', { limit, minutes: String(Math.ceil(wait / 60)) });

    return this.failure();
  }

  private failure(): SourceError {
    return new SourceError('SOURCE_LIMITED', 'ToonLivre makes readers wait before another chapter', { pausedUntil: this.until });
  }
}
