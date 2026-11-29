import React from 'react';
import { useTranslation } from 'react-i18next';
import type { CohortStats, SizeCohort } from '../../types/reports';
import { formatCurrency } from '../../utils/currency';

export interface CohortAnalysisTableProps {
  /**
   * The `cohorts` block of the portfolio report payload (RR-7): one entry per
   * `SizeCohort`, including `'unknown'`. Every figure is computed server-side
   * from COMPLETED projects only (§3 cohort baseline) and is shown as given;
   * `null` figures render as an em dash, never `0`. Stats are looked up by
   * `cohort` key, so the order of the array does not matter.
   */
  cohorts: CohortStats[];
}

const EM_DASH = '—';

/**
 * The three size bands, always rendered in this order. A fixed list (rather
 * than the payload's contents) keeps an empty band on screen as a row of
 * dashes instead of silently omitting it. `unknown` is deliberately not here:
 * it is "no area recorded", not a fourth size band (DM-1).
 */
const SIZE_BANDS = ['small', 'medium', 'large'] as const satisfies readonly SizeCohort[];

/**
 * §3 band edges (under 50 sq.m. is small, 50 to 90 inclusive is medium, over
 * 90 is large), shown so the reader knows the bands without opening the spec.
 * Display text only: the server classifies each project (`classifyCohort`),
 * and the payload carries no thresholds of its own.
 */
const BAND_EDGES = { smallBelow: 50, mediumUpTo: 90 } as const;

const toLocale = (lang: string): string => (lang?.startsWith('uk') ? 'uk-UA' : 'en-US');

const HEADER_CELL = 'px-3 py-2 text-left text-xs font-medium text-gray-500';
const NUMERIC_HEADER_CELL = `${HEADER_CELL} text-right`;
const GROUP_HEADER_CELL =
  'px-3 pt-2 pb-1 text-center text-xs font-semibold text-gray-700 border-l border-border';
const NUMERIC_CELL = 'px-3 py-2 text-right text-ui tabular-nums text-gray-700 whitespace-nowrap';

/**
 * RR-7 cohort comparison table of the portfolio report: per size band, the
 * project count and the five completed-project statistics (average and median
 * total cost, average cost per sq.m., average duration in days, average days
 * per sq.m.), with raw totals and per-sq.m. normalised values side by side
 * (§1 cohort comparison decision).
 *
 * Presentational and payload-driven (X-4): nothing is derived here beyond
 * number formatting. The small / medium / large rows are rendered from a fixed
 * list and matched to the payload by cohort key, so a band with no projects (or
 * no payload entry) shows a count of 0 with dashes rather than disappearing.
 * The `'unknown'` cohort is shown as a separate "no area recorded" count below
 * the table, never as a row.
 */
