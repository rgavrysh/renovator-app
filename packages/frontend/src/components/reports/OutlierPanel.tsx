import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { Badge } from '../ui/Badge';
import type {
  CohortStats,
  OutlierMetric,
  ProjectBubblePoint,
  SizeCohort,
} from '../../types/reports';
import { formatCurrency } from '../../utils/currency';
import { getProjectStatusVariant } from '../../utils/statusColors';

export interface OutlierPanelProps {
  /**
   * The `cohorts` block of the portfolio report payload (RR-7). Used only for
   * each size band's `completedCount` and, above all, its
   * `outlierFlaggingSuppressed` / `suppressionReason` fields: whether flagging
   * is withheld, and why, is read from there and never inferred from how many
   * projects happen to be listed. Looked up by `cohort` key, so array order
   * does not matter.
   */
  cohorts: CohortStats[];
  /**
   * `PortfolioReport.projects` (RR-8): filtered projects WITH a recorded area,
   * each carrying its `cohort` and its `deviation` from that cohort's average.
   * They are grouped under their size band by `cohort`. Projects without an
   * area (`projectsWithoutArea`) have no band and no deviation, so they are not
   * passed in.
   */
  projects: ProjectBubblePoint[];
}

const EM_DASH = '—';

/**
 * The three size bands, always rendered in this order, matched to the payload
 * by cohort key. `unknown` is "no area recorded", not a fourth size band, and
 * is never a section here (same rule as the cohort table, DM-1).
 */
const SIZE_BANDS = ['small', 'medium', 'large'] as const satisfies readonly SizeCohort[];

/**
 * Display-only copies of the T14 rule, shown in the explanatory text: flagging
 * needs at least this many completed projects in a band, and flags a
 * per-sq.m. metric more than this percent from the band average. The payload
 * carries no thresholds; the server decides who is flagged (`isOutlier`).
 */
const RULE = { minCompleted: 4, thresholdPercent: 25 } as const;

/** Suppression reason codes the UI has a translated sentence for. */
const KNOWN_SUPPRESSION_REASONS = ['insufficient_sample'] as const;

const toLocale = (lang: string): string => (lang?.startsWith('uk') ? 'uk-UA' : 'en-US');

type Direction = 'above' | 'below' | 'equal';

/** Sign of a payload deviation, as a direction. Not a metric: no arithmetic. */
const directionOf = (absolute: number): Direction =>
  absolute > 0 ? 'above' : absolute < 0 ? 'below' : 'equal';

const DIRECTION_ICON = {
  above: ArrowUp,
  below: ArrowDown,
  equal: Minus,
} as const;

/** Cost or duration above the average is the worse side, hence red; colour is never the only cue. */
const DIRECTION_COLOR: Record<Direction, string> = {
  above: 'text-red-700',
  below: 'text-green-700',
  equal: 'text-gray-600',
};

const HEADER_CELL = 'px-3 py-2 text-left text-xs font-medium text-gray-500';
const NUMERIC_HEADER_CELL = `${HEADER_CELL} text-right`;
const GROUP_HEADER_CELL =
  'px-3 pt-2 pb-1 text-center text-xs font-semibold text-gray-700 border-l border-border';
const NUMERIC_CELL = 'px-3 py-2 text-right text-ui tabular-nums whitespace-nowrap';

type DeviationKind = 'money' | 'days' | 'daysPerSqm';

/**
 * RR-8 outlier identification panel of the portfolio report: within each size
 * band, every project's deviation from the band average for cost and duration,
 * in raw and per-sq.m. terms, plus the server's outlier flag.
 *
 * Presentational and payload-driven (X-4): figures, flags and the suppression
 * state are shown exactly as the server sent them; nothing is derived beyond
 * number formatting and reading the sign of a deviation for its arrow and
 * label. In particular, a band is "suppressed" only when its
 * `outlierFlaggingSuppressed` is true, whatever number of projects is listed,
 * and the explanation is translated from the machine `suppressionReason` code
 * (an unknown code falls back to a generic sentence). While a band is
 * suppressed no flag is shown for its projects, even if a project's own
 * `isOutlier` were true: the band-level fact wins.
 *
 * Direction is conveyed by an arrow icon, the sign of the number and a
 * visible "above / below average" caption, so colour is only reinforcement.
 * Projects with no area are not in any band and are only mentioned in a note.
 */
