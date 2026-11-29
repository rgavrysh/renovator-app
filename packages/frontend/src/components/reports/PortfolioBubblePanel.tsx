import React, { useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge } from '../ui/Badge';
import { BubbleChartPanel } from './charts/BubbleChartPanel';
import type { ProjectBubblePoint } from '../../types/reports';
import { formatCurrency } from '../../utils/currency';
import { getProjectStatusVariant } from '../../utils/statusColors';

export interface PortfolioBubblePanelProps {
  /**
   * `PortfolioReport.projects` (RR-6): filtered projects WITH a recorded area,
   * plotted as bubbles. When empty the chart shows its own empty state.
   */
  projects: ProjectBubblePoint[];
  /**
   * `PortfolioReport.projectsWithoutArea` (RR-6, DM-1): filtered projects with
   * no recorded area. They cannot be placed on the X axis, so they are listed
   * beneath the chart (with a count and a prompt to add an area) instead of
   * being dropped. Each links to its project page.
   */
  projectsWithoutArea: ProjectBubblePoint[];
}

/**
 * RR-6 bubble chart panel of the portfolio report.
 *
 * Wraps the presentational `BubbleChartPanel` (T26) and turns a bubble
 * selection (click, or Enter/Space on the focused bubble) into navigation to
 * `/projects/:id`; the chart primitive never navigates itself. Everything is
 * driven by the payload (X-4), nothing is computed here.
 *
 * Empty behaviour: with no plottable project the chart renders its own empty
 * state, and the area-less list below it is still shown whenever the payload
 * has area-less projects, so a portfolio where nothing has an area yet still
 * shows every project (one click from adding the missing area). The
 * page-level "no project has an area" message (RR-9) is owned by T46, not
 * this panel.
 */
export const PortfolioBubblePanel: React.FC<PortfolioBubblePanelProps> = ({
  projects,
  projectsWithoutArea,
}) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  const handleSelect = useCallback(
    (projectId: string) => {
      navigate(`/projects/${encodeURIComponent(projectId)}`);
    },
    [navigate]
  );

  return (
    <div data-testid="portfolio-bubble-panel">
      <h2 className="text-ui font-semibold text-gray-900">{t('reports.portfolio.panels.bubble')}</h2>
      <p className="mt-1 text-ui-sm text-gray-500">{t('reports.portfolio.bubble.hint')}</p>

      <div className="mt-4">
        <BubbleChartPanel points={projects} onSelect={handleSelect} className="w-full" />
      </div>

      {projectsWithoutArea.length > 0 && (
        <section
          data-testid="portfolio-bubble-no-area"
          aria-labelledby="portfolio-bubble-no-area-title"
          className="mt-6 rounded-linear border border-border p-4"
        >
          <h3 id="portfolio-bubble-no-area-title" className="text-ui font-semibold text-gray-900">
            {t('reports.portfolio.bubble.withoutAreaTitle', { count: projectsWithoutArea.length })}
          </h3>
          <p className="mt-1 text-ui-sm text-gray-600">
            {t('reports.portfolio.bubble.withoutAreaPrompt')}
          </p>

          <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {projectsWithoutArea.map((project) => (
              <li
                key={project.projectId}
                data-testid={`portfolio-bubble-no-area-item-${project.projectId}`}
                className="flex min-w-0 flex-col gap-1 rounded-linear border border-border p-3"
              >
                <Link
                  to={`/projects/${encodeURIComponent(project.projectId)}`}
                  className="self-start break-words rounded-linear text-ui font-medium text-primary-700 underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                >
                  {project.name}
                </Link>
                <span className="text-ui-sm text-gray-600">
                  {project.clientName ?? t('reports.portfolio.bubble.noClient')}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={getProjectStatusVariant(project.status)}>
                    {t(`projectStatus.${project.status}`)}
                  </Badge>
                  <span className="text-ui-sm text-gray-700">
                    {formatCurrency(project.totalActual, i18n.language)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
