import React from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { formatCurrency } from '../../utils/currency';
import { formatDate } from '../../utils/date';
import { getProjectStatusVariant } from '../../utils/statusColors';
import type {
  BudgetHealth,
  ProjectReportHeader as ProjectReportHeaderData,
} from '../../types/reports';

export interface ProjectReportHeaderProps {
  /** The `header` block of the project execution report payload (PR-3). */
  header: ProjectReportHeaderData;
}

const EM_DASH = '—';

/**
 * Alert treatment per budget health, matching `BudgetOverview`: `danger` for
 * critical, `warning` for warning. `ok` has no counterpart there, so it uses
 * the `success` variant. Health itself comes from the payload (§3); the
 * component never recomputes the thresholds.
 */
const HEALTH_ALERT_VARIANT: Record<BudgetHealth, 'success' | 'warning' | 'danger'> = {
  ok: 'success',
  warning: 'warning',
  critical: 'danger',
};

const toLocale = (lang: string): string => (lang?.startsWith('uk') ? 'uk-UA' : 'en-US');

const DetailItem: React.FC<{ label: string; testId: string; children: React.ReactNode }> = ({
  label,
  testId,
  children,
}) => (
  <div data-testid={testId}>
    <dt className="text-xs text-gray-500 mb-1">{label}</dt>
    <dd className="text-ui font-medium text-gray-900">{children}</dd>
  </div>
);

/**
 * PR-3 header block of the project execution report: identity, dates, actual
 * cost vs. estimate, variance and budget health. Every figure is read from the
 * report payload; nothing is recomputed here (§3).
 */
export const ProjectReportHeader: React.FC<ProjectReportHeaderProps> = ({ header }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;

  const fmtCurrency = (amount: number): string => formatCurrency(amount, lang);
  const fmtDate = (value: string | null): string => formatDate(value, lang) || EM_DASH;

  const variance = header.varianceAbsolute;
  const varianceText = `${variance > 0 ? '+' : ''}${fmtCurrency(variance)}`;
  const varianceColor =
    variance > 0 ? 'text-red-600' : variance < 0 ? 'text-green-600' : 'text-gray-900';

  // `null` means "no estimate to compare against" (PR-10). A non-finite value
  // must never render as NaN/Infinity either, so it falls back to the dash too.
  const percent = header.variancePercent;
  const hasPercent = typeof percent === 'number' && Number.isFinite(percent);
  const percentText = hasPercent
    ? `${new Intl.NumberFormat(toLocale(lang), {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
        signDisplay: 'exceptZero',
      }).format(percent)}%`
    : EM_DASH;

  const healthVariant = HEALTH_ALERT_VARIANT[header.budgetHealth] as
    | 'success'
    | 'warning'
    | 'danger'
    | undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <h3 className="break-words text-lg font-semibold text-gray-900" data-testid="project-report-name">
            {header.name}
          </h3>
          <p className="text-ui text-gray-600" data-testid="project-report-client">
            {header.clientName ?? t('reports.project.header.noClient')}
          </p>
        </div>
        <Badge variant={getProjectStatusVariant(header.status)} data-testid="project-report-status">
          {t(`projectStatus.${header.status}`)}
        </Badge>
      </div>

      <dl className="grid grid-cols-2 gap-4 md:grid-cols-3">
        <DetailItem label={t('reports.project.header.startDate')} testId="project-report-start-date">
          {fmtDate(header.startDate)}
        </DetailItem>
        <DetailItem
          label={t('reports.project.header.estimatedEndDate')}
          testId="project-report-estimated-end-date"
        >
          {fmtDate(header.estimatedEndDate)}
        </DetailItem>
        {header.actualEndDate && (
          <DetailItem
            label={t('reports.project.header.actualEndDate')}
            testId="project-report-actual-end-date"
          >
            {fmtDate(header.actualEndDate)}
          </DetailItem>
        )}
      </dl>

      <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <DetailItem label={t('reports.project.header.actualCost')} testId="project-report-actual-cost">
          {fmtCurrency(header.totalActual)}
        </DetailItem>
        <DetailItem
          label={t('reports.project.header.estimatedBudget')}
          testId="project-report-estimated-budget"
        >
          {fmtCurrency(header.totalEstimated)}
        </DetailItem>
        <DetailItem
          label={t('reports.project.header.varianceAbsolute')}
          testId="project-report-variance-absolute"
        >
          <span className={varianceColor}>{varianceText}</span>
        </DetailItem>
        <DetailItem
          label={t('reports.project.header.variancePercent')}
          testId="project-report-variance-percent"
        >
          <span className={hasPercent ? varianceColor : 'text-gray-900'}>{percentText}</span>
        </DetailItem>
      </dl>

      {healthVariant && (
        <div data-testid="project-report-budget-health" data-health={header.budgetHealth}>
          <Alert
            variant={healthVariant}
            title={t(`reports.project.header.health.${header.budgetHealth}.title`)}
          >
            {t(`reports.project.header.health.${header.budgetHealth}.message`)}
          </Alert>
        </div>
      )}

      <p className="text-xs text-gray-500" data-testid="project-report-resources-note">
        {t('reports.project.header.resourcesExcluded')}
      </p>
    </div>
  );
};