export const OutlierPanel: React.FC<OutlierPanelProps> = ({ cohorts, projects }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const locale = toLocale(lang);

  const signed = (maxFractionDigits: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: maxFractionDigits, signDisplay: 'exceptZero' });
  const daysFormat = signed(1);
  const daysPerSqmFormat = signed(2);
  const percentFormat = signed(1);

  const formatAbsolute = (kind: DeviationKind, value: number): string => {
    switch (kind) {
      case 'money':
        return `${value > 0 ? '+' : ''}${formatCurrency(value, lang)}`;
      case 'days':
        return daysFormat.format(value);
      case 'daysPerSqm':
        return daysPerSqmFormat.format(value);
    }
  };

  const statsFor = (cohort: SizeCohort): CohortStats | undefined =>
    cohorts.find((candidate) => candidate.cohort === cohort);

  const renderDeviation = (
    project: ProjectBubblePoint,
    slot: string,
    kind: DeviationKind,
    absolute: number | null | undefined,
    percent: number | null | undefined
  ) => {
    const testId = `portfolio-outlier-${project.projectId}-${slot}`;
    if (absolute == null) {
      return (
        <td className={`${NUMERIC_CELL} text-gray-500`} data-testid={testId} data-direction="none">
          <span aria-hidden="true">{EM_DASH}</span>
          <span className="sr-only">{t('reports.portfolio.outliers.notAvailable')}</span>
        </td>
      );
    }

    const direction = directionOf(absolute);
    const Icon = DIRECTION_ICON[direction];
    return (
      <td
        className={`${NUMERIC_CELL} ${DIRECTION_COLOR[direction]}`}
        data-testid={testId}
        data-direction={direction}
      >
        <span className="inline-flex items-center justify-end gap-1">
          <Icon className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" />
          <span className="font-medium" data-testid={`${testId}-absolute`}>
            {formatAbsolute(kind, absolute)}
          </span>
        </span>
        <span className="mt-0.5 block text-xs font-normal">
          {percent != null && (
            <>
              <span data-testid={`${testId}-percent`}>{`${percentFormat.format(percent)}%`}</span>
              <span aria-hidden="true"> · </span>
            </>
          )}
          <span data-testid={`${testId}-direction`}>
            {t(`reports.portfolio.outliers.direction.${direction}`)}
          </span>
        </span>
      </td>
    );
  };

  const renderFlag = (project: ProjectBubblePoint, suppressed: boolean) => {
    const testId = `portfolio-outlier-flag-${project.projectId}`;
    const metrics: OutlierMetric[] = project.deviation?.outlierMetrics ?? [];

    if (suppressed) {
      return (
        <td className="px-3 py-2 text-ui-sm text-gray-500" data-testid={testId} data-flag="suppressed">
          {t('reports.portfolio.outliers.flag.off')}
        </td>
      );
    }
    if (project.deviation?.isOutlier) {
      return (
        <td className="px-3 py-2" data-testid={testId} data-flag="outlier">
          <Badge variant="warning" size="sm" className="inline-flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" strokeWidth={1.5} aria-hidden="true" />
            {t('reports.portfolio.outliers.flag.outlier')}
          </Badge>
          {metrics.length > 0 && (
            <ul className="mt-1 text-xs text-gray-600" data-testid={`${testId}-metrics`}>
              {metrics.map((metric) => (
                <li key={metric}>{t(`reports.portfolio.outliers.metrics.${metric}`)}</li>
              ))}
            </ul>
          )}
        </td>
      );
    }
    return (
      <td className="px-3 py-2 text-ui-sm text-gray-600" data-testid={testId} data-flag="none">
        {t('reports.portfolio.outliers.flag.none')}
      </td>
    );
  };

  const renderSuppression = (cohort: SizeCohort, reason: string | null | undefined) => {
    const known = (KNOWN_SUPPRESSION_REASONS as readonly string[]).includes(reason ?? '');
    const key = known
      ? `reports.portfolio.outliers.suppression.reasons.${reason}`
      : 'reports.portfolio.outliers.suppression.reasons.unknown';
    return (
      <div
        role="note"
        data-testid={`portfolio-outlier-suppressed-${cohort}`}
        data-reason={reason ?? ''}
        className="mt-2 rounded-linear border border-border bg-gray-50 p-3 text-ui-sm text-gray-700"
      >
        <p className="font-medium text-gray-900">{t('reports.portfolio.outliers.suppression.title')}</p>
        <p className="mt-0.5">{t(key, { min: RULE.minCompleted })}</p>
      </div>
    );
  };

  const renderBand = (cohort: (typeof SIZE_BANDS)[number]) => {
    const stats = statsFor(cohort);
    const bandProjects = projects.filter((project) => project.cohort === cohort);
    // The band's own flag decides. If the payload has no entry for the band,
    // fall back to what its projects' deviations say (they mirror the band).
    const suppressed =
      stats?.outlierFlaggingSuppressed ??
      bandProjects.some((project) => project.deviation?.suppressed === true);
    const reason =
      stats?.suppressionReason ??
      bandProjects.find((project) => project.deviation?.suppressed)?.deviation?.suppressionReason ??
      null;
    const bandLabel = t(`reports.portfolio.cohorts.bands.${cohort}.label`);

    return (
      <section
        key={cohort}
        data-testid={`portfolio-outlier-cohort-${cohort}`}
        data-suppressed={suppressed ? 'true' : 'false'}
        aria-label={bandLabel}
        className="rounded-linear border border-border p-3"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-ui font-medium text-gray-900">{bandLabel}</h3>
          <span className="text-xs text-gray-500" data-testid={`portfolio-outlier-${cohort}-completed`}>
            {t('reports.portfolio.cohorts.completedCount', { count: stats?.completedCount ?? 0 })}
          </span>
        </div>

        {suppressed ? (
          renderSuppression(cohort, reason)
        ) : (
          <p
            className="mt-1 text-ui-sm text-gray-600"
            data-testid={`portfolio-outlier-rule-${cohort}`}
          >
            {t('reports.portfolio.outliers.rule', { percent: RULE.thresholdPercent })}
          </p>
        )}

        {bandProjects.length === 0 ? (
          <p className="mt-3 text-ui text-gray-600" data-testid={`portfolio-outlier-empty-${cohort}`}>
            {t('reports.portfolio.outliers.emptyBand')}
          </p>
        ) : (
          <>
            <div className="mt-3 overflow-x-auto" data-testid={`portfolio-outlier-scroll-${cohort}`}>
              <table
                className="w-full min-w-[52rem] border-collapse"
                aria-label={t('reports.portfolio.outliers.tableLabel', { band: bandLabel })}
                data-testid={`portfolio-outlier-table-${cohort}`}
              >
                <thead className="bg-gray-50">
                  <tr>
                    <td colSpan={2} />
                    <th scope="colgroup" colSpan={2} className={GROUP_HEADER_CELL}>
                      {t('reports.portfolio.outliers.groups.raw')}
                    </th>
                    <th scope="colgroup" colSpan={2} className={GROUP_HEADER_CELL}>
                      {t('reports.portfolio.outliers.groups.perSqm')}
                    </th>
                    <td />
                  </tr>
                  <tr>
                    <th scope="col" className={HEADER_CELL}>
                      {t('reports.portfolio.outliers.columns.project')}
                    </th>
                    <th scope="col" className={HEADER_CELL}>
                      {t('reports.portfolio.outliers.columns.status')}
                    </th>
                    <th scope="col" className={`${NUMERIC_HEADER_CELL} border-l border-border`}>
                      {t('reports.portfolio.outliers.columns.cost')}
                    </th>
                    <th scope="col" className={NUMERIC_HEADER_CELL}>
                      {t('reports.portfolio.outliers.columns.duration')}
                    </th>
                    <th scope="col" className={`${NUMERIC_HEADER_CELL} border-l border-border`}>
                      {t('reports.portfolio.outliers.columns.costPerSqm')}
                    </th>
                    <th scope="col" className={NUMERIC_HEADER_CELL}>
                      {t('reports.portfolio.outliers.columns.daysPerSqm')}
                    </th>
                    <th scope="col" className={HEADER_CELL}>
                      {t('reports.portfolio.outliers.columns.flag')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {bandProjects.map((project) => {
                    const deviation = project.deviation;
                    return (
                      <tr
                        key={project.projectId}
                        data-testid={`portfolio-outlier-row-${project.projectId}`}
                        className="border-t border-border align-top"
                      >
                        <th scope="row" className="px-3 py-2 text-left text-ui font-medium">
                          <Link
                            to={`/projects/${project.projectId}`}
                            className="text-primary-600 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                          >
                            {project.name}
                          </Link>
                        </th>
                        <td className="px-3 py-2">
                          <Badge variant={getProjectStatusVariant(project.status)} size="sm">
                            {t(`projectStatus.${project.status}`)}
                          </Badge>
                        </td>
                        {renderDeviation(
                          project,
                          'cost',
                          'money',
                          deviation?.costAbsolute,
                          deviation?.costPercent
                        )}
                        {renderDeviation(
                          project,
                          'duration',
                          'days',
                          deviation?.durationAbsolute,
                          deviation?.durationPercent
                        )}
                        {renderDeviation(
                          project,
                          'cost-sqm',
                          'money',
                          deviation?.costPerSqmAbsolute,
                          deviation?.costPerSqmPercent
                        )}
                        {renderDeviation(
                          project,
                          'days-sqm',
                          'daysPerSqm',
                          deviation?.daysPerSqmAbsolute,
                          deviation?.daysPerSqmPercent
                        )}
                        {renderFlag(project, suppressed)}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-gray-500 md:hidden">
              {t('reports.portfolio.outliers.scrollHint')}
            </p>
          </>
        )}
      </section>
    );
  };

  return (
    <div data-testid="portfolio-outliers">
      <h2 className="text-ui font-semibold text-gray-900">{t('reports.portfolio.panels.outliers')}</h2>
      <p className="mt-1 text-ui-sm text-gray-500" data-testid="portfolio-outliers-hint">
        {t('reports.portfolio.outliers.hint')}
      </p>
      <p className="mt-1 text-ui-sm text-gray-700">{t('reports.portfolio.outliers.deviationKey')}</p>

      <div className="mt-4 space-y-4">{SIZE_BANDS.map(renderBand)}</div>

      <p className="mt-4 text-ui-sm text-gray-600" data-testid="portfolio-outliers-no-area">
        {t('reports.portfolio.outliers.noAreaNote')}
      </p>
    </div>
  );
};
