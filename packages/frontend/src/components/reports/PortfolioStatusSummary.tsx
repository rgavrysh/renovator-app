import React from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '../ui/Badge';
import type { ReportProjectStatus, StatusSummaryRow } from '../../types/reports';
import { formatCurrency } from '../../utils/currency';
import { getProjectStatusVariant } from '../../utils/statusColors';

export interface PortfolioStatusSummaryProps {
  /**
   * The `statusSummary` block of the portfolio report payload (RR-4): one row
   * per status in the applied filter, in `ProjectStatus` enum order, zeros
   * included (T18). A status that is not part of the filter (archived, unless
   * selected) has no row, so none is invented here.
   */
  statusSummary: StatusSummaryRow[];
  /**
   * Called when a status count is activated. The page wires it to
   * `usePortfolioFilters().narrowToStatus`, which narrows the filter to that one
   * status (keeping the date range) and updates the URL.
   */
  onSelectStatus: (status: ReportProjectStatus) => void;
}

/**
 * RR-4 status summary of the portfolio report: project counts grouped by
 * status with the total portfolio value per status.
 *
 * Presentational and payload-driven (X-4): counts and values are shown exactly
 * as the server computed them, with no summing or re-grouping here. A status
 * with no projects arrives as a zero row and is rendered as one. Each count is
 * a real `<button>`, so it is keyboard-activatable; the status colour comes
 * from `utils/statusColors.ts`, as for the status badges elsewhere.
 */
export const PortfolioStatusSummary: React.FC<PortfolioStatusSummaryProps> = ({
  statusSummary,
  onSelectStatus,
}) => {
  const { t, i18n } = useTranslation();

  return (
    <div data-testid="portfolio-status-summary">
      <h2 className="text-ui font-semibold text-gray-900">
        {t('reports.portfolio.panels.statusSummary')}
      </h2>
      <p className="mt-1 text-ui-sm text-gray-500">{t('reports.portfolio.statusSummary.hint')}</p>

      {statusSummary.length === 0 ? (
        <p data-testid="portfolio-status-summary-empty" className="mt-4 text-ui text-gray-600">
          {t('reports.portfolio.statusSummary.empty')}
        </p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {statusSummary.map(({ status, projectCount, totalValue }) => {
            const label = t(`projectStatus.${status}`);
            return (
              <li
                key={status}
                data-testid={`portfolio-status-row-${status}`}
                className="flex flex-col gap-2 rounded-linear border border-border p-3"
              >
                <Badge variant={getProjectStatusVariant(status)} className="self-start">
                  {label}
                </Badge>
                <button
                  type="button"
                  data-testid={`portfolio-status-count-${status}`}
                  aria-label={t('reports.portfolio.statusSummary.narrowTo', {
                    status: label,
                    count: projectCount,
                  })}
                  onClick={() => onSelectStatus(status)}
                  className="self-start rounded-linear text-2xl font-bold text-gray-900 underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                >
                  {projectCount}
                </button>
                <p className="text-ui-sm text-gray-600">
                  <span className="text-gray-500">
                    {t('reports.portfolio.statusSummary.totalValue')}
                  </span>{' '}
                  <span
                    data-testid={`portfolio-status-value-${status}`}
                    className="font-medium text-gray-900"
                  >
                    {formatCurrency(totalValue, i18n.language)}
                  </span>
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
