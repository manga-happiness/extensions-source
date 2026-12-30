// SPDX-License-Identifier: MIT
// Current ToonLivre wire contract, independently implemented from observed API behavior.
import { SourceError } from '@manga-happiness/extractor-sdk';
import type { Chapter, JsonValue, Page, SourceContext } from '@manga-happiness/extractor-sdk';
import { chapterPages, normalizedPages } from './pages.js';

export const READER_SITE = 'https://toonlivre.net';
export const READER_API = `${READER_SITE}/api/reader`;
/** Protected page descriptors, at `<this>/<handle token>`. */
export const READER_PAGES = `${READER_SITE}/api`;
export const PROTECTED_EDGE = 'https://firstly-blessed-phoenix.edgecompute.app';
export type ReaderScope = { id: string; generation: number };
export type ReaderImage = { url: string; binary: boolean; edge: boolean };
export type ReaderAuthorization = {
  id: string;
  kind: 'protected' | 'grant';
  mangaId: string;
  chapterId: string;
  chapterNumber: string;
  readerUrl: string;
  pageCount: number;
  token: string;
  scope: ReaderScope;
  expiresAt: number | null;
  retainedUntil: number;
  cursor: { nextPage: number; nextToken: string | null; pages: Record<string, ReaderImage> };
};
export type ReaderResult = string[] | ReaderAuthorization;

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
export function invalidReader(): never {
  throw new SourceError('INVALID_RESPONSE', 'ToonLivre reader data did not match the requested chapter');
}
export function pageCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 10000) return invalidReader();

  return value;
}
export function protectedToken(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) return invalidReader();

  return value;
}
export function checkReaderScope(auth: ReaderAuthorization, scope: ReaderScope, now: number): void {
  if (auth.scope.id !== scope.id || auth.scope.generation !== scope.generation) {
    throw new SourceError('STALE_SESSION', 'Reader reference belongs to another session generation');
  }

  checkReaderExpiry(auth, now);
}

export function checkReaderExpiry(auth: ReaderAuthorization, now: number): void {
  if (auth.retainedUntil <= now || (auth.expiresAt !== null && auth.expiresAt <= now)) {
    throw new SourceError('OPERATION_RESULT_EXPIRED', 'Reader reference expired; resolve the chapter explicitly');
  }
}

/**
 * A browser verification moves the session to the identity that passed it, so what it collected belongs to the session
 * as it is once the verification answers.
 */
export const boundTo = (result: ReaderResult, scope: ReaderScope): ReaderResult =>
  Array.isArray(result) ? result : { ...result, scope: { ...scope } };

/** The access response is the manifest; fetching only viewport resources is never a manifest. */
export function parseReaderAccess(
  value: unknown,
  chapter: Chapter,
  mangaId: string,
  chapterNumber: string,
  scope: ReaderScope,
  now: number,
): ReaderResult {
  const access = record(value);
  const data = record(access.chapter);

  if (
    (data.id !== undefined && data.id !== chapter.id) ||
    (data.mangaId !== undefined && data.mangaId !== mangaId) ||
    (data.number !== undefined && String(data.number) !== chapterNumber)
  ) {
    return invalidReader();
  }

  if (Array.isArray(data.pages) && data.pages.length) {
    if (!data.pages.every((url) => typeof url === 'string')) return invalidReader();
    const urls = normalizedPages(data.pages as string[], mangaId, chapterNumber);

    if (!urls.length || (data.pageCount !== undefined && pageCount(data.pageCount) !== urls.length)) return invalidReader();

    return urls;
  }

  if (data.id !== chapter.id || data.mangaId !== mangaId) return invalidReader();
  const count = pageCount(data.pageCount);
  const handle = record(access.firstHandle);
  const grant = record(access.grant);
  const isProtected = access.protectedPages === true;
  let token: string;
  let expiresAt: number | null = null;

  if (isProtected) {
    token = protectedToken(handle.token);

    if (handle.pageNumber !== 1 || pageCount(handle.pageCount) !== count) return invalidReader();
  } else {
    if (
      typeof grant.token !== 'string' ||
      !grant.token ||
      grant.token.length > 8192 ||
      /\s/.test(grant.token) ||
      Array.from(grant.token).some((character) => character.charCodeAt(0) < 32) ||
      typeof grant.expiresAt !== 'number' ||
      !Number.isSafeInteger(grant.expiresAt)
    ) {
      return invalidReader();
    }

    token = grant.token;
    expiresAt = grant.expiresAt;
  }

  const authorization: ReaderAuthorization = {
    id: crypto.randomUUID(),
    kind: isProtected ? 'protected' : 'grant',
    mangaId,
    chapterId: chapter.id,
    chapterNumber,
    readerUrl: chapter.url,
    pageCount: count,
    token,
    scope: { ...scope },
    expiresAt,
    retainedUntil: now + 300000,
    cursor: { nextPage: 1, nextToken: isProtected ? token : null, pages: {} },
  };

  checkReaderScope(authorization, scope, now);

  return authorization;
}

