/**
 * Shared date formatting helpers.
 *
 * Mirrors the dominant pattern previously re-implemented locally in several
 * components: `toLocaleDateString(locale, { year, month: 'short', day })`.
 * Locale selection matches `utils/currency.ts` (anything starting with `uk`
 * is Ukrainian, otherwise English).
 */

export type DateInput = string | Date | null | undefined;

// The API serializes `date` columns (e.g. project start date, budget item
// expense date) as bare `YYYY-MM-DD` strings.
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const toLocale = (lang: string): string => (lang?.startsWith('uk') ? 'uk-UA' : 'en-US');

function format(
  value: DateInput,
  lang: string,
  options: Intl.DateTimeFormatOptions
): string {
  if (value === null || value === undefined) return '';

  let date: Date;
  let timeZone: string | undefined;

  if (value instanceof Date) {
    date = value;
  } else {
    const trimmed = value.trim();
    if (!trimmed) return '';
    date = new Date(trimmed);
    // A bare date string parses as UTC midnight. Formatting it in the viewer's
    // local zone would show the previous day west of UTC, so pin it to UTC.
    // Full timestamps keep the local-time behaviour of the existing helpers.
    if (DATE_ONLY.test(trimmed)) timeZone = 'UTC';
  }

  if (isNaN(date.getTime())) return '';

  return date.toLocaleDateString(toLocale(lang), timeZone ? { ...options, timeZone } : options);
}

/**
 * Format a date for display, e.g. `Jan 15, 2024` (en) or `15 січ. 2024 р.` (uk).
 * Returns `''` for null, undefined, empty, or unparseable input.
 */
export const formatDate = (value: DateInput, lang: string): string =>
  format(value, lang, { year: 'numeric', month: 'short', day: 'numeric' });

/**
 * Compact date (month + day) for dense chart axis labels, e.g. `Jan 15` (en)
 * or `15 січ.` (uk). Returns `''` for null, undefined, empty, or unparseable input.
 */
export const formatDateShort = (value: DateInput, lang: string): string =>
  format(value, lang, { month: 'short', day: 'numeric' });
