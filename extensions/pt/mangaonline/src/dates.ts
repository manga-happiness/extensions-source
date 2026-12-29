// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/mangaonline/.../MangaOnline.kt (parseDate),
// 8ca05b73ada878e8619bd9ed342171bffda107f4; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript arithmetic on an injected clock; a text without a known amount and unit yields no date.

const MINUTE = 60000;
const DAY = 24 * 60 * MINUTE;
const AGO = /(\d+)\s+(segundo|minuto|hora|dia|semana|m[eê]s|ano)/i;
const UNITS: Record<string, number> = {
  segundo: 1000,
  minuto: MINUTE,
  hora: 60 * MINUTE,
  dia: DAY,
  semana: 7 * DAY,
  mês: 30 * DAY,
  mes: 30 * DAY,
  ano: 365 * DAY,
};

/** Upstream `parseDate`: the chapter list only says how long ago ("há 2 semanas"), counted back from `now`. */
export function chapterDate(ago: string, now: number): string | undefined {
  const match = AGO.exec(ago);
  const unit = match ? UNITS[match[2]!.toLowerCase()] : undefined;
  const time = unit === undefined ? NaN : now - unit * Number(match![1]);

  // A count too large for a date is not a date either.
  return Number.isFinite(time) && Math.abs(time) <= 8.64e15 ? new Date(time).toISOString() : undefined;
}
