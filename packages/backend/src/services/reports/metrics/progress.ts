/**
 * Pure progress metrics (T12).
 *
 * No TypeORM import and no database access. Two deliberately different
 * measures of "how finished is this project" (PR-4), returned as distinctly
 * named fields so the UI can label them separately:
 *
 * - `milestoneCountPercent`: the current dashboard definition. Kept identical
 *   to `MilestoneService.calculateProgress` so the report agrees with the
 *   dashboard. It is known to be misleading on small projects: a project with a
 *   single completed milestone reads 100 percent regardless of cost or tasks.
 * - `costWeightedPercent` (decision D3): the actual cost of COMPLETED
 *   milestones divided by `budgets.total_estimated`. It answers "how much of the
 *   budgeted work is finished", so it is expected to diverge from the count.
 *
 * `MilestoneService.calculateProgress` is duplicated here rather than
 * refactored, so the dashboard path and its tests are untouched.
 */

import type { ProjectProgress, ReportMilestoneStatus } from '../contracts';
import type { MoneyInput } from './money';

/** The slice of a milestone the progress metrics need. */
export interface MilestoneProgressInput {
  /**
   * Stored milestone status. Only `'completed'` counts as finished; `'overdue'`
   * (never actually written) and the other values do not.
   */
  status: ReportMilestoneStatus;
  /**
   * Milestone actual cost (§3): the sum of its tasks' `actual_price` plus its
   * budget items' `actual_cost`. Computed by the caller (T16).
   */
  actualCost: MoneyInput;
}

/** Coerces a money value; absent or non-numeric values count as 0. */
function toAmount(value: MoneyInput): number {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

function countCompleted(milestones: readonly MilestoneProgressInput[]): number {
  return milestones.filter((milestone) => milestone.status === 'completed').length;
}

/**
 * Milestone-count progress, as a whole percent. Reproduces
 * `MilestoneService.calculateProgress` exactly:
 * `Math.round(completed / total * 100)`, and `0` for an empty list.
 */
export function milestoneCountProgress(
  milestones: readonly MilestoneProgressInput[]
): number {
  if (milestones.length === 0) {
    return 0;
  }
  return Math.round((countCompleted(milestones) / milestones.length) * 100);
}

/**
 * Cost-weighted progress (D3), as a percent:
 *
 * `sum(actual cost of milestones with status 'completed') / totalEstimated * 100`
 *
 * - `null` when `totalEstimated` is not positive: there is no budget to measure
 *   against, and `Infinity`/`NaN` must never reach the UI.
 * - NOT clamped to 100. A value above 100 is a legitimate reading: completed
 *   milestones have already cost more than the entire estimate. Hiding that
 *   would defeat the purpose of the measure.
 * - NOT rounded; the UI formats for display (unlike the count measure, whose
 *   rounding is inherited from the dashboard).
 * - Incomplete milestones never contribute to the numerator, however much has
 *   been spent on them. The Unassigned bucket is not a milestone and has no
 *   status, so callers must not pass it in.
 */
export function costWeightedProgress(
  milestones: readonly MilestoneProgressInput[],
  totalEstimated: number
): number | null {
  if (!(totalEstimated > 0)) {
    return null;
  }

  let completedCost = 0;
  for (const milestone of milestones) {
    if (milestone.status === 'completed') {
      completedCost += toAmount(milestone.actualCost);
    }
  }

  return (completedCost / totalEstimated) * 100;
}

/**
 * Both progress measures plus the counts behind the milestone figure, in the
 * `ProjectProgress` report shape (PR-4).
 */
export function computeProgress(
  milestones: readonly MilestoneProgressInput[],
  totalEstimated: number
): ProjectProgress {
  return {
    milestoneCountPercent: milestoneCountProgress(milestones),
    costWeightedPercent: costWeightedProgress(milestones, totalEstimated),
    milestoneCount: milestones.length,
    completedMilestoneCount: countCompleted(milestones),
  };
}
