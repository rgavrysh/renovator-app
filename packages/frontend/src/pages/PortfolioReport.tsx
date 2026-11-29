import React from 'react';
import { Link } from 'react-router-dom';
import { Hourglass, Ruler, SearchX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import config from '../config';
import { Container } from '../components/layout/Container';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { CohortAnalysisTable } from '../components/reports/CohortAnalysisTable';
import { OutlierPanel } from '../components/reports/OutlierPanel';
import { PortfolioFilterBar } from '../components/reports/PortfolioFilterBar';
import { PortfolioBubblePanel } from '../components/reports/PortfolioBubblePanel';
import { PortfolioKpiRow } from '../components/reports/PortfolioKpiRow';
import { PortfolioStatusSummary } from '../components/reports/PortfolioStatusSummary';
import { Spinner } from '../components/ui/Spinner';
import { usePortfolioFilters } from '../hooks/usePortfolioFilters';
import { usePortfolioReport } from '../hooks/usePortfolioReport';
import type { PortfolioReport as PortfolioReportPayload, ProjectBubblePoint } from '../types/reports';

/** How many "add area" links the no-area state lists; the rest are in the bubble panel's list. */
const NO_AREA_LINK_LIMIT = 5;

/**
 * RR-9 empty states, decided only from server-provided arrays and counts (X-4):
 *
 * - `noMatch`: no project in `projects` + `projectsWithoutArea` and no project
 *   counted by `statusSummary` (the backend returns zero rows, never an error).
 * - `noArea`: projects match, but every one lacks an area (`projects` is empty,
 *   `projectsWithoutArea` is not), so nothing can be plotted or banded.
 * - `noBaseline`: projects match, but none is completed (every cohort's
 *   `completedCount`, including the area-less `unknown` cohort, is zero), so
 *   there are no averages to compare against. A payload with no `cohorts` at
 *   all carries no such signal and is not treated as "no baseline".
 *
 * `noMatch` excludes the other two; `noArea` and `noBaseline` are independent
 * and can both be true.
 */
interface PortfolioEmptyStates {
  noMatch: boolean;
  noArea: boolean;
  noBaseline: boolean;
}

function getEmptyStates(report: PortfolioReportPayload): PortfolioEmptyStates {
  const listed = report.projects.length + report.projectsWithoutArea.length;
  const counted = report.statusSummary.reduce((sum, row) => sum + row.projectCount, 0);
  const noMatch = listed === 0 && counted === 0;
  return {
    noMatch,
    noArea: !noMatch && report.projects.length === 0 && report.projectsWithoutArea.length > 0,
    noBaseline:
      !noMatch &&
      report.cohorts.length > 0 &&
      report.cohorts.every((cohort) => cohort.completedCount === 0),
  };
}

const NO_AREA_LINK_CLASS =
  'rounded-linear text-ui font-medium text-primary-700 underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500';

interface NoAreaActionProps {
  projects: ProjectBubblePoint[];
}

/** Links each area-less project to its edit form, where the area field lives. */
const NoAreaAction: React.FC<NoAreaActionProps> = ({ projects }) => {
  const { t } = useTranslation();
  const shown = projects.slice(0, NO_AREA_LINK_LIMIT);
  return (
    <div className="flex flex-col items-center gap-2">
      <ul className="flex flex-col items-center gap-1">
        {shown.map((project) => (
          <li key={project.projectId}>
            <Link
              to={`/projects/${encodeURIComponent(project.projectId)}/edit`}
              className={NO_AREA_LINK_CLASS}
            >
              {t('reports.portfolio.empty.noArea.action', { name: project.name })}
            </Link>
          </li>
        ))}
      </ul>
      {projects.length > shown.length && (
        <p className="text-ui-sm text-gray-500">{t('reports.portfolio.empty.noArea.more')}</p>
      )}
    </div>
  );
};

/**
 * Layout of every direct child of the content grid (X-6): the same idiom as
 * `ProjectDetail`'s `lg:col-span-*` layout, one column below `lg` and a
 * two-column grid from `lg` up. Every panel and every RR-9 state is wide (card
 * grids sized to the viewport, a chart, or a table that scrolls sideways), so
 * each spans both columns and the page stays a single column at every width;
 * pairing two panels later is a one-class change. `min-w-0` lets a child
 * shrink below its content's minimum width, so a wide table scrolls inside its
 * own `overflow-x-auto` wrapper instead of stretching the grid column.
 */
const FULL_WIDTH_PANEL = 'min-w-0 lg:col-span-2';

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
  const { filters, isDefault, setStatuses, narrowToStatus, setDateRange, resetFilters } =
    usePortfolioFilters();
  const enabled = config.reports.enabled;
  const { report, loading, error, reload } = usePortfolioReport(filters, enabled);

  // Before the first effect runs the hook has not flagged `loading` yet, so
  // treat "enabled but nothing to show and nothing failed" as still loading.
  const showSpinner = loading || (enabled && report === null && error === null);

  const emptyStates = report === null ? null : getEmptyStates(report);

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
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2" data-testid="portfolio-report-content">
          {/* RR-9 states sit above the panels and never replace them: every panel
              still renders and degrades on its own (PR-10). */}
          {report !== null && emptyStates?.noMatch && (
            <section
              data-testid="portfolio-empty-no-match"
              aria-label={t('reports.portfolio.empty.noMatch.title')}
              className={`${FULL_WIDTH_PANEL} rounded-linear border border-border`}
            >
              <EmptyState
                icon={<SearchX className="w-12 h-12" strokeWidth={1.5} />}
                title={t('reports.portfolio.empty.noMatch.title')}
                description={t(
                  isDefault
                    ? 'reports.portfolio.empty.noMatch.descriptionDefault'
                    : 'reports.portfolio.empty.noMatch.descriptionFiltered'
                )}
                action={
                  isDefault ? undefined : (
                    <Button variant="secondary" size="sm" onClick={resetFilters}>
                      {t('reports.portfolio.empty.noMatch.reset')}
                    </Button>
                  )
                }
              />
            </section>
          )}
          {report !== null && emptyStates?.noArea && (
            <section
              data-testid="portfolio-empty-no-area"
              aria-label={t('reports.portfolio.empty.noArea.title')}
              className={`${FULL_WIDTH_PANEL} rounded-linear border border-border`}
            >
              <EmptyState
                icon={<Ruler className="w-12 h-12" strokeWidth={1.5} />}
                title={t('reports.portfolio.empty.noArea.title')}
                description={t('reports.portfolio.empty.noArea.description')}
                action={<NoAreaAction projects={report.projectsWithoutArea} />}
              />
            </section>
          )}
          {emptyStates?.noBaseline && (
            <section
              data-testid="portfolio-empty-no-baseline"
              aria-label={t('reports.portfolio.empty.noBaseline.title')}
              className={`${FULL_WIDTH_PANEL} rounded-linear border border-border`}
            >
              <EmptyState
                icon={<Hourglass className="w-12 h-12" strokeWidth={1.5} />}
                title={t('reports.portfolio.empty.noBaseline.title')}
                description={t('reports.portfolio.empty.noBaseline.description')}
              />
            </section>
          )}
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
                className={`${FULL_WIDTH_PANEL} rounded-linear border border-border p-4${filled ? '' : ' border-dashed'}`}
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
