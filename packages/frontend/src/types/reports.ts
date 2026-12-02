/**
 * Report DTO contracts, frontend mirror (T21).
 *
 * DELIBERATE DUPLICATION of
 * `packages/backend/src/services/reports/contracts.ts` (T9). There is no
 * shared types package in this monorepo today, and entity shapes are already
 * duplicated per file (`Project` is declared in both `pages/ProjectDetail.tsx`
 * and `pages/Dashboard.tsx`). This file follows that convention rather than
 * introducing a shared package.
 *
 * Keep field names, types and union members IDENTICAL to the backend module.
 * Drift is caught by `reports.contract.test.ts`, which compares this file
 * against `reports.contract.fixture.json`, a checked-in description of the
 * backend contract produced by `node scripts/report-contract-fixture.mjs`.
 * When the backend contract changes: update this file by hand, then rerun that
 * script to refresh the fixture. Doc comments are not compared and may differ.
 *
 * TYPE-ONLY module: it declares the JSON shapes returned by the project
 * execution report (`GET /api/reports/projects/:projectId`) and the renovator
 * portfolio report. It contains no runtime logic and imports nothing, so it
 * has zero runtime footprint.
 *
 * Conventions that apply to every type below:
 * - Money is a plain `number` in the project's single currency. The entities'
 *   `decimal` columns arrive from `pg` as strings; the report services coerce
 *   them with `Number()` before they reach a DTO.
 * - Dates are `IsoDate` strings (`YYYY-MM-DD`) as the API serializes `date`
 *   columns; timestamps never appear in a report DTO.
 * - A value that cannot be computed is `null`, never `NaN`/`Infinity`/`0`.
 *   `0` always means "computed, and zero".
 *
 * Each money field's doc comment names the definition from §3 of
 * docs/reporting-requirements.md that it must resolve to. Every number in a
 * report resolves to exactly one of those definitions; do not add a field that
 * redefines one.
 *
 * Backend source of truth: `services/reports/contracts.ts`.
 */

/** Calendar date, `YYYY-MM-DD`. */
export type IsoDate = string;

/**
 * Mirrors `ProjectStatus` in the backend's entities/Project.ts. Declared as
 * literals (the backend's `contracts.contract.test.ts` fails if the entity
 * enum and these values drift apart; this file's test guards the mirror).
 */
export type ReportProjectStatus =
  | 'planning'
  | 'active'
  | 'on_hold'
  | 'completed'
  | 'archived';

/**
 * Mirrors `MilestoneStatus` in the backend's entities/Milestone.ts.
 *
 * Note `'overdue'` is part of the stored enum but is never written by any code
 * path. Overdue-ness is reported through `MilestoneReportRow.isOverdue`, which
 * is derived from dates (§3), never from this status.
 */
export type ReportMilestoneStatus =
  | 'not_started'
  | 'in_progress'
  | 'completed'
  | 'overdue';

/** Mirrors `BudgetCategory` in the backend's entities/BudgetItem.ts. */
export type ReportBudgetCategory =
  | 'labor'
  | 'materials'
  | 'equipment'
  | 'subcontractors'
  | 'permits'
  | 'contingency'
  | 'other';

/**
 * Budget health, using the thresholds of `BudgetService.checkBudgetAlerts`:
 * `warning` when actual exceeds estimate by more than 10 percent, `critical`
 * beyond 20 percent. Underspend is never flagged (§3).
 */
export type BudgetHealth = 'ok' | 'warning' | 'critical';

/**
 * Size cohort by project area (§3): `small` < 50 sq.m., `medium` 50-90
 * inclusive, `large` > 90. `unknown` is the "no area recorded" bucket (DM-1):
 * projects without an area are counted there, never silently dropped.
 */
export type SizeCohort = 'small' | 'medium' | 'large' | 'unknown';

/**
 * Why outlier flagging is withheld for a cohort. Machine-readable so the UI
 * renders the explanation RR-8 requires from data instead of hardcoding it.
 */
export type OutlierSuppressionReason = 'insufficient_sample';

/**
 * The per-sq.m. metrics outlier flagging is based on (RR-8). Raw cost and raw
 * duration are reported as deviations but never flag on their own: a cohort
 * band such as medium (50-90 sq.m.) spans a 1.8x range, so flagging raw cost
 * would flag size rather than performance.
 */
export type OutlierMetric = 'costPerSqm' | 'daysPerSqm';

// ---------------------------------------------------------------------------
// Part 1: project execution report
// ---------------------------------------------------------------------------

