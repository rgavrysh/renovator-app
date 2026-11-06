/**
 * Pure burndown series builders (T13; PR-6, PR-7, D4, DM-2, DM-3).
 *
 * No TypeORM import, no database access, and no clock: `today` is always a
 * parameter, so every result is deterministic.
 *
 * Output shape: each line is an ascending array of `{ date: 'YYYY-MM-DD', value }`
 * points. The lines do NOT share a date grid, they only share a time axis, so a
 * chart must plot them on a time (or day-number) axis, not a categorical one.
 *
 * Event-driven lines (actual remaining money, remaining task count, remaining
 * task value) follow the same rules:
 * - Events are grouped by calendar day: several events on one day are one point.
 * - A starting anchor `{ startDate, full amount }` is added only when the start
 *   date is valid and strictly before the first event. Events dated before the
 *   start get no anchor; the line simply begins at the first event.
 * - If `today` is after the last event, the last value is carried forward to
 *   `today` so the line reaches the "today" marker.
 * - Events are never cut off at `today`. Future-dated spend stays in, so the
 *   actual line ends at `totalEstimated - realizedToDate` (T10).
 *
 * Dates are handled as whole calendar days with the same conventions as
 * `schedule.ts` (`YYYY-MM-DD` taken literally, `Date` objects by local calendar
 * date), so results do not depend on the process timezone or DST. The small
 * day and money helpers are private copies, to keep this task inside its file
 * list.
 */

import type { BurndownPoint, BurndownSeries, IsoDate } from '../contracts';
import type {
  BudgetItemCostInput,
  DateInput,
  MoneyInput,
  TaskCostInput,
} from './money';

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

