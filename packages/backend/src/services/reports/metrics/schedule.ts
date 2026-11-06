/**
 * Pure schedule and duration metrics (T11).
 *
 * No TypeORM import, no database access, and no clock: `today` is always a
 * parameter, so every result is deterministic.
 *
 * All functions work in WHOLE CALENDAR DAYS. Each input is first reduced to a
 * calendar-day number (days since the Unix epoch, computed in UTC), and results
 * are differences of those integers. That makes the arithmetic independent of
 * the process timezone and of daylight-saving changes, which a millisecond
 * difference divided by 24h is not (a local span across a DST change is 23 or
 * 25 hours long on that day).
 *
 * How an input becomes a calendar day:
 * - `YYYY-MM-DD` strings (how the API serializes every `date` column) are taken
 *   literally; they are never shifted by a timezone.
 * - `Date` objects and other date-time strings use their LOCAL calendar date,
 *   matching `MilestoneService.checkOverdueMilestones`, which builds its
 *   threshold with `setHours(0, 0, 0, 0)`.
 * - Absent, empty or unparseable input is "no date" and yields `null`
 *   (or `false` for `isOverdue`), never `NaN`.
 */

import type { DateInput } from './money';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Reduces a date input to whole days since the epoch, or `null` if absent/invalid. */
function toDayNumber(value: DateInput): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (typeof value === 'string') {
    const match = DATE_ONLY.exec(value);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      const utc = new Date(Date.UTC(year, month - 1, day));
      // Reject impossible dates such as 2026-02-30 instead of rolling them over.
      if (
        utc.getUTCFullYear() !== year ||
        utc.getUTCMonth() !== month - 1 ||
        utc.getUTCDate() !== day
      ) {
        return null;
      }
      return Math.round(utc.getTime() / MS_PER_DAY);
    }
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return Math.round(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / MS_PER_DAY
  );
}

/** `later - earlier` in whole days, or `null` if either date is absent/invalid. */
function daysBetween(earlier: DateInput, later: DateInput): number | null {
  const from = toDayNumber(earlier);
  const to = toDayNumber(later);
  if (from === null || to === null) {
    return null;
  }
  return to - from;
}

/**
 * Milestone schedule variance (§3): `completedDate - targetDate` in whole days.
 * Negative means early, positive late, `0` on time. `null` while the milestone
 * is not completed (no `completedDate`).
 *
 * Equivalent to `MilestoneList.getForecastVarianceDays`
 * (`Math.round((completed - target) / msPerDay)`) for date columns, without its
 * timezone and DST sensitivity.
 */
export function scheduleVarianceDays(
  targetDate: DateInput,
  completedDate: DateInput
): number | null {
  return daysBetween(targetDate, completedDate);
}

/**
 * Whether a milestone is overdue (§3), computed purely from dates and NEVER
 * from `MilestoneStatus`. `MilestoneStatus.OVERDUE` is not written by any code
 * path, so a status-based check would always read zero.
 *
 * A milestone is overdue when it has not been completed (no `completedDate`)
 * and its target date is strictly before `today`. A milestone due today is not
 * yet overdue. This is the same rule `MilestoneService.checkOverdueMilestones`
 * queries (`targetDate < today AND status != completed`), with "completed"
 * expressed as having a completed date. A milestone completed late is not
 * overdue; its lateness is reported by `scheduleVarianceDays`.
 *
 * Missing or invalid `targetDate` or `today` is not overdue.
 */
export function isOverdue(
  targetDate: DateInput,
  completedDate: DateInput,
  today: DateInput
): boolean {
  if (toDayNumber(completedDate) !== null) {
    return false;
  }
  const target = toDayNumber(targetDate);
  const now = toDayNumber(today);
  if (target === null || now === null) {
    return false;
  }
  return target < now;
}

/**
 * Project duration (§3) in whole days: `actualEndDate - startDate` once the
 * project has an actual end date (it is completed), otherwise
 * `today - startDate`. `null` without a valid start date.
 *
 * The value is the plain difference and can be negative for a project whose
 * start date is still in the future; callers decide how to present that.
 */
export function projectDurationDays(
  startDate: DateInput,
  actualEndDate: DateInput,
  today: DateInput
): number | null {
  const end = toDayNumber(actualEndDate) !== null ? actualEndDate : today;
  return daysBetween(startDate, end);
}

/**
 * Planned duration (§3) in whole days: `estimatedEndDate - startDate`. `null`
 * if either date is absent or invalid.
 */
export function plannedDurationDays(
  startDate: DateInput,
  estimatedEndDate: DateInput
): number | null {
  return daysBetween(startDate, estimatedEndDate);
}
