import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardHeader } from '../../ui/Card';
import { formatCurrency } from '../../../utils/currency';
import { getProjectStatusChartColor } from '../../../utils/statusColors';
import type { ProjectBubblePoint, ReportProjectStatus } from '../../../types/reports';
import {
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
  useActiveTooltipDataPoints,
} from './chartLib';

export interface BubbleChartPanelProps {
  /**
   * `PortfolioReport.projects` (T21): projects WITH a recorded area. A point
   * whose `areaSqm` is `null` cannot be placed on the X axis and is not drawn;
   * the caller (T43) is responsible for listing such projects elsewhere, so
   * they are never silently lost (DM-1).
   */
  points: ProjectBubblePoint[];
  /**
   * Called with the project id when a bubble is clicked, or activated with
   * Enter/Space while focused. The panel never navigates itself.
   */
  onSelect: (projectId: string) => void;
  /** Already-translated panel title. */
  title?: string;
  /** Already-translated panel subtitle. */
  subtitle?: string;
  className?: string;
}

// Bubble size is the pixel area range Recharts maps the cost domain onto. Fixed
// numbers rather than percentages, so jsdom's zero-size layout does not matter.
const BUBBLE_SIZE_RANGE: [number, number] = [80, 900];
// Fixed (not `width="auto"`): auto-sizing measures tick text, which jsdom
// reports as 0px, and Recharts then renders no tick labels in tests.
const Y_AXIS_WIDTH = 72;
const X_AXIS_HEIGHT = 48;

const activationKeys = new Set(['Enter', ' ']);

const compactNumber = (value: number, lang: string): string =>
  new Intl.NumberFormat(lang?.startsWith('uk') ? 'uk-UA' : 'en-US', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);

const formatArea = (value: number, lang: string): string =>
  new Intl.NumberFormat(lang?.startsWith('uk') ? 'uk-UA' : 'en-US', {
    maximumFractionDigits: 2,
  }).format(value);

const isPlottable = (point: ProjectBubblePoint): boolean =>
  point.areaSqm !== null && Number.isFinite(point.areaSqm) && Number.isFinite(point.totalActual);

interface TooltipRow {
  payload?: ProjectBubblePoint;
}

interface BubbleTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<TooltipRow>;
}

const BubbleTooltip: React.FC<BubbleTooltipProps> = ({ active, payload }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;

  const rows: Array<[string, string]> = [
    [t('reports.charts.bubble.tooltip.client'), point.clientName ?? t('reports.charts.bubble.tooltip.noClient')],
    [
      t('reports.charts.bubble.tooltip.area'),
      point.areaSqm === null
        ? t('reports.charts.bubble.tooltip.notAvailable')
        : t('reports.charts.bubble.areaValue', { value: formatArea(point.areaSqm, lang) }),
    ],
    [t('reports.charts.bubble.tooltip.cost'), formatCurrency(point.totalActual, lang)],
    [
      t('reports.charts.bubble.tooltip.duration'),
      point.durationDays === null
        ? t('reports.charts.bubble.tooltip.notAvailable')
        : t('reports.charts.bubble.durationValue', { count: point.durationDays }),
    ],
    [t('reports.charts.bubble.tooltip.status'), t(`projectStatus.${point.status}`)],
  ];

  return (
    <div
      data-testid="bubble-tooltip"
      className="rounded-md border border-gray-200 bg-white p-3 text-ui shadow-popover"
    >
      <p className="mb-1 font-semibold text-gray-900">{point.name}</p>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt className="text-gray-500">{label}</dt>
            <dd className="m-0 text-gray-900">{value}</dd>
          </React.Fragment>
        ))}
      </dl>
    </div>
  );
};

interface ActivePointTrackerProps {
  activeIdRef: React.MutableRefObject<string | null>;
}

/**
 * Lives inside the chart so it can read Recharts' active tooltip data point,
 * which follows both the pointer and the accessibility layer's arrow-key
 * traversal. Mirrors it into a ref so the keyboard handler outside the chart
 * knows which project the focused bubble is.
 */
