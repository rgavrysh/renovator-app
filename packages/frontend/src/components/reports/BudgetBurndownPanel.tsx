import React from 'react';
import { useTranslation } from 'react-i18next';
import { LineChartPanel, type LineChartSeries } from './charts/LineChartPanel';
import { formatCurrency } from '../../utils/currency';
import type { BurndownSeries } from '../../types/reports';

export interface BudgetBurndownPanelProps {
  /**
   * The `burndown` block of the project execution report payload (PR-6). Only
   * the money lines (`planned`, `actualRemaining`) and `todayMarker` are used;
   * the task lines belong to the time burndown (T33).
   */
  burndown: BurndownSeries;
  /** `header.realizedToDate` (DM-3): where the actual-remaining line ends. */
  realizedToDate: number;
  /** `header.committedTotal` (DM-3): equals the headline total actual cost. */
  committedTotal: number;
}

const FIGURES_TEST_ID = 'project-report-budget-burndown-figures';

interface FigureProps {
  testId: string;
  label: string;
  description: string;
  value: string;
}

const Figure: React.FC<FigureProps> = ({ testId, label, description, value }) => (
  <div data-testid={testId} className="rounded-linear border border-border p-4">
    <p className="text-xs font-medium text-gray-700">{label}</p>
    <p className="mt-1 text-2xl font-semibold text-gray-900" data-testid={`${testId}-value`}>
      {value}
    </p>
    <p className="mt-2 text-xs text-gray-500">{description}</p>
  </div>
);

/**
 * PR-6 budget burndown of the project execution report: the planned baseline,
 * the actual-remaining line and a today marker, drawn by `LineChartPanel`.
 *
 * Everything comes from the payload; no metric is computed here. The one
 * judgement is DM-3 presentation: the actual line is built from realized
 * (dated) spend only, so it ends at `totalEstimated - realizedToDate` and never
 * reaches the headline total when incomplete tasks carry cost. When
 * `committedTotal` exceeds `realizedToDate` both are shown as separate labeled
 * numbers with a note saying why; when they are equal neither the pair nor the
 * note is rendered.
 *
 * "No dated spend" is read from the payload: `actualRemaining` is empty exactly
 * when there is no positive estimate or no non-zero dated spend (T13), in which
 * case the panel shows an empty state instead of a chart.
 */
export const BudgetBurndownPanel: React.FC<BudgetBurndownPanelProps> = ({
  burndown,
  realizedToDate,
  committedTotal,
}) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;

  const title = t('reports.project.budgetBurndown.title');
  const hasDatedSpend = burndown.actualRemaining.length > 0;

  // Both figures are server-rounded to cents, so compare at cent precision to
  // keep float noise from showing the note without cause.
  const differs =
    Number.isFinite(realizedToDate) &&
    Number.isFinite(committedTotal) &&
    Math.round((committedTotal - realizedToDate) * 100) > 0;

  const series: LineChartSeries[] = [
    {
      key: 'planned',
      name: t('reports.project.budgetBurndown.series.planned'),
      points: burndown.planned,
      color: '#6b7280',
      dashed: true,
    },
    {
      key: 'actual',
      name: t('reports.project.budgetBurndown.series.actual'),
      points: burndown.actualRemaining,
      color: '#4c51e8',
    },
  ];

  return (
    <div className="space-y-4" data-testid="project-report-budget-burndown-panel">
      {hasDatedSpend ? (
        <LineChartPanel
          series={series}
          today={burndown.todayMarker}
          title={title}
          subtitle={t('reports.project.budgetBurndown.subtitle')}
          yUnit={t('reports.project.budgetBurndown.yUnit')}
          formatValue={formatCurrency}
        />
      ) : (
        <div>
          <h3 className="text-ui font-medium text-gray-700">{title}</h3>
          <p
            role="status"
            data-testid="project-report-budget-burndown-empty"
            className="py-8 text-center text-ui text-gray-500"
          >
            {t('reports.project.budgetBurndown.empty')}
          </p>
        </div>
      )}

      {differs && (
        <div data-testid={FIGURES_TEST_ID} className="space-y-3">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Figure
              testId="project-report-budget-burndown-realized"
              label={t('reports.project.budgetBurndown.realized.label')}
              description={t('reports.project.budgetBurndown.realized.description')}
              value={formatCurrency(realizedToDate, lang)}
            />
            <Figure
              testId="project-report-budget-burndown-committed"
              label={t('reports.project.budgetBurndown.committed.label')}
              description={t('reports.project.budgetBurndown.committed.description')}
              value={formatCurrency(committedTotal, lang)}
            />
          </div>
          <p className="text-xs text-gray-500" data-testid="project-report-budget-burndown-note">
            {t('reports.project.budgetBurndown.note')}
          </p>
        </div>
      )}
    </div>
  );
};
