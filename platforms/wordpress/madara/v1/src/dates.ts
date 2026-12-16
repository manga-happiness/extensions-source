// SPDX-License-Identifier: Apache-2.0
// Adapted from Keiyoushi extensions-source, lib-multisrc/madara (MadaraBase.parseChapterDate, parseMonthDay and
// placeDatesInYears), f8f1cfa97451f0920ede37d9c9e092fc859abe65; Keiyoushi/Tachiyomi contributors.
// Changes: the subset of DateTimeFormatter patterns the madara sources use, an injected clock and ISO-8601 UTC output;
// MM/dd dates without a year and their years computed on ISO dates.

export type MadaraDateLocale = 'en' | 'pt';

const MONTHS: Record<MadaraDateLocale, string[]> = {
  en: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
  pt: ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
};

const DAY_MS = 86_400_000;
const NUMBER = /\d+/;

/** Keywords must not be preceded by a letter, otherwise "ay" matches inside "mayıs", "may" and "days". */
const words = (...values: string[]) =>
  new RegExp(`(?<!\\p{L})(?:${values.map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'u');

const YEAR_WORDS = words('year', 'año', 'ano', 'năm', 'yıl', 'سنة', 'سنوات');
const MONTH_WORDS = words('month', 'mes', 'tháng', 'ay', 'شهر', 'أشهر', 'شهور');
const WEEK_WORDS = words('week', 'semana', 'tuần', 'hafta', 'أسبوع', 'أسابيع');
const DAY_WORDS = words('day', 'día', 'dia', 'jour', 'hari', 'gün', 'ngày', 'giorni', 'أيام', '天');
const HOUR_WORDS = words('hour', 'hora', 'heure', 'jam', 'saat', 'giờ', 'ore', 'ساعة', 'ساعات', '小时');
const MINUTE_WORDS = words('minute', 'minuto', 'min', 'menit', 'dakika', 'phút', 'دقيقة', 'دقائق');
const SECOND_WORDS = words('second', 'segundo', 'sec', 'detik', 'saniye', 'giây', 'ثانية', 'ثوان');

const ARABIC_DUALS: Array<[string, string]> = [
  ['ثانيتين', '2 ثوان'],
  ['دقيقتين', '2 دقائق'],
  ['ساعتين', '2 ساعات'],
  ['يومين', '2 أيام'],
  ['أسبوعين', '2 أسابيع'],
  ['شهرين', '2 أشهر'],
  ['سنتين', '2 سنوات'],
];

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type Field = 'day' | 'month' | 'monthName' | 'shortMonth' | 'year';

/** Compiles a DateTimeFormatter pattern made of `d`, `dd`, `M`, `MM`, `MMM`, `MMMM`, `yyyy` and quoted literals. */
function compile(pattern: string, locale: MadaraDateLocale): { regex: RegExp; fields: Field[] } {
  const fields: Field[] = [];
  let source = '';
  let index = 0;

  while (index < pattern.length) {
    const character = pattern[index]!;

    if (character === "'") {
      const end = pattern.indexOf("'", index + 1);

      if (end < 0) throw new SyntaxError(`Unterminated literal in date pattern ${pattern}`);
      source += escape(pattern.slice(index + 1, end));
      index = end + 1;
      continue;
    }

    const run = /^(d+|M+|y+)/.exec(pattern.slice(index))?.[1];

    if (!run) {
      source += /\s/.test(character) ? '\\s+' : escape(character);
      index++;
      continue;
    }

    if (run[0] === 'd') {
      fields.push('day');
      source += '(\\d{1,2})';
    } else if (run[0] === 'y') {
      fields.push('year');
      source += '(\\d{4})';
    } else if (run.length >= 4) {
      fields.push('monthName');
      source += `(${MONTHS[locale].map(escape).join('|')})`;
    } else if (run.length === 3) {
      fields.push('shortMonth');
      source += `(${MONTHS[locale].map((month) => escape(month.slice(0, 3))).join('|')})\\.?`;
    } else {
      fields.push('month');
      source += '(\\d{1,2})';
    }

    index += run.length;
  }

  return { regex: new RegExp(`^${source}$`, 'iu'), fields };
}

function absolute(value: string, pattern: { regex: RegExp; fields: Field[] }, locale: MadaraDateLocale): string | undefined {
  const match = pattern.regex.exec(value.trim());

  if (!match) return undefined;
  let day = 0;
  let month = 0;
  let year = 0;

  pattern.fields.forEach((field, index) => {
    const text = match[index + 1]!.toLowerCase();

    if (field === 'day') day = Number(text);
    else if (field === 'year') year = Number(text);
    else if (field === 'month') month = Number(text);
    else if (field === 'monthName') month = MONTHS[locale].indexOf(text) + 1;
    else month = MONTHS[locale].findIndex((name) => name.startsWith(text)) + 1;
  });

  const date = new Date(Date.UTC(year, month - 1, day));

  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString() : undefined;
}

function minus(now: number, amount: number, unit: 'year' | 'month' | 'week' | 'day' | 'hour' | 'minute' | 'second'): string {
  const date = new Date(now);

  if (unit === 'year') date.setUTCFullYear(date.getUTCFullYear() - amount);
  else if (unit === 'month') date.setUTCMonth(date.getUTCMonth() - amount);
  else {
    const milliseconds = { week: 7 * DAY_MS, day: DAY_MS, hour: 3_600_000, minute: 60_000, second: 1000 }[unit];

    date.setTime(now - amount * milliseconds);
  }

  return date.toISOString();
}

/**
 * Chapter date parser of the madara platform: "today"/"yesterday", relative "N units ago" in the upstream languages,
 * then the source's absolute pattern, all in UTC. Unparseable dates are undefined (upstream: 0, no date).
 */
export function chapterDateParser(
  pattern: string,
  locale: MadaraDateLocale,
  now: () => number,
): (value: string | undefined) => string | undefined {
  const compiled = compile(pattern, locale);

  return (date) => {
    if (!date?.trim()) return undefined;
    let value = date;

    for (const [dual, replacement] of ARABIC_DUALS) value = value.replaceAll(dual, replacement);

    const normalized = value.toLowerCase();
    const today = Math.floor(now() / DAY_MS) * DAY_MS;

    if (['today', 'hoje', 'hoy'].some((word) => normalized.startsWith(word))) return new Date(today).toISOString();
    if (['yesterday', 'ontem', 'ayer', 'يوم واحد'].some((word) => normalized.startsWith(word))) {
      return new Date(today - DAY_MS).toISOString();
    }

    const amount = NUMBER.exec(normalized)?.[0];

    if (amount !== undefined) {
      const unit = YEAR_WORDS.test(normalized)
        ? 'year'
        : MONTH_WORDS.test(normalized)
          ? 'month'
          : WEEK_WORDS.test(normalized)
            ? 'week'
            : DAY_WORDS.test(normalized)
              ? 'day'
              : HOUR_WORDS.test(normalized)
                ? 'hour'
                : MINUTE_WORDS.test(normalized)
                  ? 'minute'
                  : SECOND_WORDS.test(normalized)
                    ? 'second'
                    : undefined;

      if (unit) return minus(now(), Number(amount), unit);
    }

    return absolute(value, compiled, locale);
  };
}

const MONTH_DAY = /^(\d{2})\/(\d{2})$/;

/** `java.time` date arithmetic: a day past the end of its month (29 February) becomes the month's last day. */
function clampedDate(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, Math.min(day, new Date(Date.UTC(year, month, 0)).getUTCDate()));
}

const minusYear = (time: number) => {
  const date = new Date(time);

  return clampedDate(date.getUTCFullYear() - 1, date.getUTCMonth() + 1, date.getUTCDate());
};

/**
 * Upstream `parseMonthDay` (`chapterDatesWithoutYear`): an `MM/dd` date in the current UTC year, or the previous one when
 * it would fall after today. Anything else, impossible days included, is undefined.
 */
export function monthDayDateParser(now: () => number): (value: string | undefined) => string | undefined {
  return (value) => {
    const match = MONTH_DAY.exec(value?.trim() ?? '');

    if (!match) return undefined;
    const month = Number(match[1]);
    const day = Number(match[2]);

    // `MonthDay.of` accepts 29 February in any year.
    if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(2024, month, 0)).getUTCDate()) return undefined;
    const today = Math.floor(now() / DAY_MS) * DAY_MS;
    const date = clampedDate(new Date(today).getUTCFullYear(), month, day);

    return new Date(date > today ? minusYear(date) : date).toISOString();
  };
}

/**
 * Upstream `placeDatesInYears`, for chapter lists newest first whose dates have no year: an older chapter whose day
 * falls after the newer one's is from an earlier year. Every dated chapter moves to the start of its UTC day.
 */
export function placeDatesInYears<T extends { uploadedAt?: string }>(chapters: T[]): T[] {
  let newer: number | undefined;

  return chapters.map((chapter) => {
    if (!chapter.uploadedAt) return chapter;
    let date = Math.floor(Date.parse(chapter.uploadedAt) / DAY_MS) * DAY_MS;

    while (newer !== undefined && date > newer) date = minusYear(date);

    newer = date;

    return { ...chapter, uploadedAt: new Date(date).toISOString() };
  });
}
