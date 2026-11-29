import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { DonutChartPanel } from './charts/DonutChartPanel';
import type { ReportBudgetCategory, SpendSlice } from '../../types/reports';

export interface SpendByCategoryPanelProps {
  /**
   * The `spendByCategory` block of the project execution report payload
   * (PR-9): budget items only, non-zero categories only. The backend labels a
   * slice with the category KEY (the UI translates it), except for `other`,
   * where it carries `custom_category`, falling back to the plain `'other'`
   * key when that is null or blank. These slices are NOT a share of
   * `totalActual` (tasks carry no category).
   */
  spendByCategory: SpendSlice[];
}

const BUDGET_CATEGORIES: ReadonlySet<string> = new Set<ReportBudgetCategory>([
  'labor',
  'materials',
  'equipment',
  'subcontractors',
  'permits',
  'contingency',
  'other',
]);

/**
 * PR-9 spend-by-budget-category donut of the project execution report, the
 * SECONDARY money breakdown placed below the milestone donut (T34).
 *
 * Presentational and payload-driven: nothing is summed or re-bucketed here.
 * Only the display label is resolved, because the payload carries the
 * untranslated category key:
 * - a known category is shown through the existing `budgetCategory.*` keys;
 * - for `other`, a non-blank `custom_category` label from the payload is shown
 *   as is, and the generic translated `budgetCategory.other` is used when the
 *   payload fell back to the plain `'other'` key (null/blank custom label).
 *
 * The caption states that the chart covers budget items only, not task cost,
 * so it is never mistaken for a slice of the same total as the milestone chart
 * (the complement of T34's "all actual cost" caption). `DonutChartPanel`
 * requires the caption, and renders its empty state when there is no spend.
 */
export const SpendByCategoryPanel: React.FC<SpendByCategoryPanelProps> = ({ spendByCategory }) => {
  const { t } = useTranslation();

  const slices = useMemo<SpendSlice[]>(
    () =>
      spendByCategory.map((slice) => {
        const { category } = slice;
        if (category === null || !BUDGET_CATEGORIES.has(category)) {
          return slice;
        }
        const custom = slice.label.trim();
        if (category === 'other' && custom !== '' && custom !== 'other') {
          return { ...slice, label: custom };
        }
        return { ...slice, label: t(`budgetCategory.${category}`) };
      }),
    [spendByCategory, t]
  );

  return (
    <div data-testid="project-report-spend-by-category-panel">
      <DonutChartPanel
        slices={slices}
        title={t('reports.project.spendByCategory.title')}
        subtitle={t('reports.project.spendByCategory.subtitle')}
        caption={t('reports.project.spendByCategory.caption')}
      />
    </div>
  );
};
