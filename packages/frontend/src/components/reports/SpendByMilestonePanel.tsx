import React from 'react';
import { useTranslation } from 'react-i18next';
import { DonutChartPanel } from './charts/DonutChartPanel';
import type { SpendSlice } from '../../types/reports';

export interface SpendByMilestonePanelProps {
  /**
   * The `spendByMilestone` block of the project execution report payload
   * (PR-8): one slice per milestone plus the Unassigned slice (§3). The slices
   * partition `totalActual` (tasks plus budget items), per D5 the Unassigned
   * cost is part of the total and only broken out here for display.
   */
  spendByMilestone: SpendSlice[];
}

/**
 * PR-8 spend-by-milestone donut of the project execution report, the PRIMARY
 * money breakdown (tasks carry most of the cost and have no category), so the
 * modal places it above the budget-category donut (T35).
 *
 * Presentational and payload-driven: nothing is summed or re-bucketed here.
 * `DonutChartPanel` owns the rendering rules this panel relies on:
 * - a non-zero Unassigned slice draws an arc even when it is the only slice;
 * - a zero-value Unassigned slice stays in the legend (§3: always displayed)
 *   but draws no arc;
 * - when every slice is zero (no actual cost) it shows its empty state and no
 *   chart or legend. The caption still renders under the empty state.
 *
 * The caption is the complement of T35's: this chart covers ALL actual cost
 * (tasks plus budget items), whereas the category chart covers budget items
 * only, so the two are never mistaken for slices of the same total.
 */
export const SpendByMilestonePanel: React.FC<SpendByMilestonePanelProps> = ({ spendByMilestone }) => {
  const { t } = useTranslation();

  return (
    <div data-testid="project-report-spend-by-milestone-panel">
      <DonutChartPanel
        slices={spendByMilestone}
        title={t('reports.project.spendByMilestone.title')}
        subtitle={t('reports.project.spendByMilestone.subtitle')}
        caption={t('reports.project.spendByMilestone.caption')}
      />
    </div>
  );
};
