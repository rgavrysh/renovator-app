/**
 * Pure size-cohort and outlier statistics (T14; RR-7, RR-8, DM-1, D5).
 *
 * No TypeORM import, no database access, and no clock. Duration is supplied by
 * the caller (computed with `projectDurationDays` from `schedule.ts`), so this
 * module needs no `today` and duration has a single source of truth.
 *
 * Definitions (spec §3, plus the maintainer-approved decisions in the plan):
 *
 * - **Cohort** by area: small < 50 sq.m., medium 50-90 inclusive, large > 90.
 *   A project with no usable area is `unknown`: counted, plotted, never dropped
 *   (DM-1), and never given per-sq.m. figures.
 * - **Total cost** is `budgets.total_actual`, which includes cost on tasks and
 *   budget items with no milestone (D5). Unassigned cost is never netted out.
 * - **Baseline = COMPLETED projects only** (`status === 'completed'`). In-progress
 *   projects are returned for plotting but excluded from every average, because
 *   partially-spent projects would drag them down. Archived projects are not
 *   completed and never contribute.
 * - **Per-sq.m. averages are the arithmetic mean of per-project ratios**
 *   (each project's cost / area), not total cost / total area. The same
 *   definition serves RR-5's KPI and RR-7's cohort figure.
 * - **Outlier rule (RR-8):** a COMPLETED project is flagged when its cost per
 *   sq.m. OR its days per sq.m. is more than `OUTLIER_THRESHOLD_PERCENT` (25)
 *   above or below its cohort average, provided the cohort has at least
 *   `MIN_COMPLETED_FOR_OUTLIERS` (4) completed projects. Raw cost and raw
 *   duration are reported as deviations but never flag on their own, because a
 *   cohort band spans a wide size range and raw cost would flag size, not
 *   performance. The project is part of its own baseline, so the average the UI
 *   shows is the one used for flagging.
 */

import type {
  CohortStats,
  OutlierMetric,
  ProjectDeviation,
  ReportProjectStatus,
  SizeCohort,
} from '../contracts';
import type { MoneyInput } from './money';

/** Completed projects needed in a cohort before outliers are flagged (RR-8). */
export const MIN_COMPLETED_FOR_OUTLIERS = 4;

/** A per-sq.m. metric more than this percent from the cohort average is an outlier. */
export const OUTLIER_THRESHOLD_PERCENT = 25;

/** Fixed order of the cohorts in `computeCohortStats` output. */
export const COHORT_ORDER: readonly SizeCohort[] = ['small', 'medium', 'large', 'unknown'];

/** Area as it arrives from the entity: `decimal` columns are strings from `pg`. */
export type AreaInput = number | string | null | undefined;

/** The slice of a project the cohort statistics need. */
export interface CohortProjectInput {
  status: ReportProjectStatus;
  /** `projects.area_sqm`, or absent when none is recorded (DM-1). */
  areaSqm: AreaInput;
  /**
   * `budgets.total_actual`, Unassigned cost included (D5). A project with no
   * budget is cost 0.
   */
  totalActual: MoneyInput;
  /**
   * Whole days, from `projectDurationDays`. `null` when unknown. Callers should
   * pass `null` for a completed project that has no actual end date, since the
   * fallback to "today" would make its duration grow every day.
   */
  durationDays: number | null;
}

const COHORT_THRESHOLD_SMALL_MAX = 50; // exclusive
const COHORT_THRESHOLD_MEDIUM_MAX = 90; // inclusive

/** A positive, finite area, or `null` for anything unusable. */
function toArea(value: AreaInput): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const area = Number(value);
  return Number.isFinite(area) && area > 0 ? area : null;
}