/** PR-3 header block. */
export interface ProjectReportHeader {
  projectId: string;
  name: string;
  clientName: string | null;
  status: ReportProjectStatus;
  startDate: IsoDate | null;
  estimatedEndDate: IsoDate | null;
  /** Present only once the project has actually finished. */
  actualEndDate: IsoDate | null;

  /**
   * Total actual cost (§3) = `budgets.total_actual`
   * (= `total_actual_from_items` + `total_actual_from_tasks`). Read from the
   * budget row, never recomputed. Excludes `resources.cost`.
   */
  totalActual: number;

  /**
   * Estimated budget (§3) = `budgets.total_estimated`. The only estimate in
   * the system.
   */
  totalEstimated: number;

  /** `totalActual - totalEstimated`; positive means overspend. */
  varianceAbsolute: number;

  /**
   * `varianceAbsolute / totalEstimated * 100`. `null` when `totalEstimated` is
   * zero, so `Infinity`/`NaN` can never reach the UI.
   */
  variancePercent: number | null;

  /** §3 budget health (10/20 percent, overspend only). */
  budgetHealth: BudgetHealth;

  /**
   * DM-3: cost recognized to date. Counts only tasks with a non-null
   * `completed_date` plus dated budget items. This is where the actual
   * burndown line ends.
   *
   * Kept SEPARATE from `committedTotal` on purpose: collapsing the two hides
   * the gap DM-3 requires the UI to surface.
   */
  realizedToDate: number;

  /**
   * DM-3: total committed cost. Equals `budgets.total_actual` (§3) - every
   * task's `actual_price` regardless of status (see
   * `TaskService.calculateTotalTaskCosts`) plus all budget items. Always
   * `>= realizedToDate`; the difference is incomplete-task cost.
   */
  committedTotal: number;
}

/**
 * PR-4 progress block. The two percentages are distinct fields so the UI
 * labels them separately; neither is derived from the other.
 */
export interface ProjectProgress {
  /**
   * Current dashboard definition (`MilestoneService.calculateProgress`):
   * `Math.round(completed milestones / all milestones * 100)`, `0` for no
   * milestones. Known to read 100 for a one-milestone project.
   */
  milestoneCountPercent: number;

  /**
   * D3: summed actual cost of `completed` milestones divided by
   * `budgets.total_estimated`, as a percent. `null` when `totalEstimated` is
   * zero. NOT clamped to 100: above 100 means completed work already cost more
   * than the whole estimate.
   */
  costWeightedPercent: number | null;

  milestoneCount: number;
  completedMilestoneCount: number;
}

/** PR-5 milestone table row. */
export interface MilestoneReportRow {
  /** `null` only for the Unassigned bucket. */
  milestoneId: string | null;

  /**
   * First-class marker for the Unassigned bucket (§3): cost on tasks and
   * budget items with a null `milestone_id`. Always emitted, even when empty,
   * and never identified by a magic `null` id alone.
   */
  isUnassigned: boolean;

  /** Milestone name; for the Unassigned row, a stable display key (UI translates). */
  name: string;

  /** Sort key (PR-5); `null` for the Unassigned row, which sorts last. */
  orderIndex: number | null;

  targetDate: IsoDate | null;
  completedDate: IsoDate | null;

  /** `null` for the Unassigned row. */
  status: ReportMilestoneStatus | null;

  /**
   * §3 schedule variance: `completedDate - targetDate` in whole days, negative
   * meaning early. `null` until the milestone is completed.
   */
  scheduleVarianceDays: number | null;

  /** §3: computed from dates, never from `status === 'overdue'`. */
  isOverdue: boolean;

  taskCount: number;
  completedTaskCount: number;

  /**
   * Milestone actual (§3) = sum of `tasks.actual_price` plus sum of
   * `budget_items.actual_cost` for rows linked to this milestone (or to none,
   * for Unassigned).
   */
  actualCost: number;
}

/** One dated value on a burndown line. */
export interface BurndownPoint {
  date: IsoDate;
  value: number;
}

/**
 * PR-6 / PR-7 burndown data. All four lines come from one payload, so the D4
 * count/value toggle is a client-side render switch with no refetch.
 */
export interface BurndownSeries {
  /**
   * Planned money line: `totalEstimated` at start date, straight down to zero
   * at estimated end date (§1 baseline). Clamped at zero past the end date: when
   * `today` is later, a `{ today, 0 }` point extends the line. Empty when the
   * project lacks a start or estimated end date, has no positive estimate (no
   * budget set), or its end date is not after its start.
   */
  planned: BurndownPoint[];