/** Formats a day number as `YYYY-MM-DD`. */
function toIsoDate(dayNumber: number): IsoDate {
  return new Date(dayNumber * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Coerces a money value; absent or non-numeric values count as 0. */
function toAmount(value: MoneyInput): number {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

/** Sums amounts per calendar day, returned ascending by day. */
function groupByDay(
  events: ReadonlyArray<{ day: number; amount: number }>
): Array<{ day: number; amount: number }> {
  const totals = new Map<number, number>();
  for (const { day, amount } of events) {
    totals.set(day, (totals.get(day) ?? 0) + amount);
  }
  return [...totals.entries()]
    .map(([day, amount]) => ({ day, amount }))
    .sort((a, b) => a.day - b.day);
}

/**
 * Turns day-grouped decrements into a "remaining" line: begins at `startValue`
 * and subtracts each day's amount. Applies the anchor and carry-forward rules
 * from the module header.
 */
function buildRemainingLine(
  startValue: number,
  grouped: ReadonlyArray<{ day: number; amount: number }>,
  startDay: number | null,
  todayDay: number | null
): BurndownPoint[] {
  if (grouped.length === 0) {
    return [];
  }

  const points: BurndownPoint[] = [];

  if (startDay !== null && startDay < grouped[0].day) {
    points.push({ date: toIsoDate(startDay), value: startValue });
  }

  let remaining = startValue;
  for (const { day, amount } of grouped) {
    remaining -= amount;
    points.push({ date: toIsoDate(day), value: remaining });
  }

  const lastDay = grouped[grouped.length - 1].day;
  if (todayDay !== null && todayDay > lastDay) {
    points.push({ date: toIsoDate(todayDay), value: remaining });
  }

  return points;
}

/**
 * Planned money line (spec §1 "Burndown baseline"): a straight line from
 * `totalEstimated` at the start date down to zero at the estimated end date.
 *
 * The line is two points. When `today` is after the estimated end date a third
 * point `{ today, 0 }` is added, so the line holds at zero rather than going
 * negative (the clamp). A `today` on or before the end date adds nothing.
 *
 * Returns `[]` when there is no baseline to draw: no positive estimate (PR-10
 * "no budget set"), a missing or invalid start or end date, or an end date that
 * is not after the start.
 */
export function buildPlannedLine(
  totalEstimated: number,
  startDate: DateInput,
  estimatedEndDate: DateInput,
  today?: DateInput
): BurndownPoint[] {
  if (!(totalEstimated > 0)) {
    return [];
  }

  const startDay = toDayNumber(startDate);
  const endDay = toDayNumber(estimatedEndDate);
  if (startDay === null || endDay === null || endDay <= startDay) {
    return [];
  }

  const points: BurndownPoint[] = [
    { date: toIsoDate(startDay), value: totalEstimated },
    { date: toIsoDate(endDay), value: 0 },
  ];

  const todayDay = toDayNumber(today);
  if (todayDay !== null && todayDay > endDay) {
    points.push({ date: toIsoDate(todayDay), value: 0 });
  }

  return points;
}

/**
 * Actual remaining money line (PR-6): `totalEstimated` minus cumulative DATED
 * spend.
 *
 * Spend events are:
 * - budget items, dated by `expenseDate`, falling back to `createdAt` (DM-2);
 * - tasks with a `completedDate`, dated by it (DM-3). Tasks without one are
 *   excluded, so the line ends at `totalEstimated - realizedToDate` and does
 *   NOT reach the committed total.
 *
 * Zero-amount events are dropped so they cannot produce a flat but "non-empty"
 * line. The line is NOT clamped: a negative value means the project is over
 * its estimate, consistent with D3's no-clamp rule. A negative item cost
 * (refund) raises the line.
 *
 * Returns `[]` (never throws) when there is no positive estimate (PR-10 "no
 * budget set") or no non-zero dated spend (PR-10 "no dated spend").
 */
export function buildActualRemainingLine(
  totalEstimated: number,
  tasks: readonly TaskCostInput[],
  budgetItems: readonly BudgetItemCostInput[],
  startDate: DateInput,
  today: DateInput
): BurndownPoint[] {
  if (!(totalEstimated > 0)) {
    return [];
  }

  const events: Array<{ day: number; amount: number }> = [];

  for (const item of budgetItems) {
    const day = toDayNumber(item.expenseDate) ?? toDayNumber(item.createdAt);
    const amount = toAmount(item.actualCost);
    if (day !== null && amount !== 0) {
      events.push({ day, amount });
    }
  }

  for (const task of tasks) {
    const day = toDayNumber(task.completedDate);
    const amount = toAmount(task.actualPrice);
    if (day !== null && amount !== 0) {
      events.push({ day, amount });
    }
  }

  return buildRemainingLine(
    totalEstimated,
    groupByDay(events),
    toDayNumber(startDate),
    toDayNumber(today)
  );
}

/** Both time-burndown lines (PR-7, D4), over identical dates. */
export interface RemainingTaskLines {
  /** Tasks not yet completed, over time. */
  remainingTaskCount: BurndownPoint[];
  /** Summed `actualPrice` of tasks not yet completed, over time. */
  remainingTaskValue: BurndownPoint[];
}

/**
 * Time burndown (PR-7), returning BOTH units from one call (D4) so the UI
 * toggle is a pure render switch with no refetch.
 *
 * Both lines start from ALL tasks, completed or not (the count of tasks, and
 * the sum of `actualPrice`), and step down on each task's `completedDate`. They
 * therefore end at the incomplete tasks' count and value, the time-chart
 * counterpart of the DM-3 committed-vs-realized gap. "Completed" means having a
 * `completedDate`, consistent with T10, not a status value.
 *
 * The two lines always have the same dates, so a task with a null or zero price
 * lowers the count but leaves the value flat. Both lines are `[]` together when
 * no task has a `completedDate` (PR-10 "no completed tasks").
 */
export function buildRemainingTaskLines(
  tasks: readonly TaskCostInput[],
  startDate: DateInput,
  today: DateInput
): RemainingTaskLines {
  const completions: Array<{ day: number; count: number; value: number }> = [];
  let totalValue = 0;

  for (const task of tasks) {
    const value = toAmount(task.actualPrice);
    totalValue += value;
    const day = toDayNumber(task.completedDate);
    if (day !== null) {
      completions.push({ day, count: 1, value });
    }
  }

  if (completions.length === 0) {
    return { remainingTaskCount: [], remainingTaskValue: [] };
  }

  const startDay = toDayNumber(startDate);
  const todayDay = toDayNumber(today);

  // Group once so both lines are guaranteed to share their dates.
  const byDay = new Map<number, { count: number; value: number }>();
  for (const { day, count, value } of completions) {
    const entry = byDay.get(day) ?? { count: 0, value: 0 };
    entry.count += count;
    entry.value += value;
    byDay.set(day, entry);
  }
  const days = [...byDay.keys()].sort((a, b) => a - b);

  const counts = days.map((day) => ({ day, amount: byDay.get(day)!.count }));
  const values = days.map((day) => ({ day, amount: byDay.get(day)!.value }));

  return {
    remainingTaskCount: buildRemainingLine(tasks.length, counts, startDay, todayDay),
    remainingTaskValue: buildRemainingLine(totalValue, values, startDay, todayDay),
  };
}

/** Everything `buildBurndown` needs, as plain values. */
export interface BurndownInput {
  /** `budgets.total_estimated`. */
  totalEstimated: number;
  startDate: DateInput;
  estimatedEndDate: DateInput;
  /** Injected "today"; the builders never read the clock. */
  today: DateInput;
  tasks: readonly TaskCostInput[];
  budgetItems: readonly BudgetItemCostInput[];
}

/**
 * Builds the full `BurndownSeries` contract: planned line, actual remaining
 * line, both task lines, and the today marker as data.
 *
 * Throws `RangeError` when `today` is missing or invalid. That is a caller bug
 * rather than a data state, and the contract has no null marker to fall back
 * on. Every data-driven degradation (no budget, no dated spend, no completed
 * tasks, missing dates) yields empty lines instead of throwing.
 */
export function buildBurndown(input: BurndownInput): BurndownSeries {
  const todayDay = toDayNumber(input.today);
  if (todayDay === null) {
    throw new RangeError('buildBurndown requires a valid "today"');
  }

  const { remainingTaskCount, remainingTaskValue } = buildRemainingTaskLines(
    input.tasks,
    input.startDate,
    input.today
  );

  return {
    planned: buildPlannedLine(
      input.totalEstimated,
      input.startDate,
      input.estimatedEndDate,
      input.today
    ),
    actualRemaining: buildActualRemainingLine(
      input.totalEstimated,
      input.tasks,
      input.budgetItems,
      input.startDate,
      input.today
    ),
    remainingTaskCount,
    remainingTaskValue,
    todayMarker: toIsoDate(todayDay),
  };
}
