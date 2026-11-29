import React from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '../ui/Badge';
import { formatCurrency } from '../../utils/currency';
import { formatDate } from '../../utils/date';
import { getMilestoneStatusVariant } from '../../utils/statusColors';
import type { MilestoneReportRow } from '../../types/reports';

export interface MilestoneReportTableProps {
  /**
   * The `milestones` block of the project execution report payload (PR-5):
   * one row per milestone plus the Unassigned bucket row.
   */
  milestones: MilestoneReportRow[];
}

const EM_DASH = '—';

/**
 * Real milestones in `orderIndex` order (rows without an index sort after
 * those with one, ties keep payload order), then the Unassigned row(s) last.
 * Pure presentation ordering: no figure is derived here.
 */
const orderRows = (rows: MilestoneReportRow[]) => {
  const milestones = rows
    .map((row, position) => ({ row, position }))
    .filter(({ row }) => !row.isUnassigned)
    .sort((a, b) => {
      const ai = a.row.orderIndex ?? Number.POSITIVE_INFINITY;
      const bi = b.row.orderIndex ?? Number.POSITIVE_INFINITY;
      if (ai !== bi) return ai < bi ? -1 : 1;
      return a.position - b.position;
    })
    .map(({ row }) => row);
  const unassigned = rows.filter((row) => row.isUnassigned);
  return { milestones, unassigned };
};

const HEADER_CELL = 'px-3 py-2 text-left text-xs font-medium text-gray-500 whitespace-nowrap';
const NUMERIC_HEADER_CELL = `${HEADER_CELL} text-right`;

/**
 * PR-5 milestone table of the project execution report. Every figure,
 * including `isOverdue` and `scheduleVarianceDays`, comes from the payload
 * (§3); nothing is recomputed here. Overdue styling reads `isOverdue`
 * (date-based) and never `status === 'overdue'`, which no code path writes.
 * The Unassigned bucket is always shown (when the payload supplies it) and is
 * visually distinguished from real milestones.
 */
