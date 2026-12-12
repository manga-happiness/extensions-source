// SPDX-License-Identifier: MIT
// Controlled SDK context for MANGA Plus tests: injected clock and fixture transport only.
import { createDefaultContext } from '@manga-happiness/extractor-sdk';
import type { HttpRequest, JsonValue } from '@manga-happiness/extractor-sdk';
import { sources } from '../src/index.js';
import { respond } from './messages.ts';

type Responder = (url: URL, request: HttpRequest) => Response | Promise<Response>;

export function fixture(id = 'en.mangaplus', preferences: Record<string, JsonValue> = {}, responder: Responder = respond) {
  const requests: HttpRequest[] = [];
  let now = 0;
  const context = createDefaultContext({
    preferences,
    clock: {
      now: () => now,
      async sleep(ms, signal) {
        signal?.throwIfAborted();
        now += ms;
      },
    },
    http: {
      async request(input) {
        requests.push(input);

        return responder(new URL(input.url), input);
      },
    },
  });

  return { source: sources[id]!.createSource(context), requests, context, now: () => now, advance: (ms: number) => (now += ms) };
}