  /**
   * Actual remaining money: `totalEstimated` minus cumulative DATED spend
   * (budget items on `expense_date`, falling back to `created_at` per DM-2,
   * plus tasks on `completed_date`). Excludes incomplete tasks (DM-3), so it
   * ends at `totalEstimated - realizedToDate`, not at the committed total.
   * Not clamped: a negative value means the project is over its estimate.
   * Empty when there is no budget set (no positive estimate) or no non-zero
   * dated spend (PR-10).
   */
  actualRemaining: BurndownPoint[];

  /**
   * PR-7 / D4 default view: tasks not yet completed, over time. This and
   * `remainingTaskValue` share identical dates, and are empty together when no
   * task has a `completed_date`.
   */
  remainingTaskCount: BurndownPoint[];

  /** PR-7 / D4: summed `actual_price` of tasks not yet completed, over time. */
  remainingTaskValue: BurndownPoint[];

  /** Injected `today` as data; the series builders never read the clock. */
  todayMarker: IsoDate;
}

/** One slice of a spend breakdown (PR-8, PR-9). */
export interface SpendSlice {
  /** Stable identifier: milestone id, `'unassigned'`, or the category key. */
  key: string;

  /** Display label; for `other` budget categories this is `custom_category`. */
  label: string;

  /** Actual cost in this slice (§3 definitions). */
  amount: number;

  /** Marks the Unassigned slice of the milestone breakdown (§3). */
  isUnassigned: boolean;

  /**
   * `true` for budget-category slices: they cover `budget_items` only and are
   * NOT a slice of `totalActual`, so the UI must label them as such (PR-9).
   * `false` for milestone slices, which partition `totalActual`.
   */
  itemsOnly: boolean;

  /** Set for budget-category slices, `null` for milestone slices. */
  category: ReportBudgetCategory | null;
}

/** Response of the project execution report endpoint. */
export interface ProjectReport {
  header: ProjectReportHeader;
  progress: ProjectProgress;
  /** Sorted by `orderIndex`; the Unassigned row is always last (PR-5). */
  milestones: MilestoneReportRow[];
  burndown: BurndownSeries;
  /** PR-8: includes the Unassigned slice. */
  spendByMilestone: SpendSlice[];
  /** PR-9: budget items only (see `SpendSlice.itemsOnly`). */
  spendByCategory: SpendSlice[];
}

// ---------------------------------------------------------------------------
// Part 2: renovator portfolio report
// ---------------------------------------------------------------------------

/**
 * Filters applied to every panel (RR-2, RR-3). Archived projects are excluded
 * unless `'archived'` is explicitly listed in `statuses`.
 */
export interface PortfolioFilters {
  statuses: ReportProjectStatus[];

  /**
   * D2: a project is included when its active span OVERLAPS
   * `[from, to]`. Active span is `start_date` to `actual_end_date` when
   * completed, otherwise `start_date` to today. Defaults to a trailing 12
   * months.
   */
  from: IsoDate;
  to: IsoDate;
}

/** RR-4 status summary row. */
export interface StatusSummaryRow {
  status: ReportProjectStatus;
  projectCount: number;
  /** Sum of `totalActual` (§3) over the projects in this status. */
  totalValue: number;
}

/** RR-5 KPI row. */
export interface PortfolioKpis {
  /** Projects with status `active` within the filters. */
  activeProjectCount: number;

  /**
   * Sum of `budgets.total_actual` (§3) across the filtered projects.
   * Includes Unassigned cost (D5).
   */
  totalActualCost: number;

  /**
   * Average cost per sq.m. across COMPLETED projects that have an area: the
   * arithmetic mean of each project's cost / area (the same definition as
   * `CohortStats.averageCostPerSqm`), not total cost / total area. `null` when
   * none qualify.
   */
  averageCostPerSqm: number | null;

  /**
   * Percent (0-100) of completed projects whose `actual_end_date` is on or
   * before `estimated_end_date`. `null` when no project is completed.
   */
  onTimeCompletionRate: number | null;
}

/**
 * Deviation of one project from its cohort average (RR-8), raw and per sq.m.
 * Each figure is `null` when it cannot be computed (no baseline, no area).
 */
export interface ProjectDeviation {
  /** `totalActual - cohort average total cost`. */
  costAbsolute: number | null;
  /** Percent of the cohort average total cost. */
  costPercent: number | null;
  /** `cost per sq.m. - cohort average cost per sq.m.`. */
  costPerSqmAbsolute: number | null;
  costPerSqmPercent: number | null;

