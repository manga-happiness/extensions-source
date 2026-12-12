// SPDX-License-Identifier: Apache-2.0
// Adapted from MangaLivre.kt and ReaderVerificationActivity.java in Keiyoushi
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: SDK browser capability, cancellation, explicit nonempty validation,
// and operation-correlated data retention instead of Android Activity callbacks.
// At 755aba3059995425eeab7353ea83990c944e5032 upstream uses the access page list as
// it comes; the port keeps this CDN/chapter validation and ordering.
import { SourceError } from '@manga-happiness/extractor-sdk';
import type { Chapter, Page } from '@manga-happiness/extractor-sdk';
import { manifest } from './manifest.js';

const CDN = 'cdn.toonlivre.net';
const PROXY = 'slightly-free-mayfly.edgecompute.app';

export function normalizeChapterImage(candidate: string, mangaId: string, chapterNumber: string): string | undefined {
  try {
    let url = new URL(candidate);

    if (url.hostname === PROXY) url = new URL(url.searchParams.get('url') ?? '');
    if (url.protocol !== 'https:' || url.hostname !== CDN || url.username || url.password) return undefined;
    const parts = url.pathname.split('/').slice(1).map(decodeURIComponent);

    if (parts.length < 4 || parts[0] !== 'obras' || parts[1] !== mangaId || parts[2] !== chapterNumber || !parts[3]) return undefined;

    return url.href;
  } catch {
    return undefined;
  }
}

export function normalizedPages(candidates: string[], mangaId: string, chapterNumber: string): string[] {
  const number = (url: string) => {
    const match = /_(\d+)\.[^.]+$/.exec(new URL(url).pathname.split('/').at(-1) ?? '');
    const value = match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;

    return Number.isSafeInteger(value) ? value : Number.MAX_SAFE_INTEGER;
  };

  return [
    ...new Set(
      candidates.flatMap((candidate) => {
        const url = normalizeChapterImage(candidate, mangaId, chapterNumber);

        return url ? [url] : [];
      }),
    ),
  ].sort((a, b) => number(a) - number(b) || (a < b ? -1 : a > b ? 1 : 0));
}

export function chapterPages(urls: string[], chapter: Chapter, mangaId: string, chapterNumber: string): Page[] {
  const images = normalizedPages(urls, mangaId, chapterNumber);

  if (!images.length) throw new SourceError('INVALID_RESPONSE', 'ToonLivre returned no valid chapter pages');

  return images.map((imageUrl, index) => ({
    sourceId: manifest.id,
    id: `${chapter.id}:${index}`,
    chapterId: chapter.id,
    index,
    url: chapter.url,
    imageUrl,
    metadata: { mangaId, chapterId: chapter.id, chapterNumber },
  }));
}