const ActivePointTracker: React.FC<ActivePointTrackerProps> = ({ activeIdRef }) => {
  const activePoints = useActiveTooltipDataPoints<ProjectBubblePoint>();
  const activeId = activePoints?.[0]?.projectId ?? null;
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId, activeIdRef]);
  return null;
};

export const BubbleChartPanel: React.FC<BubbleChartPanelProps> = ({
  points,
  onSelect,
  title,
  subtitle,
  className = '',
}) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const activeIdRef = useRef<string | null>(null);

  // Sorted by area so the accessibility layer's ArrowLeft/ArrowRight walk the
  // bubbles from smallest to largest project, matching the X axis.
  const data = useMemo(
    () => points.filter(isPlottable).sort((a, b) => (a.areaSqm ?? 0) - (b.areaSqm ?? 0)),
    [points],
  );

  const legendStatuses = useMemo(
    () => [...new Set<ReportProjectStatus>(data.map((point) => point.status))],
    [data],
  );

  const handleKeyDownCapture = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!activationKeys.has(event.key) || activeIdRef.current === null) return;
      // Only the focused chart surface activates; keys aimed elsewhere are left alone.
      if (!(event.target instanceof Element) || event.target.getAttribute('role') !== 'application') return;
      event.preventDefault();
      onSelect(activeIdRef.current);
    },
    [onSelect],
  );

  const isEmpty = data.length === 0;
  const chartLabel = title ?? t('reports.charts.bubble.ariaLabel');

  return (
    <Card className={className} data-testid="bubble-chart-panel">
      {(title || subtitle) && <CardHeader title={title} subtitle={subtitle} />}
      {isEmpty ? (
        <p role="status" className="py-12 text-center text-ui text-gray-500">
          {t('reports.charts.bubble.empty')}
        </p>
      ) : (
        <figure aria-label={chartLabel} className="m-0">
          {/* Capture phase: runs before Recharts' own Enter handling toggles its tooltip. */}
          <div
            className="h-72 w-full sm:h-80 lg:h-96"
            data-testid="bubble-chart-surface"
            onKeyDownCapture={handleKeyDownCapture}
          >
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis
                  type="number"
                  dataKey="areaSqm"
                  name={t('reports.charts.bubble.xAxis')}
                  height={X_AXIS_HEIGHT}
                  tick={{ fontSize: 12 }}
                  tickFormatter={(value: number) => formatArea(value, lang)}
                  label={{ value: t('reports.charts.bubble.xAxis'), position: 'insideBottom', offset: 4, fontSize: 12 }}
                />
                <YAxis
                  type="number"
                  dataKey="totalActual"
                  name={t('reports.charts.bubble.yAxis')}
                  width={Y_AXIS_WIDTH}
                  tick={{ fontSize: 12 }}
                  tickFormatter={(value: number) => compactNumber(value, lang)}
                  label={{
                    value: t('reports.charts.bubble.yAxis'),
                    angle: -90,
                    position: 'insideLeft',
                    offset: 12,
                    fontSize: 12,
                    style: { textAnchor: 'middle' },
                  }}
                />
                <ZAxis type="number" dataKey="totalActual" range={BUBBLE_SIZE_RANGE} />
                <Tooltip cursor={{ strokeDasharray: '3 3' }} content={<BubbleTooltip />} />
                <ActivePointTracker activeIdRef={activeIdRef} />
                <Scatter
                  data={data}
                  isAnimationActive={false}
                  fillOpacity={0.75}
                  onClick={(item: { payload?: ProjectBubblePoint }) => {
                    if (item.payload) onSelect(item.payload.projectId);
                  }}
                >
                  {data.map((point) => (
                    <Cell
                      key={point.projectId}
                      fill={getProjectStatusChartColor(point.status)}
                      cursor="pointer"
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <ul className="m-0 mt-2 flex list-none flex-wrap justify-center gap-x-4 gap-y-1 p-0 text-ui text-gray-700">
            {legendStatuses.map((status) => (
              <li key={status} className="flex items-center gap-2" data-testid="bubble-legend-item">
                <span
                  aria-hidden="true"
                  className="inline-block h-3 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: getProjectStatusChartColor(status) }}
                />
                <span>{t(`projectStatus.${status}`)}</span>
              </li>
            ))}
          </ul>
        </figure>
      )}
    </Card>
  );
};
