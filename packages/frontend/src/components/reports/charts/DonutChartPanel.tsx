import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardHeader } from '../../ui/Card';
import { formatCurrency } from '../../../utils/currency';
import type { SpendSlice } from '../../../types/reports';
import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from './chartLib';

export interface DonutChartPanelProps {
  /**
   * Slices straight from `ProjectReport.spendByMilestone` /
   * `spendByCategory` (T21). Slices with a non-positive `amount` draw no arc;
   * one flagged `isUnassigned` stays in the legend even at zero (§3).
   */
  slices: SpendSlice[];
  /**
   * REQUIRED, already-translated caption shown under the chart (and under the
   * empty state). Required in the type so a panel cannot omit a qualifier such
   * as PR-9's "budget items only": leaving it out is a compile error.
   */
  caption: string;
  /** Already-translated panel title. */
  title?: string;
  /** Already-translated panel subtitle. */
  subtitle?: string;
  /**
   * Formats amounts in the legend and tooltip. Receives the current UI
   * language. Defaults to `formatCurrency` (spend slices are money).
   */
  formatValue?: (value: number, lang: string) => string;
  className?: string;
}

// Stable palette: a slice's color depends only on its identity (`category` or
// `key`), never on its position, so the same category keeps its color when
// sibling slices appear, disappear or reorder. `statusColors.ts` is not used
// for fills: it yields Badge class names rather than chart fills, and it maps
// contingency and other to the same variant, which would be indistinguishable
// in a donut. Hues mirror the Badge variants for the shared categories.
const CATEGORY_COLORS: Record<string, string> = {
  labor: '#3b82f6',
  materials: '#22c55e',
  equipment: '#a855f7',
  subcontractors: '#f97316',
  permits: '#eab308',
  contingency: '#64748b',
  other: '#14b8a6',
};
const UNASSIGNED_COLOR = '#9ca3af';
const FALLBACK_PALETTE = ['#4c51e8', '#0891b2', '#d97706', '#db2777', '#65a30d', '#7c3aed', '#0d9488', '#e11d48'];

const hashKey = (key: string): number => {
  let hash = 5381;
  for (let i = 0; i < key.length; i += 1) {
    hash = ((hash << 5) + hash + key.charCodeAt(i)) >>> 0;
  }
  return hash;
};

/** Deterministic color for a slice; see the palette note above. */
export const getSliceColor = (slice: Pick<SpendSlice, 'key' | 'category' | 'isUnassigned'>): string => {
  if (slice.isUnassigned) return UNASSIGNED_COLOR;
  if (slice.category !== null && CATEGORY_COLORS[slice.category] !== undefined) {
    return CATEGORY_COLORS[slice.category];
  }
  return FALLBACK_PALETTE[hashKey(slice.key) % FALLBACK_PALETTE.length];
};

const isPositive = (amount: number): boolean => Number.isFinite(amount) && amount > 0;

// Fixed pixel radii for the hole, not percentages of a measured size: percent
// radii resolve against the measured container, which jsdom reports as 0.
const INNER_RADIUS = 56;
const OUTER_RADIUS = 88;
const LABEL_OFFSET = 14;
// Labels on slivers would overlap; the legend still carries every percentage.
const MIN_LABEL_FRACTION = 0.04;
const RADIAN = Math.PI / 180;

const formatPercent = (fraction: number, lang: string): string =>
  new Intl.NumberFormat(lang?.startsWith('uk') ? 'uk-UA' : 'en-US', {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(fraction);

interface PieLabelProps {
  cx?: number;
  cy?: number;
  midAngle?: number;
  outerRadius?: number;
  percent?: number;
}

interface LegendRow extends SpendSlice {
  color: string;
  fraction: number;
}

export const DonutChartPanel: React.FC<DonutChartPanelProps> = ({
  slices,
  caption,
  title,
  subtitle,
  formatValue = formatCurrency,
  className = '',
}) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;

  const { arcs, legendRows } = useMemo(() => {
    const total = slices.reduce((sum, s) => (isPositive(s.amount) ? sum + s.amount : sum), 0);
    const rows: LegendRow[] = slices
      .filter((s) => isPositive(s.amount) || s.isUnassigned)
      .map((s) => ({
        ...s,
        color: getSliceColor(s),
        fraction: isPositive(s.amount) && total > 0 ? s.amount / total : 0,
      }));
    return { arcs: rows.filter((row) => isPositive(row.amount)), legendRows: rows };
  }, [slices]);

  const isEmpty = arcs.length === 0;
  const chartLabel = title ?? t('reports.charts.donut.ariaLabel');

  const renderLabel = ({ cx = 0, cy = 0, midAngle = 0, outerRadius = OUTER_RADIUS, percent = 0 }: PieLabelProps) => {
    if (percent < MIN_LABEL_FRACTION) return null;
    const radius = outerRadius + LABEL_OFFSET;
    const x = cx + radius * Math.cos(-midAngle * RADIAN);
    const y = cy + radius * Math.sin(-midAngle * RADIAN);
    return (
      <text
        x={x}
        y={y}
        fill="#374151"
        fontSize={12}
        textAnchor={x >= cx ? 'start' : 'end'}
        dominantBaseline="central"
        className="recharts-pie-label-text"
      >
        {formatPercent(percent, lang)}
      </text>
    );
  };

  // Rendered through Recharts' `Legend` but with custom content: the default
  // legend is derived from the drawn arcs and so could never list the
  // zero-value Unassigned slice, which has no arc.
  const renderLegend = () => (
    <ul className="m-0 mt-2 flex list-none flex-wrap justify-center gap-x-4 gap-y-1 p-0 text-ui text-gray-700">
      {legendRows.map((row) => (
        <li key={row.key} className="flex items-center gap-2" data-testid="donut-legend-item">
          <span
            aria-hidden="true"
            className="inline-block h-3 w-3 shrink-0 rounded-sm"
            style={{ backgroundColor: row.color }}
          />
          <span>{row.label}</span>
          <span className="text-gray-500">
            {formatValue(row.amount, lang)} ({formatPercent(row.fraction, lang)})
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <Card className={className} data-testid="donut-chart-panel">
      {(title || subtitle) && <CardHeader title={title} subtitle={subtitle} />}
      <figure aria-label={chartLabel} className="m-0">
        {isEmpty ? (
          <p role="status" className="py-12 text-center text-ui text-gray-500">
            {t('reports.charts.donut.empty')}
          </p>
        ) : (
          <div className="h-72 w-full sm:h-80 lg:h-96">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Tooltip
                  formatter={(value) => (typeof value === 'number' ? formatValue(value, lang) : value)}
                />
                <Legend content={renderLegend} verticalAlign="bottom" />
                <Pie
                  data={arcs}
                  dataKey="amount"
                  nameKey="label"
                  innerRadius={INNER_RADIUS}
                  outerRadius={OUTER_RADIUS}
                  paddingAngle={arcs.length > 1 ? 1 : 0}
                  label={renderLabel}
                  labelLine={false}
                  isAnimationActive={false}
                >
                  {arcs.map((row) => (
                    <Cell key={row.key} fill={row.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}
        <figcaption className="mt-2 text-center text-ui text-gray-500">{caption}</figcaption>
      </figure>
    </Card>
  );
};
