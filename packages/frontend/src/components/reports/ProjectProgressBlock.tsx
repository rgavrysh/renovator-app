import React from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectProgress } from '../../types/reports';

export interface ProjectProgressBlockProps {
  /** The `progress` block of the project execution report payload (PR-4). */
  progress: ProjectProgress;
}

const EM_DASH = '—';

const toLocale = (lang: string): string => (lang?.startsWith('uk') ? 'uk-UA' : 'en-US');

interface ProgressFigureProps {
  testId: string;
  label: string;
  description: string;
  /** Already-formatted figure text (e.g. `130%` or an em dash). */
  valueText: string;
  /** Percent used only to size the bar; `null` draws an empty bar. */
  barPercent: number | null;
  detail?: string;
  barClassName: string;
}

const ProgressFigure: React.FC<ProgressFigureProps> = ({
  testId,
  label,
  description,
  valueText,
  barPercent,
  detail,
  barClassName,
}) => {
  // The bar may only fill to its track; the number text is never capped.
  const barWidth = barPercent === null ? 0 : Math.min(100, Math.max(0, barPercent));

  return (
    <div data-testid={testId} className="rounded-linear border border-border p-4">
      <p className="text-xs font-medium text-gray-700">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-gray-900" data-testid={`${testId}-value`}>
        {valueText}
      </p>
      <div
        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={barWidth}
        aria-valuetext={valueText}
      >
        <div
          className={`h-full rounded-full ${barClassName}`}
          style={{ width: `${barWidth}%` }}
          data-testid={`${testId}-bar`}
        />
      </div>
      <p className="mt-2 text-xs text-gray-500">{description}</p>
      {detail && <p className="mt-1 text-xs text-gray-500">{detail}</p>}
    </div>
  );
};

/**
 * PR-4 progress block of the project execution report: milestone-count
 * completion beside cost-weighted completion (D3), each under its own label,
 * with a hint that explains why they may differ. Both figures come from the
 * payload; nothing is computed here. The cost-weighted figure is deliberately
 * not clamped — above 100% means completed work already cost more than the
 * whole estimate.
 */
export const ProjectProgressBlock: React.FC<ProjectProgressBlockProps> = ({ progress }) => {
  const { t, i18n } = useTranslation();
  const formatter = new Intl.NumberFormat(toLocale(i18n.language), { maximumFractionDigits: 1 });

  const formatPercent = (value: number | null): string =>
    typeof value === 'number' && Number.isFinite(value) ? `${formatter.format(value)}%` : EM_DASH;

  const milestone = progress.milestoneCountPercent;
  const costWeighted = progress.costWeightedPercent;
  const hasCostWeighted = typeof costWeighted === 'number' && Number.isFinite(costWeighted);

  return (
    <div className="space-y-3" data-testid="project-report-progress-block">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <ProgressFigure
          testId="project-report-progress-milestone"
          label={t('reports.project.progress.milestone.label')}
          description={t('reports.project.progress.milestone.description')}
          detail={t('reports.project.progress.milestone.detail', {
            completed: progress.completedMilestoneCount,
            total: progress.milestoneCount,
          })}
          valueText={formatPercent(milestone)}
          barPercent={typeof milestone === 'number' && Number.isFinite(milestone) ? milestone : null}
          barClassName="bg-primary-600"
        />
        <ProgressFigure
          testId="project-report-progress-cost-weighted"
          label={t('reports.project.progress.costWeighted.label')}
          description={t('reports.project.progress.costWeighted.description')}
          detail={hasCostWeighted ? undefined : t('reports.project.progress.costWeighted.unavailable')}
          valueText={formatPercent(costWeighted)}
          barPercent={hasCostWeighted ? costWeighted : null}
          barClassName="bg-success-600"
        />
      </div>

      <p className="text-xs text-gray-500" data-testid="project-report-progress-hint">
        {t('reports.project.progress.hint')}
      </p>
    </div>
  );
};
