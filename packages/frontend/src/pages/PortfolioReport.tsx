import React from 'react';
import { useTranslation } from 'react-i18next';
import config from '../config';
import { Container } from '../components/layout/Container';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { CohortAnalysisTable } from '../components/reports/CohortAnalysisTable';
import { OutlierPanel } from '../components/reports/OutlierPanel';
import { PortfolioFilterBar } from '../components/reports/PortfolioFilterBar';
import { PortfolioBubblePanel } from '../components/reports/PortfolioBubblePanel';
import { PortfolioKpiRow } from '../components/reports/PortfolioKpiRow';
import { PortfolioStatusSummary } from '../components/reports/PortfolioStatusSummary';
import { Spinner } from '../components/ui/Spinner';
import { usePortfolioFilters } from '../hooks/usePortfolioFilters';
import { usePortfolioReport } from '../hooks/usePortfolioReport';

/**
 * Report panels, top to bottom. Each is a placeholder container with a stable
 * `data-testid`; T40-T46 replace the body of one slot at a time without
 * reworking the page (the filter bar is rendered outside this list, see below).
 */
const PANEL_SLOTS = [
  { testId: 'portfolio-report-status-summary', titleKey: 'reports.portfolio.panels.statusSummary' },
  { testId: 'portfolio-report-kpis', titleKey: 'reports.portfolio.panels.kpis' },
  { testId: 'portfolio-report-bubble', titleKey: 'reports.portfolio.panels.bubble' },
  { testId: 'portfolio-report-cohorts', titleKey: 'reports.portfolio.panels.cohorts' },
  { testId: 'portfolio-report-outliers', titleKey: 'reports.portfolio.panels.outliers' },
] as const;

/**
 * Portfolio report page (RR-1): a shell that owns the URL-backed filters, the
 * single report fetch and the loading / error states. Every panel is driven
 * from the one `usePortfolioReport` payload, so no panel holds filter state of
 * its own (RR-3). The request carries no owner parameter; ownership is
 * enforced server-side (X-5). The route and nav entry only exist while
 * `config.reports.enabled` is true.
 *
 * The filter bar slot sits outside the loading gate on purpose: the hook
 * clears `report` and reports `loading` while a filter change is debounced and
 * refetched, and the bar must stay mounted (keeping focus) while that happens.
 */
export const PortfolioReport: React.FC = () => {
  const { t } = useTranslation();
  const { filters, isDefault, setStatuses, narrowToStatus, setDateRange } = usePortfolioFilters();
  const enabled = config.reports.enabled;
  const { report, loading, error, reload } = usePortfolioReport(filters, enabled);

  // Before the first effect runs the hook has not flagged `loading` yet, so
  // treat "enabled but nothing to show and nothing failed" as still loading.
  const showSpinner = loading || (enabled && report === null && error === null);

  return (
    <Container>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{t('reports.portfolio.title')}</h1>
      </div>

      <section
        data-testid="portfolio-report-filters"
        aria-label={t('reports.portfolio.panels.filters')}
        className="mb-6 rounded-linear border border-border p-4"
      >
        <PortfolioFilterBar
          filters={filters}
          isDefault={isDefault}
          onStatusesChange={setStatuses}
          onDateRangeChange={setDateRange}
        />
      </section>

      {showSpinner && (
        <div
          role="status"
          data-testid="portfolio-report-loading"
          className="flex flex-col items-center justify-center py-12"
        >
          <Spinner size="lg" className="text-primary-600" />
          <p className="mt-4 text-ui text-gray-600">{t('reports.portfolio.loading')}</p>
        </div>
      )}

      {!showSpinner && error !== null && (
        <div role="alert" data-testid="portfolio-report-error">
          <Alert variant="danger" title={t('reports.portfolio.error.title')}>
            <p>{t('reports.portfolio.error.message')}</p>
            <div className="mt-3">
              <Button variant="secondary" size="sm" onClick={reload}>
                {t('reports.portfolio.error.retry')}
              </Button>
            </div>
          </Alert>
        </div>
      )}

      {!showSpinner && error === null && (
        <div className="space-y-6" data-testid="portfolio-report-content">
          {PANEL_SLOTS.map(({ testId, titleKey }) => {
            // T41 fills the status summary slot, T42 the KPI slot, T43 the
            // bubble slot, T44 the cohort slot and T45 the outlier slot.
            const filled =
              (testId === 'portfolio-report-status-summary' ||
                testId === 'portfolio-report-kpis' ||
                testId === 'portfolio-report-bubble' ||
                testId === 'portfolio-report-cohorts' ||
                testId === 'portfolio-report-outliers') &&
              report !== null;
            return (
              <section
                key={testId}
                data-testid={testId}
                aria-label={t(titleKey)}
                className={`rounded-linear border border-border p-4${filled ? '' : ' border-dashed'}`}
              >
                {filled && testId === 'portfolio-report-status-summary' && (
                  <PortfolioStatusSummary
                    statusSummary={report.statusSummary}
                    onSelectStatus={narrowToStatus}
                  />
                )}
                {filled && testId === 'portfolio-report-kpis' && (
                  <PortfolioKpiRow kpis={report.kpis} />
                )}
                {filled && testId === 'portfolio-report-bubble' && (
                  <PortfolioBubblePanel
                    projects={report.projects}
                    projectsWithoutArea={report.projectsWithoutArea}
                  />
                )}
                {filled && testId === 'portfolio-report-cohorts' && (
                  <CohortAnalysisTable cohorts={report.cohorts} />
                )}
                {filled && testId === 'portfolio-report-outliers' && (
                  <OutlierPanel cohorts={report.cohorts} projects={report.projects} />
                )}
              </section>
            );
          })}
        </div>
      )}
    </Container>
  );
};