export function readerPages(
  context: SourceContext,
  result: ReaderResult,
  chapter: Chapter,
  mangaId: string,
  chapterNumber: string,
): Page[] {
  if (Array.isArray(result)) return chapterPages(result, chapter, mangaId, chapterNumber);
  if (
    result.chapterId !== chapter.id ||
    result.mangaId !== mangaId ||
    result.chapterNumber !== chapterNumber ||
    result.readerUrl !== chapter.url
  ) {
    return invalidReader();
  }

  const existing = context.references!.get(result.id);

  if (existing !== undefined) {
    const data = record(existing);

    if (data.token !== result.token || data.chapterId !== result.chapterId || data.mangaId !== result.mangaId) return invalidReader();
  } else {
    context.references!.put(
      result,
      Math.min(
        300000,
        result.retainedUntil - context.clock.now(),
        result.expiresAt === null ? 300000 : result.expiresAt - context.clock.now(),
      ),
      result.id,
    );
  }

  const readerRef = result.id;

  return Array.from({ length: pageCount(result.pageCount) }, (_, index) => ({
    sourceId: chapter.sourceId,
    id: `${chapter.id}:${index}`,
    chapterId: chapter.id,
    index,
    url: chapter.url,
    metadata: { mangaId, chapterId: chapter.id, chapterNumber, readerRef },
  }));
}

export function authorizationForPage(context: SourceContext, page: Page, scope: ReaderScope, now: number): ReaderAuthorization | undefined {
  if (page.metadata.readerRef === undefined) return undefined;
  if (typeof page.metadata.readerRef !== 'string') return invalidReader();
  const value = context.references?.get(page.metadata.readerRef);

  if (value === undefined) {
    throw new SourceError('OPERATION_RESULT_EXPIRED', 'Private reader reference is no longer available; resolve the chapter explicitly');
  }

  const data = record(value);
  const bound = record(data.scope);

  if (
    data.id !== page.metadata.readerRef ||
    (data.kind !== 'protected' && data.kind !== 'grant') ||
    typeof data.token !== 'string' ||
    !data.token ||
    data.token.length > 8192 ||
    typeof data.mangaId !== 'string' ||
    !data.mangaId ||
    typeof data.chapterId !== 'string' ||
    !data.chapterId ||
    typeof data.chapterNumber !== 'string' ||
    !data.chapterNumber ||
    typeof bound.id !== 'string' ||
    !Number.isSafeInteger(bound.generation) ||
    !Number.isSafeInteger(data.retainedUntil) ||
    (data.expiresAt !== null && !Number.isSafeInteger(data.expiresAt)) ||
    data.chapterId !== page.chapterId ||
    data.chapterId !== page.metadata.chapterId ||
    data.mangaId !== page.metadata.mangaId ||
    data.chapterNumber !== page.metadata.chapterNumber ||
    data.readerUrl !== page.url ||
    !Number.isSafeInteger(page.index) ||
    page.index < 0 ||
    page.index >= pageCount(data.pageCount) ||
    page.id !== `${page.chapterId}:${page.index}`
  ) {
    return invalidReader();
  }

  const auth = data as ReaderAuthorization;

  if (auth.kind === 'protected') protectedToken(auth.token);
  const url = new URL(auth.readerUrl);

  if (
    url.origin !== READER_SITE ||
    url.username ||
    url.password ||
    decodeURIComponent(url.pathname.split('/').at(-1) ?? '') !== auth.chapterNumber
  ) {
    return invalidReader();
  }

  checkReaderScope(auth, scope, now);

  return auth;
}

export async function readReaderJson(response: Response): Promise<JsonValue> {
  if (!response.body) return invalidReader();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;

  try {
    for (;;) {
      const chunk = await reader.read();

      if (chunk.done) break;
      bytes += chunk.value.byteLength;

      if (bytes > 256 * 1024) return invalidReader();
      chunks.push(chunk.value);
    }

    const buffer = new Uint8Array(bytes);
    let position = 0;

    for (const chunk of chunks) {
      buffer.set(chunk, position);
      position += chunk.byteLength;
    }

    try {
      return JSON.parse(new TextDecoder().decode(buffer)) as JsonValue;
    } catch {
      return invalidReader();
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function contextScope(context: SourceContext, fallback: string): ReaderScope {
  return context.sessionScope
    ? { id: context.sessionScope.id, generation: context.sessionScope.generation }
    : { id: fallback, generation: 1 };
}
