import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardHeader } from '../../ui/Card';
import { formatDate, formatDateShort } from '../../../utils/date';
import type { BurndownPoint, IsoDate } from '../../../types/reports';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from './chartLib';

/**
 * One named line on the chart. `points` is a `BurndownPoint[]` straight out of
 * `BurndownSeries` (T21), so a panel is wired with e.g.
 * `{ key: 'planned', name: t('...'), points: burndown.planned }`.
 */
export interface LineChartSeries {
  /** Stable identifier; also the data key. Must be unique within a panel. */
  key: string;
  /** Already-translated legend/tooltip label. */
  name: string;
  points: BurndownPoint[];
  /** Stroke color; defaults to a palette entry by series index. */
  color?: string;
  /** Render the line dashed (e.g. the planned baseline). */
  dashed?: boolean;
}

export interface LineChartPanelProps {
  /** Lines to draw. Series with no points are skipped. */
  series: LineChartSeries[];
  /** Optional vertical "today" marker (`BurndownSeries.todayMarker`). */
  today?: IsoDate;
  /** Already-translated panel title. */
  title?: string;
  /** Already-translated panel subtitle. */
  subtitle?: string;
  /** Already-translated unit caption for the Y axis (e.g. "USD", "tasks"). */
  yUnit?: string;
  /**
   * Formats Y-axis ticks and tooltip values (e.g. `formatCurrency` for the
   * money burndown). Receives the current UI language. Defaults to a plain
   * locale-aware number format.
   */
  formatValue?: (value: number, lang: string) => string;
  className?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const TICK_COUNT = 5;
// Fixed (not `width="auto"`): auto-sizing measures tick text, which jsdom
// reports as 0px, and Recharts then renders no tick labels in tests. Wide
// enough for a formatted money value such as "$1,234,567.00".
const Y_AXIS_WIDTH = 88;
const DEFAULT_COLORS = ['#4c51e8', '#059669', '#d97706', '#dc2626', '#0891b2'];

const toTimestamp = (date: IsoDate): number => Date.parse(date);
const toIsoDate = (timestamp: number): IsoDate => new Date(timestamp).toISOString().slice(0, 10);

const defaultFormatValue = (value: number, lang: string): string =>
  new Intl.NumberFormat(lang?.startsWith('uk') ? 'uk-UA' : 'en-US', {
    maximumFractionDigits: 2,
  }).format(value);

interface ChartRow {
  t: number;
  [seriesKey: string]: number | undefined;
}

export const LineChartPanel: React.FC<LineChartPanelProps> = ({
  series,
  today,
  title,
  subtitle,
  yUnit,
  formatValue = defaultFormatValue,
  className = '',
}) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;

  const drawnSeries = useMemo(
    () => series.filter((s) => s.points.some((p) => !Number.isNaN(toTimestamp(p.date)))),
    [series],
  );

  const todayTimestamp = today !== undefined ? toTimestamp(today) : NaN;
  const hasToday = !Number.isNaN(todayTimestamp);

  const chart = useMemo(() => {
    // Series have different dates, so merge into one row per timestamp and let
    // each line skip the rows it has no value for (`connectNulls`).
    const rows = new Map<number, ChartRow>();
    for (const s of drawnSeries) {
      for (const point of s.points) {
        const timestamp = toTimestamp(point.date);
        if (Number.isNaN(timestamp)) continue;
        const row = rows.get(timestamp) ?? { t: timestamp };
        row[s.key] = point.value;
        rows.set(timestamp, row);
      }
    }
    const data = [...rows.values()].sort((a, b) => a.t - b.t);

    const stamps = data.map((row) => row.t);
    if (hasToday) stamps.push(todayTimestamp);
    let min = Math.min(...stamps);
    let max = Math.max(...stamps);
    if (min === max) {
      min -= DAY_MS;
      max += DAY_MS;
    }

    // Evenly spaced, day-aligned ticks so labels are real calendar dates.
    const ticks = Array.from(
      new Set(
        Array.from({ length: TICK_COUNT }, (_, i) =>
          Math.round((min + ((max - min) * i) / (TICK_COUNT - 1)) / DAY_MS) * DAY_MS,
        ),
      ),
    );

    return { data, domain: [min, max] as [number, number], ticks };
  }, [drawnSeries, hasToday, todayTimestamp]);

  const isEmpty = drawnSeries.length === 0;
  const chartLabel = title ?? t('reports.charts.line.ariaLabel');

  return (
    <Card className={className} data-testid="line-chart-panel">
      {(title || subtitle) && <CardHeader title={title} subtitle={subtitle} />}
      {isEmpty ? (
        <p role="status" className="py-12 text-center text-ui text-gray-500">
          {t('reports.charts.line.empty')}
        </p>
      ) : (
        <figure aria-label={chartLabel} className="m-0">
          {yUnit && <figcaption className="mb-2 text-ui text-gray-500">{yUnit}</figcaption>}
          <div className="h-64 w-full sm:h-80 lg:h-96">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart.data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="t"
                  type="number"
                  scale="time"
                  domain={chart.domain}
                  ticks={chart.ticks}
                  tickFormatter={(value: number) => formatDateShort(toIsoDate(value), lang)}
                  tick={{ fontSize: 12 }}
                />
                <YAxis
                  width={Y_AXIS_WIDTH}
                  tick={{ fontSize: 12 }}
                  tickFormatter={(value: number) => formatValue(value, lang)}
                />
                <Tooltip
                  labelFormatter={(value) =>
                    typeof value === 'number' ? formatDate(toIsoDate(value), lang) : String(value)
                  }
                  formatter={(value) => (typeof value === 'number' ? formatValue(value, lang) : value)}
                />
                <Legend />
                {hasToday && (
                  <ReferenceLine
                    x={todayTimestamp}
                    stroke="#6b7280"
                    strokeDasharray="4 4"
                    label={{ value: t('reports.charts.line.today'), position: 'top', fontSize: 12 }}
                  />
                )}
                {drawnSeries.map((s, index) => (
                  <Line
                    key={s.key}
                    type="linear"
                    dataKey={s.key}
                    name={s.name}
                    stroke={s.color ?? DEFAULT_COLORS[index % DEFAULT_COLORS.length]}
                    strokeWidth={2}
                    strokeDasharray={s.dashed ? '6 4' : undefined}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </figure>
      )}
    </Card>
  );
};