  /** `durationDays - cohort average duration`. */
  durationAbsolute: number | null;
  durationPercent: number | null;
  /** `days per sq.m. - cohort average days per sq.m.`. */
  daysPerSqmAbsolute: number | null;
  daysPerSqmPercent: number | null;

  /**
   * `true` when the project is flagged as an outlier: a COMPLETED project in an
   * unsuppressed cohort whose cost per sq.m. or days per sq.m. is more than 25
   * percent above or below the cohort average. Always `false` while the cohort
   * is suppressed, and always `false` for a project that is not completed.
   * Equivalent to `outlierMetrics.length > 0`.
   */
  isOutlier: boolean;

  /**
   * The metrics that triggered the flag, in the fixed order `costPerSqm`,
   * `daysPerSqm`; empty unless `isOutlier`. Lets the UI explain the flag from
   * data (e.g. "cost per sq.m. 38% above the cohort average").
   */
  outlierMetrics: OutlierMetric[];

  /** `true` when flagging was withheld for this project's cohort. */
  suppressed: boolean;
  suppressionReason: OutlierSuppressionReason | null;
}

/**
 * RR-7 cohort statistics. Every average and median is computed from
 * COMPLETED projects only (§3 cohort baseline).
 */
export interface CohortStats {
  cohort: SizeCohort;

  /** All projects in the cohort, including in-progress ones (plotted only). */
  projectCount: number;

  /** Completed projects: the sample every figure below is computed from. */
  completedCount: number;

  /**
   * Completed projects that have a usable duration: the sample for
   * `averageDurationDays` and `averageDaysPerSqm`. At most `completedCount`.
   */
  durationSampleCount: number;

  /** Average of `totalActual`; includes Unassigned cost (D5). */
  averageTotalCost: number | null;
  medianTotalCost: number | null;

  /**
   * Arithmetic MEAN OF PER-PROJECT RATIOS (each project's cost / area), not
   * total cost / total area. Same definition as `PortfolioKpis`.
   */
  averageCostPerSqm: number | null;

  averageDurationDays: number | null;

  /** Mean of per-project ratios (each project's duration / area). */
  averageDaysPerSqm: number | null;

  /**
   * RR-8: `true` when `completedCount < 4`, so the label would carry no
   * meaning. The `'unknown'` cohort is always suppressed (no area, no
   * per-sq.m. baseline).
   */
  outlierFlaggingSuppressed: boolean;
  suppressionReason: OutlierSuppressionReason | null;
}

/**
 * One project in the portfolio, as plotted (RR-6) and compared (RR-7, RR-8).
 * Projects with no area (`areaSqm: null`, cohort `'unknown'`) use the same
 * shape but are returned in `PortfolioReport.projectsWithoutArea`, so the UI
 * can list them beneath the chart rather than omit them (DM-1).
 */
export interface ProjectBubblePoint {
  projectId: string;
  name: string;
  clientName: string | null;
  status: ReportProjectStatus;
  areaSqm: number | null;

  /** §3 total actual cost; Y axis and bubble size. Includes Unassigned (D5). */
  totalActual: number;

  durationDays: number | null;
  cohort: SizeCohort;

  /** `null` when the project has no cohort baseline to compare against. */
  deviation: ProjectDeviation | null;
}

/** Response of the portfolio report endpoint. */
export interface PortfolioReport {
  filters: PortfolioFilters;
  kpis: PortfolioKpis;
  /**
   * RR-4. One row per status in `filters.statuses`, in `ProjectStatus` enum
   * order, including statuses with no project (count 0, value 0).
   */
  statusSummary: StatusSummaryRow[];
  /**
   * RR-6: filtered projects WITH a recorded area, ready to plot (X = area).
   * Each carries its cohort and deviation.
   */
  projects: ProjectBubblePoint[];
  /**
   * RR-6, DM-1: filtered projects with NO recorded area, listed beneath the
   * chart rather than omitted. `areaSqm` is `null`, `cohort` is `'unknown'` and
   * `deviation` is `null`. They still count in the status summary, in
   * `kpis.totalActualCost` and in the `'unknown'` cohort's `projectCount`
   * (D5); they are only left out of area-dependent figures.
   */
  projectsWithoutArea: ProjectBubblePoint[];
  /** One entry per `SizeCohort`, including `'unknown'`. */
  cohorts: CohortStats[];
}