/** Coerces a money value; absent or non-numeric values count as 0. */
function toAmount(value: MoneyInput): number {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

/** A finite, non-negative duration, or `null`. */
function toDuration(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Exact median: the middle value, or the mean of the two middle values. */
function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

interface Derived {
  cohort: SizeCohort;
  completed: boolean;
  area: number | null;
  cost: number;
  costPerSqm: number | null;
  duration: number | null;
  daysPerSqm: number | null;
}

function derive(project: CohortProjectInput): Derived {
  const area = toArea(project.areaSqm);
  const cost = toAmount(project.totalActual);
  const duration = toDuration(project.durationDays);
  return {
    cohort: classifyCohort(project.areaSqm),
    completed: project.status === 'completed',
    area,
    cost,
    costPerSqm: area !== null ? cost / area : null,
    duration,
    daysPerSqm: area !== null && duration !== null ? duration / area : null,
  };
}

/**
 * Size cohort for an area in sq.m. (§3): under 50 is `small`, 50 to 90
 * INCLUSIVE is `medium`, over 90 is `large`. Absent, empty, non-numeric,
 * non-finite or non-positive areas are `unknown` (DM-1). Numeric strings such as
 * `"85.50"` are accepted, as `pg` returns decimals as strings.
 */
export function classifyCohort(areaSqm: AreaInput): SizeCohort {
  const area = toArea(areaSqm);
  if (area === null) {
    return 'unknown';
  }
  if (area < COHORT_THRESHOLD_SMALL_MAX) {
    return 'small';
  }
  if (area <= COHORT_THRESHOLD_MEDIUM_MAX) {
    return 'medium';
  }
  return 'large';
}

/**
 * Average cost per sq.m. across COMPLETED projects that have an area (the
 * RR-5 KPI): the mean of each project's cost / area, across all cohorts. `null`
 * when no completed project has an area. Defined here so the KPI and the
 * cohort figure cannot diverge.
 */
export function averageCostPerSqm(projects: readonly CohortProjectInput[]): number | null {
  const ratios: number[] = [];
  for (const project of projects) {
    const derived = derive(project);
    if (derived.completed && derived.costPerSqm !== null) {
      ratios.push(derived.costPerSqm);
    }
  }
  return mean(ratios);
}

/**
 * Per-cohort statistics (RR-7). Always returns exactly four entries, in the
 * order small, medium, large, unknown, including empty cohorts (counts of 0,
 * null figures, suppressed).
 *
 * Every figure is computed from COMPLETED projects only. `projectCount` counts
 * all projects in the cohort, so in-progress ones are visible but unused.
 *
 * The `unknown` cohort (no area) gets counts only: every average and the median
 * are `null`, because a mix of all sizes is not a baseline, and it is always
 * suppressed. A completed project with no usable duration still counts in
 * `completedCount` and the cost figures; it is excluded only from the duration
 * figures, whose sample size is `durationSampleCount`.
 *
 * `outlierFlaggingSuppressed` is true when `completedCount` is below
 * `MIN_COMPLETED_FOR_OUTLIERS`, with the machine-readable reason
 * `'insufficient_sample'` (RR-8). The `unknown` cohort shares that reason, so
 * a UI must distinguish "no area" from "small sample" by checking `cohort`.
 */
export function computeCohortStats(projects: readonly CohortProjectInput[]): CohortStats[] {
  const derived = projects.map(derive);

  return COHORT_ORDER.map((cohort): CohortStats => {
    const members = derived.filter((project) => project.cohort === cohort);
    const completed = members.filter((project) => project.completed);
    const isUnknown = cohort === 'unknown';
    const suppressed = isUnknown || completed.length < MIN_COMPLETED_FOR_OUTLIERS;

    const withDuration = completed.filter((project) => project.duration !== null);

    return {
      cohort,
      projectCount: members.length,
      completedCount: completed.length,
      durationSampleCount: isUnknown ? 0 : withDuration.length,
      averageTotalCost: isUnknown ? null : mean(completed.map((p) => p.cost)),
      medianTotalCost: isUnknown ? null : median(completed.map((p) => p.cost)),
      averageCostPerSqm: isUnknown
        ? null
        : mean(completed.map((p) => p.costPerSqm).filter((v): v is number => v !== null)),
      averageDurationDays: isUnknown
        ? null
        : mean(withDuration.map((p) => p.duration as number)),
      averageDaysPerSqm: isUnknown
        ? null
        : mean(withDuration.map((p) => p.daysPerSqm).filter((v): v is number => v !== null)),
      outlierFlaggingSuppressed: suppressed,
      suppressionReason: suppressed ? 'insufficient_sample' : null,
    };
  });
}

/** `value - average` and its percent of the average; null when not computable. */
function deviationOf(
  value: number | null,
  average: number | null
): { absolute: number | null; percent: number | null } {
  if (value === null || average === null) {
    return { absolute: null, percent: null };
  }
  const absolute = value - average;
  return { absolute, percent: average > 0 ? (absolute / average) * 100 : null };
}

/**
 * Deviation of a project from its cohort average (RR-8), in raw terms (total
 * cost, duration) and per-sq.m. terms, using the `CohortStats` produced by
 * `computeCohortStats` for the whole project set. The project's cohort is
 * looked up from its own area, so it cannot be paired with the wrong cohort.
 *
 * - Absolute deviation is `value - cohort average`; percent is that divided by
 *   the average, times 100, and `null` unless the average is greater than 0.
 *   Any figure the project lacks (no duration, no area) is `null`.
 * - Returns `null` exactly when there is no baseline to compare against: the
 *   project is in the `unknown` cohort, or its cohort has no completed project.
 * - In-progress projects get deviations (RR-8 covers every project; "already 40%
 *   over the average and still running" is useful) but are NEVER flagged.
 * - `suppressed` and `suppressionReason` mirror the cohort.
 *
 * Flagging: see the module header. `daysPerSqm` additionally needs
 * `durationSampleCount >= MIN_COMPLETED_FOR_OUTLIERS`, so a cohort where most
 * completed projects lack a duration cannot flag on duration.
 */
export function computeDeviations(
  project: CohortProjectInput,
  cohorts: readonly CohortStats[]
): ProjectDeviation | null {
  const own = derive(project);
  if (own.cohort === 'unknown') {
    return null;
  }

  const stats = cohorts.find((candidate) => candidate.cohort === own.cohort);
  if (!stats || stats.completedCount === 0) {
    return null;
  }

  const cost = deviationOf(own.cost, stats.averageTotalCost);
  const costPerSqm = deviationOf(own.costPerSqm, stats.averageCostPerSqm);
  const duration = deviationOf(own.duration, stats.averageDurationDays);
  const daysPerSqm = deviationOf(own.daysPerSqm, stats.averageDaysPerSqm);

  const outlierMetrics: OutlierMetric[] = [];
  if (own.completed && !stats.outlierFlaggingSuppressed) {
    const exceeds = (percent: number | null) =>
      percent !== null && Math.abs(percent) > OUTLIER_THRESHOLD_PERCENT;

    if (exceeds(costPerSqm.percent)) {
      outlierMetrics.push('costPerSqm');
    }
    if (
      stats.durationSampleCount >= MIN_COMPLETED_FOR_OUTLIERS &&
      exceeds(daysPerSqm.percent)
    ) {
      outlierMetrics.push('daysPerSqm');
    }
  }

  return {
    costAbsolute: cost.absolute,
    costPercent: cost.percent,
    costPerSqmAbsolute: costPerSqm.absolute,
    costPerSqmPercent: costPerSqm.percent,
    durationAbsolute: duration.absolute,
    durationPercent: duration.percent,
    daysPerSqmAbsolute: daysPerSqm.absolute,
    daysPerSqmPercent: daysPerSqm.percent,
    isOutlier: outlierMetrics.length > 0,
    outlierMetrics,
    suppressed: stats.outlierFlaggingSuppressed,
    suppressionReason: stats.suppressionReason,
  };
}
