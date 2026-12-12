// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, src/pt/mangaonline/.../MangaOnline.kt (parseDate),
// ef952a64df831c33c29c276d9c283b4cd7633ce1; Keiyoushi/Tachiyomi contributors.
// Changes: TypeScript calendar arithmetic on an injected clock instead of java.time; invalid days yield no date.

/** America/Sao_Paulo has kept UTC-03:00 all year since 2019. */
const OFFSET_MS = 3 * 3600000;
const DAY = /(\d{1,2}) DE ([A-Z]{3})/;
const AGO = /há (\d+) (\S+)/;
const MONTHS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

interface LocalDate {
  year: number;
  month: number;
  day: number;
}

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

const fromUtc = (time: number): LocalDate => {
  const date = new Date(time);

  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
};

const plusDays = (date: LocalDate, days: number) => fromUtc(Date.UTC(date.year, date.month - 1, date.day + days));

/** `LocalDate.plusMonths`: the day is clamped to the length of the resulting month. */
function plusMonths(date: LocalDate, months: number): LocalDate {
  const index = date.year * 12 + (date.month - 1) + months;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;

  return { year, month, day: Math.min(date.day, daysIn(year, month)) };
}

const key = (date: LocalDate) => date.year * 10000 + date.month * 100 + date.day;

/**
 * Upstream `parseDate`: the chapter list says how long ago ("há 2 semanas") and its grid the day without
 * the year ("26 DE OUT."); the year is the one that puts the day within six months of the approximate date.
 * Returns the São Paulo midnight as an ISO instant, or undefined without a usable day.
 */
export function chapterDate(ago: string | undefined, day: string | undefined, now: number): string | undefined {
  const match = DAY.exec(day ?? '');

  if (!match) return undefined;
  const month = MONTHS.indexOf(match[2]!) + 1;
  const dayOfMonth = Number(match[1]);

  // `MonthDay.of` accepts 29 February but no day beyond the longest length of the month.
  if (month === 0 || dayOfMonth < 1 || dayOfMonth > daysIn(2000, month)) return undefined;
  const today = fromUtc(now - OFFSET_MS);
  const relative = AGO.exec(ago ?? '');
  let approx = today;

  if (relative) {
    const amount = Number(relative[1]);

    switch (relative[2]) {
      case 'dia':
      case 'dias':
        approx = plusDays(today, -amount);
        break;
      case 'semana':
      case 'semanas':
        approx = plusDays(today, -7 * amount);
        break;
      case 'mês':
      case 'meses':
        approx = plusMonths(today, -amount);
        break;
      case 'ano':
      case 'anos':
        approx = plusMonths(today, -12 * amount);
        break;
    }
  }

  // `MonthDay.atYear` turns 29 February into the 28th of a common year.
  const atYear = (year: number): LocalDate => ({ year, month, day: Math.min(dayOfMonth, daysIn(year, month)) });
  let date = atYear(approx.year);

  if (key(date) > key(plusMonths(approx, 6))) date = plusMonths(date, -12);
  else if (key(date) < key(plusMonths(approx, -6))) date = plusMonths(date, 12);

  return new Date(Date.UTC(date.year, date.month - 1, date.day) + OFFSET_MS).toISOString();
}
