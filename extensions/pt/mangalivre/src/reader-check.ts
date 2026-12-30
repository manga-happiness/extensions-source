// SPDX-License-Identifier: MIT
// The reader check without a person: the site's own reader asks for the chapter in one automatic browser, which passes
// its Turnstile when the site asks. No token leaves that page and nothing here asks the site for the chapter.
import { SourceError } from '@manga-happiness/extractor-sdk';
import type { AutomaticCheckPage, Clock, JsonValue } from '@manga-happiness/extractor-sdk';
import { READER_SITE } from './reader-data.js';
import type { ReaderLimit } from './reader-limit.js';
import { OPEN_CHAPTER, READER_ANSWERS, TAKE_ACCESS, WATCH_READER } from './reader-scripts.js';

/** How long the page of the work may take to show the chapter, and the reader to get an answer. */
const WAIT_MS = 20_000;
/** The same for a reader whose check did not pass: it may have opened anyway. */
const LAST_WAIT_MS = 3_000;
const CLICKS = 4;
const CLICK_MS = 2_500;

type Attempt = { status: number; opened: boolean; requiresTurnstile?: boolean; interactivePending?: boolean; error?: string };

type Answers = { watched: boolean; attempts: Attempt[] };

const failed = (message: string, details: Record<string, JsonValue> = {}) => new SourceError('BROWSER_FAILED', message, details);
const asksForCheck = (attempt: Attempt | undefined) => attempt?.requiresTurnstile === true && !attempt.interactivePending;

/** Evaluates a script that may end because the page is replaced meanwhile; nothing when it was. */
async function evaluated<T extends JsonValue>(evaluation: Promise<T>): Promise<T | undefined> {
  try {
    return await evaluation;
  } catch (error) {
    if (error instanceof SourceError && error.code === 'BROWSER_FAILED' && error.details.reason === 'SCRIPT_ERROR') return undefined;

    throw error;
  }
}

/**
 * Opens [chapter] in [page] as a visitor does, from the page of its work, and answers with the access the site's reader
 * received and whether the site asked for its check.
 */
export async function openInReader(
  page: AutomaticCheckPage,
  chapter: { url: string; mangaId: string; chapterId: string },
  limit: ReaderLimit,
  clock: Clock,
  signal: AbortSignal,
): Promise<{ access: JsonValue; asked: boolean }> {
  const watch = () => page.evaluate(WATCH_READER, { chapterId: chapter.chapterId }, signal);
  const answers = async (past: number, waitMs = WAIT_MS): Promise<Answers> => {
    const read = () => evaluated(page.evaluate<Answers>(READER_ANSWERS, { waitMs, past }, signal));
    const state = await read();

    if (state) return state;
    // The page was being replaced: the new one answers.
    await clock.sleep(500, signal);

    return (await read()) ?? { watched: false, attempts: [] };
  };

  await page.goto(`${READER_SITE}/${encodeURIComponent(chapter.mangaId)}`, signal);
  await watch();
  const opened = await evaluated(
    page.evaluate<string>(
      OPEN_CHAPTER,
      { path: decodeURIComponent(new URL(chapter.url).pathname), waitMs: WAIT_MS, clicks: CLICKS, clickMs: CLICK_MS },
      signal,
    ),
  );

  if (opened === 'NOT_OPENED') throw failed('The chapter link of ToonLivre did not open the reader');
  // A work may list only part of its chapters; the reader's own address opens the others.
  if (opened === 'NO_LINK') await page.goto(chapter.url, signal);
  let state = opened === 'NO_LINK' ? { watched: false, attempts: [] } : await answers(0);
  let asked = false;

  if (!state.watched) await watch();

  if (!state.watched || !state.attempts.length || asksForCheck(state.attempts.at(-1))) {
    asked = true;
    const passed = await page.pass('turnstile', signal);

    // The first answer of a page that replaced another may only be seen now, so one that asks counts from the second.
    state = await answers(Math.max(state.attempts.length, 1), passed ? WAIT_MS : LAST_WAIT_MS);
  }

  const last = state.attempts.at(-1);

  if (!last?.opened) {
    if (!last) throw failed('The reader of ToonLivre did not answer');
    const refusal = limit.refusal(last.status, last);

    if (refusal) throw refusal;
    if (asksForCheck(last)) throw failed('ToonLivre did not accept the reader check');

    // A person would get the same answer, such as for a chapter that needs an account.
    throw new SourceError('HTTP_ERROR', last.error ?? 'ToonLivre reader access failed', { status: last.status });
  }

  return { access: await page.evaluate(TAKE_ACCESS, undefined, signal), asked };
}
