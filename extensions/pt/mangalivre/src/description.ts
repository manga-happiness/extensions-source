// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/mangalivre (MangaDto.toSManga in Dto.kt) and
// core/src/main/kotlin/keiyoushi/utils/Markdown.kt (MarkdownDescription.Builder, ratingStars),
// 755aba3059995425eeab7353ea83990c944e5032; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript; the application shows descriptions as plain text, so text is not Markdown-escaped and the
// alternative-title label is not bold. Only the sections this source uses are kept.

export interface DescriptionInput {
  rating?: number | null | undefined;
  voteCount?: number | null | undefined;
  type?: string | null | undefined;
  releaseYear?: string | number | null | undefined;
  description?: string | null | undefined;
  alternativeTitles: string[];
}

const SEPARATOR = '---';

/** Five stars with half stars for `rating` out of `max`, as upstream `ratingStars`. */
export function ratingStars(rating: number, max = 10): string {
  const halves = Math.min(10, Math.max(0, Math.ceil((rating * 10) / max - 0.5)));

  return '★'.repeat(Math.floor(halves / 2)) + '✬'.repeat(halves % 2) + '☆'.repeat(5 - Math.floor((halves + 1) / 2));
}

/** Two decimals, half up, without trailing zeros (upstream `BigDecimal.setScale(2, HALF_UP).stripTrailingZeros()`). */
function ratingNumber(value: number): string {
  return String(Math.round(Number(`${value}e2`)) / 100);
}

/**
 * Upstream description: rating out of 5 with votes (omitted when there are no votes), then type and release year on
 * the next line, a separator, the synopsis and the alternative titles. Returns `undefined` when nothing was added.
 */
export function mangaDescription(input: DescriptionInput): string | undefined {
  const sections: string[] = [];
  const rating = input.voteCount === 0 ? undefined : input.rating;

  if (typeof rating === 'number' && Number.isFinite(rating)) {
    sections.push(`${ratingStars(rating, 5)} ${ratingNumber(rating)}${typeof input.voteCount === 'number' ? ` (${input.voteCount})` : ''}`);
  }

  const year = input.releaseYear;
  const facts = [input.type, typeof year === 'number' || typeof year === 'string' ? String(year) : undefined]
    .map((fact) => fact?.trim())
    .filter((fact): fact is string => !!fact)
    .join(' · ');

  if (facts) {
    if (sections.length) sections[0] += `\n${facts}`;
    else sections.push(facts);
  }

  sections.push(SEPARATOR);
  const synopsis = input.description?.trim();

  if (synopsis) sections.push(synopsis);
  if (input.alternativeTitles.length) {
    sections.push(`Título alternativo:\n${input.alternativeTitles.map((title) => `- ${title}`).join('\n')}`);
  }

  const kept = sections.filter((section, index) => section !== SEPARATOR || (index > 0 && index < sections.length - 1));

  return kept.length ? kept.join('\n\n') : undefined;
}
