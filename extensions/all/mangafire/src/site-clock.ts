// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/all/mangafire/.../VrfSigner.kt (`serverTimeOffset`),
// a8f1fea0d8e43c73ad87c4cd2bb986a464fd162c; Keiyoushi/Tachiyomi contributors.
// Changes: the offset is kept against the injected clock instead of Android's elapsed time, so it is also read from
// a refused request in case the host corrected its clock meanwhile, and a response without a usable `Date` keeps the
// offset instead of failing.
import type { SourceContext } from '@manga-happiness/extractor-sdk';

/**
 * The site's time. It refuses requests signed with a time more than one 10-minute period off its own, so the host's
 * clock alone is not enough.
 */
export class SiteClock {
  private offset = 0;

  constructor(private readonly clock: SourceContext['clock']) {}

  now(): number {
    return this.clock.now() + this.offset;
  }

  synchronize(response: Response): void {
    const date = Date.parse(response.headers.get('date') ?? '');

    if (!Number.isNaN(date)) this.offset = date - this.clock.now();
  }
}
