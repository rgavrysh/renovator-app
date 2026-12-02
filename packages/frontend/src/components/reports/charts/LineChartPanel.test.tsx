import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LineChartPanel, type LineChartSeries } from './LineChartPanel';
import { formatCurrency } from '../../../utils/currency';
import { formatDateShort } from '../../../utils/date';
import type { BurndownSeries } from '../../../types/reports';

const burndown: BurndownSeries = {
  planned: [
    { date: '2026-01-01', value: 1000 },
    { date: '2026-03-01', value: 0 },
  ],
  actualRemaining: [
    { date: '2026-01-10', value: 900 },
    { date: '2026-02-01', value: 600 },
    { date: '2026-02-20', value: 450 },
  ],
  remainingTaskCount: [],
  remainingTaskValue: [],
  todayMarker: '2026-02-10',
};

const series: LineChartSeries[] = [
  { key: 'planned', name: 'Planned', points: burndown.planned, dashed: true },
  { key: 'actual', name: 'Actual remaining', points: burndown.actualRemaining },
];

describe('LineChartPanel', () => {
  it('renders one line per series', () => {
    const { container } = render(<LineChartPanel series={series} />);

    expect(container.querySelector('svg.recharts-surface')).toBeInTheDocument();
    expect(container.querySelectorAll('.recharts-line')).toHaveLength(2);
    expect(container.querySelectorAll('.recharts-line-curve')).toHaveLength(2);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    // Legend carries the translated series names supplied by the caller.
    expect(screen.getByText('Planned')).toBeInTheDocument();
    expect(screen.getByText('Actual remaining')).toBeInTheDocument();
  });

  it('skips series without points but still draws the rest', () => {
    const { container } = render(
      <LineChartPanel
        series={[...series, { key: 'tasks', name: 'Tasks', points: burndown.remainingTaskCount }]}
      />,
    );

    expect(container.querySelectorAll('.recharts-line')).toHaveLength(2);
    expect(screen.queryByText('Tasks')).not.toBeInTheDocument();
  });

  it('renders the today marker when supplied', () => {
    const { container } = render(<LineChartPanel series={series} today={burndown.todayMarker} />);

    expect(container.querySelectorAll('.recharts-reference-line')).toHaveLength(1);
    expect(container.querySelector('.recharts-reference-line-line')).toBeInTheDocument();
    expect(screen.getByText('Today')).toBeInTheDocument();
  });

  it('does not render a today marker when none is supplied', () => {
    const { container } = render(<LineChartPanel series={series} />);

    expect(container.querySelector('.recharts-reference-line')).not.toBeInTheDocument();
    expect(screen.queryByText('Today')).not.toBeInTheDocument();
  });

  it('still shows the today marker when it falls outside the series dates', () => {
    const { container } = render(<LineChartPanel series={series} today="2026-06-01" />);

    expect(container.querySelectorAll('.recharts-reference-line')).toHaveLength(1);
  });

  it('renders an empty state for empty series', () => {
    const { container } = render(
      <LineChartPanel
        series={[
          { key: 'planned', name: 'Planned', points: [] },
          { key: 'actual', name: 'Actual remaining', points: [] },
        ]}
        today={burndown.todayMarker}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('No data to chart yet.');
    expect(container.querySelector('svg.recharts-surface')).not.toBeInTheDocument();
    expect(container.querySelector('.recharts-reference-line')).not.toBeInTheDocument();
  });

  it('renders an empty state when there are no series at all', () => {
    const { container } = render(<LineChartPanel series={[]} />);

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(container.querySelector('svg.recharts-surface')).not.toBeInTheDocument();
  });

  it('renders the title, subtitle and y-unit caption', () => {
    render(<LineChartPanel series={series} title="Budget burndown" subtitle="Remaining" yUnit="USD" />);

    expect(screen.getByRole('heading', { name: 'Budget burndown' })).toBeInTheDocument();
    expect(screen.getByText('Remaining')).toBeInTheDocument();
    expect(screen.getByText('USD')).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Budget burndown' })).toBeInTheDocument();
  });

  it('labels the X axis with short dates and the Y axis with the supplied formatter', () => {
    const { container } = render(
      <LineChartPanel series={series} formatValue={(value, lang) => formatCurrency(value, lang)} />,
    );

    const xTicks = [...container.querySelectorAll('.recharts-cartesian-axis-tick-value[orientation="bottom"]')].map(
      (node) => node.textContent,
    );
    expect(xTicks.length).toBeGreaterThan(1);
    expect(xTicks[0]).toBe(formatDateShort('2026-01-01', 'en'));
    expect(xTicks[xTicks.length - 1]).toBe(formatDateShort('2026-03-01', 'en'));

    const yTicks = [...container.querySelectorAll('.recharts-cartesian-axis-tick-value[orientation="left"]')].map(
      (node) => node.textContent,
    );
    expect(yTicks.length).toBeGreaterThan(1);
    expect(yTicks).toContain(formatCurrency(0, 'en'));
    expect(yTicks).toContain(formatCurrency(1000, 'en'));
  });

  it('defaults to a plain number format on the Y axis', () => {
    const { container } = render(<LineChartPanel series={series} />);

    const yTicks = [...container.querySelectorAll('.recharts-cartesian-axis-tick-value[orientation="left"]')].map(
      (node) => node.textContent,
    );
    expect(yTicks).toContain('1,000');
  });

  it('renders a series with a single point', () => {
    const { container } = render(
      <LineChartPanel series={[{ key: 'one', name: 'One', points: [{ date: '2026-02-01', value: 5 }] }]} />,
    );

    expect(container.querySelectorAll('.recharts-line')).toHaveLength(1);
  });
});
