// SPDX-License-Identifier: MIT
// The waits ToonLivre imposes on readers, independently implemented from its published frontend.
import { SourceError } from '@manga-happiness/extractor-sdk';

/** The wait the site's own reader shows when an answer brings none. */
const DEFAULT_WAIT_SECONDS = 6 * 60 * 60;

/**
 * How long the site makes this visitor wait before it opens another chapter. Until then the reader answers without a
 * request, because insisting only extends the wait; searches and chapter lists have no such limit.
 */
export class ReaderLimit {
  private until = 0;

  constructor(private readonly now: () => number) {}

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
    const limited =
      body.readerRestartLimited === true ||
      body.readerChapterQuotaLimited === true ||
      body.interactivePending === true ||
      (status === 429 && body.error === 'Interactive verification already in progress');

    if (!limited) return undefined;
    const seconds = body.retryAfterSeconds;
    const wait = typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_WAIT_SECONDS;

    this.until = this.now() + Math.ceil(wait * 1000);

    return this.failure();
  }

  private failure(): SourceError {
    return new SourceError('SOURCE_LIMITED', 'ToonLivre makes readers wait before another chapter', { pausedUntil: this.until });
  }
}