export const MilestoneReportTable: React.FC<MilestoneReportTableProps> = ({ milestones }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;

  const { milestones: ordered, unassigned } = orderRows(milestones);

  const fmtDate = (value: string | null): string => formatDate(value, lang) || EM_DASH;

  // Same phrasing and i18n keys as `getForecastVarianceLabel` in
  // `MilestoneList` (a closure there, so it is mirrored rather than imported):
  // 0 = on time, positive = late, negative = early.
  const varianceLabel = (days: number): string => {
    if (days === 0) return t('milestoneList.completedOnTime');
    if (days > 0) return t('milestoneList.completedLate', { count: days });
    return t('milestoneList.completedEarly', { count: Math.abs(days) });
  };

  const varianceClassName = (days: number): string => {
    if (days > 0) return 'font-medium text-danger-600';
    if (days < 0) return 'font-medium text-success-600';
    return 'text-gray-500';
  };

  const renderRow = (row: MilestoneReportRow) => {
    const isUnassigned = row.isUnassigned;
    const overdue = !isUnassigned && row.isOverdue;
    const days =
      typeof row.scheduleVarianceDays === 'number' && Number.isFinite(row.scheduleVarianceDays)
        ? row.scheduleVarianceDays
        : null;
    const rowKey = isUnassigned ? 'unassigned' : (row.milestoneId ?? row.name);

    const rowClassName = [
      'border-t border-border align-top',
      isUnassigned ? 'bg-gray-50 italic' : '',
      overdue ? 'bg-danger-50' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <tr
        key={rowKey}
        data-testid={`project-report-milestone-row-${rowKey}`}
        data-unassigned={isUnassigned ? 'true' : 'false'}
        data-overdue={overdue ? 'true' : 'false'}
        className={rowClassName}
      >
        <th
          scope="row"
          className={`px-3 py-2 text-left text-ui font-medium ${
            overdue ? 'text-danger-900' : 'text-gray-900'
          }`}
        >
          {isUnassigned ? (
            <>
              <span data-testid="project-report-milestone-unassigned-label">
                {t('reports.project.milestones.unassigned')}
              </span>
              <span className="mt-0.5 block text-xs font-normal text-gray-500">
                {t('reports.project.milestones.unassignedHint')}
              </span>
            </>
          ) : (
            row.name
          )}
        </th>
        <td
          className={`px-3 py-2 text-ui whitespace-nowrap ${
            overdue ? 'font-medium text-danger-600' : 'text-gray-700'
          }`}
        >
          {fmtDate(row.targetDate)}
        </td>
        <td className="px-3 py-2 text-ui whitespace-nowrap text-gray-700">
          {fmtDate(row.completedDate)}
        </td>
        <td className="px-3 py-2 text-ui whitespace-nowrap">
          {row.status === null ? (
            EM_DASH
          ) : (
            <span className="inline-flex items-center gap-2">
              <Badge variant={getMilestoneStatusVariant(row.status)} size="sm">
                {t(`milestoneStatus.${row.status}`)}
              </Badge>
              {overdue && (
                <span
                  className="text-ui-xs font-medium text-danger-600"
                  data-testid="project-report-milestone-overdue"
                >
                  ⚠ {t('reports.project.milestones.overdue')}
                </span>
              )}
            </span>
          )}
        </td>
        <td
          className="px-3 py-2 text-ui whitespace-nowrap"
          data-testid={`project-report-milestone-variance-${rowKey}`}
        >
          {days === null ? (
            EM_DASH
          ) : (
            <span className={varianceClassName(days)}>{varianceLabel(days)}</span>
          )}
        </td>
        <td className="px-3 py-2 text-right text-ui tabular-nums text-gray-700">{row.taskCount}</td>
        <td className="px-3 py-2 text-right text-ui tabular-nums text-gray-700">
          {row.completedTaskCount}
        </td>
        <td className="px-3 py-2 text-right text-ui tabular-nums font-medium text-gray-900 whitespace-nowrap">
          {formatCurrency(row.actualCost, lang)}
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-2" data-testid="project-report-milestone-table-block">
      <div className="overflow-x-auto" data-testid="project-report-milestone-table-scroll">
        <table
          className="w-full min-w-[44rem] border-collapse"
          aria-label={t('reports.project.blocks.milestones')}
          data-testid="project-report-milestone-table"
        >
          <thead className="bg-gray-50">
            <tr>
              <th scope="col" className={HEADER_CELL}>
                {t('reports.project.milestones.columns.milestone')}
              </th>
              <th scope="col" className={HEADER_CELL}>
                {t('reports.project.milestones.columns.targetDate')}
              </th>
              <th scope="col" className={HEADER_CELL}>
                {t('reports.project.milestones.columns.completedDate')}
              </th>
              <th scope="col" className={HEADER_CELL}>
                {t('reports.project.milestones.columns.status')}
              </th>
              <th scope="col" className={HEADER_CELL}>
                {t('reports.project.milestones.columns.scheduleVariance')}
              </th>
              <th scope="col" className={NUMERIC_HEADER_CELL}>
                {t('reports.project.milestones.columns.tasks')}
              </th>
              <th scope="col" className={NUMERIC_HEADER_CELL}>
                {t('reports.project.milestones.columns.completedTasks')}
              </th>
              <th scope="col" className={NUMERIC_HEADER_CELL}>
                {t('reports.project.milestones.columns.actualCost')}
              </th>
            </tr>
          </thead>
          <tbody>
            {ordered.length === 0 && (
              <tr data-testid="project-report-milestones-empty">
                <td colSpan={8} className="px-3 py-4 text-ui text-gray-500">
                  {t('reports.project.milestones.empty')}
                </td>
              </tr>
            )}
            {ordered.map(renderRow)}
            {unassigned.map(renderRow)}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500 md:hidden">{t('reports.project.milestones.scrollHint')}</p>
    </div>
  );
};
