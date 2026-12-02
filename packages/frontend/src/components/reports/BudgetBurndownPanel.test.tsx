import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { BudgetBurndownPanel } from './BudgetBurndownPanel';
import { formatCurrency } from '../../utils/currency';
import type { BurndownSeries } from '../../types/reports';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';

const burndown: BurndownSeries = {
  planned: [
    { date: '2026-01-01', value: 10000 },
    { date: '2026-03-01', value: 0 },
  ],
  actualRemaining: [
    { date: '2026-01-10', value: 9000 },
    { date: '2026-02-01', value: 6000 },
    { date: '2026-02-20', value: 4500 },
  ],
  remainingTaskCount: [],
  remainingTaskValue: [],
  todayMarker: '2026-02-10',
};

const emptyBurndown: BurndownSeries = {
  ...burndown,
  actualRemaining: [],
};

describe('BudgetBurndownPanel', () => {
  it('renders planned and actual series with a today marker', () => {
    const { container } = render(
      <BudgetBurndownPanel burndown={burndown} realizedToDate={5500} committedTotal={5500} />,
    );

    expect(container.querySelector('svg.recharts-surface')).toBeInTheDocument();
    expect(container.querySelectorAll('.recharts-line')).toHaveLength(2);
    expect(container.querySelectorAll('.recharts-line-curve')).toHaveLength(2);
    expect(container.querySelectorAll('.recharts-reference-line')).toHaveLength(1);
    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.getByText('Planned remaining')).toBeInTheDocument();
    expect(screen.getByText('Actual remaining')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Budget burndown' })).toBeInTheDocument();
    expect(screen.queryByTestId('project-report-budget-burndown-empty')).not.toBeInTheDocument();
  });

  it('formats the money axis with the currency formatter', () => {
    const { container } = render(
      <BudgetBurndownPanel burndown={burndown} realizedToDate={5500} committedTotal={5500} />,
    );

    const yTicks = [
      ...container.querySelectorAll('.recharts-cartesian-axis-tick-value[orientation="left"]'),
    ].map((node) => node.textContent);
    expect(yTicks).toContain(formatCurrency(10000, 'en'));
  });

  it('shows realized and committed as two labeled numbers when they differ', () => {
    render(<BudgetBurndownPanel burndown={burndown} realizedToDate={5500} committedTotal={8000} />);

    const realized = screen.getByTestId('project-report-budget-burndown-realized');
    const committed = screen.getByTestId('project-report-budget-burndown-committed');
    expect(within(realized).getByText('Realized to date')).toBeInTheDocument();
    expect(within(committed).getByText('Committed total')).toBeInTheDocument();
    expect(screen.getByTestId('project-report-budget-burndown-realized-value')).toHaveTextContent(
      formatCurrency(5500, 'en'),
    );
    expect(screen.getByTestId('project-report-budget-burndown-committed-value')).toHaveTextContent(
      formatCurrency(8000, 'en'),
    );
    expect(screen.getByTestId('project-report-budget-burndown-note')).toHaveTextContent(
      'The actual line does not reach the committed total',
    );
  });

  it('omits the explanatory note when they are equal', () => {
    render(<BudgetBurndownPanel burndown={burndown} realizedToDate={5500} committedTotal={5500} />);

    expect(screen.queryByTestId('project-report-budget-burndown-note')).not.toBeInTheDocument();
    expect(screen.queryByTestId('project-report-budget-burndown-figures')).not.toBeInTheDocument();
    expect(screen.queryByText('Realized to date')).not.toBeInTheDocument();
    expect(screen.queryByText('Committed total')).not.toBeInTheDocument();
  });

  it('omits the two-number treatment when float noise makes them differ by under a cent', () => {
    render(
      <BudgetBurndownPanel burndown={burndown} realizedToDate={5500} committedTotal={5500.000001} />,
    );

    expect(screen.queryByTestId('project-report-budget-burndown-note')).not.toBeInTheDocument();
  });

  it('renders an empty state with no dated spend', () => {
    const { container } = render(
      <BudgetBurndownPanel burndown={emptyBurndown} realizedToDate={0} committedTotal={0} />,
    );

    expect(screen.getByTestId('project-report-budget-burndown-empty')).toHaveTextContent(
      'There is no dated spend to chart yet.',
    );
    expect(screen.getByRole('heading', { name: 'Budget burndown' })).toBeInTheDocument();
    expect(container.querySelector('svg.recharts-surface')).not.toBeInTheDocument();
    expect(container.querySelector('.recharts-reference-line')).not.toBeInTheDocument();
    expect(screen.queryByTestId('project-report-budget-burndown-note')).not.toBeInTheDocument();
  });

  it('still surfaces committed cost that has no dated spend yet', () => {
    render(<BudgetBurndownPanel burndown={emptyBurndown} realizedToDate={0} committedTotal={1200} />);

    expect(screen.getByTestId('project-report-budget-burndown-empty')).toBeInTheDocument();
    expect(screen.getByTestId('project-report-budget-burndown-realized-value')).toHaveTextContent(
      formatCurrency(0, 'en'),
    );
    expect(screen.getByTestId('project-report-budget-burndown-committed-value')).toHaveTextContent(
      formatCurrency(1200, 'en'),
    );
  });

  it('draws an overspent (negative) actual line without clamping', () => {
    const overspent: BurndownSeries = {
      ...burndown,
      actualRemaining: [
        { date: '2026-01-10', value: 4000 },
        { date: '2026-02-20', value: -500 },
      ],
    };
    const { container } = render(
      <BudgetBurndownPanel burndown={overspent} realizedToDate={10500} committedTotal={10500} />,
    );

    expect(container.querySelectorAll('.recharts-line')).toHaveLength(2);
  });
});

describe('reports.project.budgetBurndown i18n', () => {
  const flatten = (value: unknown, prefix = ''): string[] => {
    if (typeof value !== 'object' || value === null) return [prefix];
    return Object.entries(value).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  it('has identical keys in en.json and uk.json', () => {
    expect(flatten(uk.reports.project.budgetBurndown).sort()).toEqual(
      flatten(en.reports.project.budgetBurndown).sort(),
    );
  });

  it('is translated rather than copied for Ukrainian', () => {
    expect(uk.reports.project.budgetBurndown.note).not.toBe(en.reports.project.budgetBurndown.note);
    expect(uk.reports.project.budgetBurndown.title).not.toBe(en.reports.project.budgetBurndown.title);
  });
});
