import React from 'react';
import { useTranslation } from 'react-i18next';
import type { PortfolioKpis } from '../../types/reports';
import { formatCurrency } from '../../utils/currency';

export interface PortfolioKpiRowProps {
  /**
   * The `kpis` block of the portfolio report payload (RR-5), shown as given.
   * `averageCostPerSqm` is `null` when no completed project has an area, and
   * `onTimeCompletionRate` (a 0-100 percent) is `null` when no completed
   * project has an actual end date to judge; both render as a dash with a hint.
   */
  kpis: PortfolioKpis;
}

const EM_DASH = '—';

const toLocale = (lang: string): string => (lang?.startsWith('uk') ? 'uk-UA' : 'en-US');

interface KpiProps {
  testId: string;
  label: string;
  value: string;
  /** What the figure is based on; always shown. */
  basis: string;
  /** Explains a dash; only passed when the payload value is `null`. */
  emptyHint?: string;
}

const Kpi: React.FC<KpiProps> = ({ testId, label, value, basis, emptyHint }) => (
  <li data-testid={testId} className="flex flex-col gap-1 rounded-linear border border-border p-3">
    <span className="text-ui-sm text-gray-500">{label}</span>
    <span data-testid={`${testId}-value`} className="text-2xl font-bold text-gray-900">
      {value}
    </span>
    <span data-testid={`${testId}-basis`} className="text-ui-sm text-gray-500">
      {basis}
    </span>
    {emptyHint !== undefined && (
      <span data-testid={`${testId}-hint`} className="text-ui-sm text-gray-600">
        {emptyHint}
      </span>
    )}
  </li>
);

/**
 * RR-5 KPI row of the portfolio report: active project count, total portfolio
 * actual cost, average cost per sq.m. and on-time completion rate.
 *
 * Presentational and payload-driven (X-4): the server computes every figure and
 * this component only formats it (money via `formatCurrency`, the rate as a
 * percent). A `null` average cost per sq.m. or on-time rate renders a dash with
 * an explanatory hint, never `0`, which would read as a real measurement
 * (RR-9, DM-1). The on-time rate is labelled with its definition so it is not
 * mistaken for a schedule-variance average.
 */
export const PortfolioKpiRow: React.FC<PortfolioKpiRowProps> = ({ kpis }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;

  const { activeProjectCount, totalActualCost, averageCostPerSqm, onTimeCompletionRate } = kpis;

  const costPerSqm =
    averageCostPerSqm === null ? EM_DASH : formatCurrency(averageCostPerSqm, lang);
  const onTimeRate =
    onTimeCompletionRate === null
      ? EM_DASH
      : `${new Intl.NumberFormat(toLocale(lang), { maximumFractionDigits: 1 }).format(
          onTimeCompletionRate
        )}%`;

  return (
    <div data-testid="portfolio-kpi-row">
      <h2 className="text-ui font-semibold text-gray-900">{t('reports.portfolio.panels.kpis')}</h2>
      <p className="mt-1 text-ui-sm text-gray-500">{t('reports.portfolio.kpis.hint')}</p>

      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          testId="portfolio-kpi-active-projects"
          label={t('reports.portfolio.kpis.activeProjects')}
          value={String(activeProjectCount)}
          basis={t('reports.portfolio.kpis.activeProjectsBasis')}
        />
        <Kpi
          testId="portfolio-kpi-total-cost"
          label={t('reports.portfolio.kpis.totalActualCost')}
          value={formatCurrency(totalActualCost, lang)}
          basis={t('reports.portfolio.kpis.totalActualCostBasis')}
        />
        <Kpi
          testId="portfolio-kpi-cost-per-sqm"
          label={t('reports.portfolio.kpis.averageCostPerSqm')}
          value={costPerSqm}
          basis={t('reports.portfolio.kpis.averageCostPerSqmBasis')}
          emptyHint={
            averageCostPerSqm === null ? t('reports.portfolio.kpis.averageCostPerSqmEmpty') : undefined
          }
        />
        <Kpi
          testId="portfolio-kpi-on-time-rate"
          label={t('reports.portfolio.kpis.onTimeRate')}
          value={onTimeRate}
          basis={t('reports.portfolio.kpis.onTimeRateDefinition')}
          emptyHint={
            onTimeCompletionRate === null ? t('reports.portfolio.kpis.onTimeRateEmpty') : undefined
          }
        />
      </ul>
    </div>
  );
};
