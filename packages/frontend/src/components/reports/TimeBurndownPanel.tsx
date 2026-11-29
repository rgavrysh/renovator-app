import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LineChartPanel, type LineChartSeries } from './charts/LineChartPanel';
import { formatCurrency } from '../../utils/currency';
import type { BurndownSeries } from '../../types/reports';

export interface TimeBurndownPanelProps {
  /**
   * The `burndown` block of the project execution report payload (PR-7). Only
   * the two task lines (`remainingTaskCount`, `remainingTaskValue`) and
   * `todayMarker` are used; the money lines belong to the budget burndown
   * (T32).
   */
  burndown: BurndownSeries;
}

type TimeBurndownUnit = 'count' | 'value';

const UNITS: readonly TimeBurndownUnit[] = ['count', 'value'];
const UNIT_COLORS: Record<TimeBurndownUnit, string> = {
  count: '#0891b2',
  value: '#d97706',
};

const formatCount = (value: number, lang: string): string =>
  new Intl.NumberFormat(lang?.startsWith('uk') ? 'uk-UA' : 'en-US', {
    maximumFractionDigits: 0,
  }).format(value);

/**
 * PR-7 time burndown of the project execution report: remaining work over
 * time, drawn by `LineChartPanel`, with a user toggle between remaining task
 * COUNT (default) and remaining task VALUE (D4).
 *
 * The payload carries both series over identical dates (T13), so the toggle is
 * a pure client-side render switch: it only changes which series is passed to
 * the chart and how values are formatted. Nothing is computed or fetched here.
 * Count mode formats a plain integer; value mode uses `formatCurrency`. The
 * Y axis caption, the legend entry and the toggle buttons all name the active
 * unit so neither view can be mistaken for the money burndown.
 *
 * "No completed tasks" is read from the payload: both series are empty
 * together when no task has a completion date. The empty state is the same in
 * either unit (it is also shown if either series is empty, so the two units
 * can never disagree about whether there is data).
 */
export const TimeBurndownPanel: React.FC<TimeBurndownPanelProps> = ({ burndown }) => {
  const { t } = useTranslation();
  const [unit, setUnit] = useState<TimeBurndownUnit>('count');

  const title = t('reports.project.timeBurndown.title');
  const points = unit === 'count' ? burndown.remainingTaskCount : burndown.remainingTaskValue;
  const hasCompletedTasks =
    burndown.remainingTaskCount.length > 0 && burndown.remainingTaskValue.length > 0;

  const series: LineChartSeries[] = [
    {
      key: unit,
      name: t(`reports.project.timeBurndown.series.${unit}`),
      points,
      color: UNIT_COLORS[unit],
    },
  ];

  return (
    <div className="space-y-4" data-testid="project-report-time-burndown-panel">
      <div
        role="group"
        aria-label={t('reports.project.timeBurndown.toggle.label')}
        data-testid="project-report-time-burndown-toggle"
        className="inline-flex rounded-linear border border-border p-0.5"
      >
        {UNITS.map((option) => {
          const active = option === unit;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              data-testid={`project-report-time-burndown-unit-${option}`}
              onClick={() => setUnit(option)}
              className={`rounded-linear px-3 py-1 text-ui font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
                active ? 'bg-primary-600 text-white' : 'text-gray-700 hover:bg-gray-100'
              }`}
            >
              {t(`reports.project.timeBurndown.toggle.${option}`)}
            </button>
          );
        })}
      </div>

      {hasCompletedTasks ? (
        <LineChartPanel
          series={series}
          today={burndown.todayMarker}
          title={title}
          subtitle={t('reports.project.timeBurndown.subtitle')}
          yUnit={t(`reports.project.timeBurndown.yUnit.${unit}`)}
          formatValue={unit === 'value' ? formatCurrency : formatCount}
        />
      ) : (
        <div>
          <h3 className="text-ui font-medium text-gray-700">{title}</h3>
          <p
            role="status"
            data-testid="project-report-time-burndown-empty"
            className="py-8 text-center text-ui text-gray-500"
          >
            {t('reports.project.timeBurndown.empty')}
          </p>
        </div>
      )}
    </div>
  );
};