export const CohortAnalysisTable: React.FC<CohortAnalysisTableProps> = ({ cohorts }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;

  const numberFormat = (maxFractionDigits: number) =>
    new Intl.NumberFormat(toLocale(lang), { maximumFractionDigits: maxFractionDigits });
  const days = numberFormat(1);
  const daysPerSqm = numberFormat(2);

  const money = (value: number | null): string =>
    value === null ? EM_DASH : formatCurrency(value, lang);

  const statsFor = (cohort: SizeCohort): CohortStats | undefined =>
    cohorts.find((candidate) => candidate.cohort === cohort);

  const bandRange = (cohort: (typeof SIZE_BANDS)[number]): string => {
    switch (cohort) {
      case 'small':
        return t('reports.portfolio.cohorts.bands.small.range', { max: BAND_EDGES.smallBelow });
      case 'medium':
        return t('reports.portfolio.cohorts.bands.medium.range', {
          min: BAND_EDGES.smallBelow,
          max: BAND_EDGES.mediumUpTo,
        });
      case 'large':
        return t('reports.portfolio.cohorts.bands.large.range', { min: BAND_EDGES.mediumUpTo });
    }
  };

  const renderRow = (cohort: (typeof SIZE_BANDS)[number]) => {
    const stats = statsFor(cohort);
    const projectCount = stats?.projectCount ?? 0;
    const testId = `portfolio-cohort-row-${cohort}`;

    return (
      <tr
        key={cohort}
        data-testid={testId}
        data-empty={projectCount === 0 ? 'true' : 'false'}
        className="border-t border-border align-top"
      >
        <th scope="row" className="px-3 py-2 text-left text-ui font-medium text-gray-900">
          <span>{t(`reports.portfolio.cohorts.bands.${cohort}.label`)}</span>
          <span
            data-testid={`portfolio-cohort-${cohort}-range`}
            className="mt-0.5 block text-xs font-normal text-gray-500"
          >
            {bandRange(cohort)}
          </span>
        </th>
        <td className={NUMERIC_CELL} data-testid={`portfolio-cohort-${cohort}-count`}>
          <span className="font-medium text-gray-900">{projectCount}</span>
          <span className="mt-0.5 block text-xs text-gray-500">
            {t('reports.portfolio.cohorts.completedCount', { count: stats?.completedCount ?? 0 })}
          </span>
        </td>
        <td className={`${NUMERIC_CELL} border-l border-border`} data-testid={`portfolio-cohort-${cohort}-avg-cost`}>
          {money(stats?.averageTotalCost ?? null)}
        </td>
        <td className={NUMERIC_CELL} data-testid={`portfolio-cohort-${cohort}-median-cost`}>
          {money(stats?.medianTotalCost ?? null)}
        </td>
        <td className={NUMERIC_CELL} data-testid={`portfolio-cohort-${cohort}-avg-days`}>
          {stats?.averageDurationDays == null ? EM_DASH : days.format(stats.averageDurationDays)}
        </td>
        <td
          className={`${NUMERIC_CELL} border-l border-border`}
          data-testid={`portfolio-cohort-${cohort}-avg-cost-sqm`}
        >
          {money(stats?.averageCostPerSqm ?? null)}
        </td>
        <td className={NUMERIC_CELL} data-testid={`portfolio-cohort-${cohort}-avg-days-sqm`}>
          {stats?.averageDaysPerSqm == null ? EM_DASH : daysPerSqm.format(stats.averageDaysPerSqm)}
        </td>
      </tr>
    );
  };

  const noAreaCount = statsFor('unknown')?.projectCount ?? 0;

  return (
    <div data-testid="portfolio-cohort-analysis">
      <h2 className="text-ui font-semibold text-gray-900">{t('reports.portfolio.panels.cohorts')}</h2>
      <p className="mt-1 text-ui-sm text-gray-500" data-testid="portfolio-cohort-bands-hint">
        {t('reports.portfolio.cohorts.bandsHint', {
          small: BAND_EDGES.smallBelow,
          medium: BAND_EDGES.mediumUpTo,
        })}
      </p>
      <p className="mt-1 text-ui-sm text-gray-700" data-testid="portfolio-cohort-baseline">
        {t('reports.portfolio.cohorts.baseline')}
      </p>

      <div className="mt-4 overflow-x-auto" data-testid="portfolio-cohort-table-scroll">
        <table
          className="w-full min-w-[44rem] border-collapse"
          aria-label={t('reports.portfolio.panels.cohorts')}
          data-testid="portfolio-cohort-table"
        >
          <thead className="bg-gray-50">
            <tr>
              <td colSpan={2} />
              <th scope="colgroup" colSpan={3} className={GROUP_HEADER_CELL}>
                {t('reports.portfolio.cohorts.groups.raw')}
              </th>
              <th scope="colgroup" colSpan={2} className={GROUP_HEADER_CELL}>
                {t('reports.portfolio.cohorts.groups.perSqm')}
              </th>
            </tr>
            <tr>
              <th scope="col" className={HEADER_CELL}>
                {t('reports.portfolio.cohorts.columns.cohort')}
              </th>
              <th scope="col" className={NUMERIC_HEADER_CELL}>
                {t('reports.portfolio.cohorts.columns.projects')}
              </th>
              <th scope="col" className={`${NUMERIC_HEADER_CELL} border-l border-border`}>
                {t('reports.portfolio.cohorts.columns.averageTotalCost')}
              </th>
              <th scope="col" className={NUMERIC_HEADER_CELL}>
                {t('reports.portfolio.cohorts.columns.medianTotalCost')}
              </th>
              <th scope="col" className={NUMERIC_HEADER_CELL}>
                {t('reports.portfolio.cohorts.columns.averageDurationDays')}
              </th>
              <th scope="col" className={`${NUMERIC_HEADER_CELL} border-l border-border`}>
                {t('reports.portfolio.cohorts.columns.averageCostPerSqm')}
              </th>
              <th scope="col" className={NUMERIC_HEADER_CELL}>
                {t('reports.portfolio.cohorts.columns.averageDaysPerSqm')}
              </th>
            </tr>
          </thead>
          <tbody>{SIZE_BANDS.map(renderRow)}</tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-gray-500 md:hidden">{t('reports.portfolio.cohorts.scrollHint')}</p>

      <div
        data-testid="portfolio-cohort-no-area"
        className="mt-4 rounded-linear bg-gray-50 p-3"
      >
        <h3
          data-testid="portfolio-cohort-no-area-count"
          className="text-ui font-medium text-gray-900"
        >
          {t('reports.portfolio.cohorts.noAreaTitle', { count: noAreaCount })}
        </h3>
        <p className="mt-1 text-ui-sm text-gray-600">{t('reports.portfolio.cohorts.noAreaHint')}</p>
      </div>
    </div>
  );
};
