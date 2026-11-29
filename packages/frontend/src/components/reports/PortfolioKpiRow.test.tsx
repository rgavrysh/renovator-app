import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';
import type { PortfolioKpis } from '../../types/reports';
import { PortfolioKpiRow } from './PortfolioKpiRow';

const fullKpis: PortfolioKpis = {
  activeProjectCount: 5,
  totalActualCost: 123456.78,
  averageCostPerSqm: 1234.5,
  onTimeCompletionRate: 66.6666667,
};

const renderRow = (overrides: Partial<PortfolioKpis> = {}) =>
  render(<PortfolioKpiRow kpis={{ ...fullKpis, ...overrides }} />);

const value = (testId: string) => screen.getByTestId(`${testId}-value`);

describe('PortfolioKpiRow', () => {
  it('renders all four KPIs', () => {
    renderRow();

    expect(screen.getAllByRole('listitem')).toHaveLength(4);

    expect(screen.getByText('Active projects')).toBeInTheDocument();
    expect(value('portfolio-kpi-active-projects')).toHaveTextContent('5');

    expect(screen.getByText('Total actual cost')).toBeInTheDocument();
    expect(value('portfolio-kpi-total-cost')).toHaveTextContent('$123,456.78');

    expect(screen.getByText('Average cost per sq.m.')).toBeInTheDocument();
    expect(value('portfolio-kpi-cost-per-sqm')).toHaveTextContent('$1,234.50');

    expect(screen.getByText('On-time completion rate')).toBeInTheDocument();
    expect(value('portfolio-kpi-on-time-rate')).toHaveTextContent('66.7%');

    expect(screen.queryByTestId('portfolio-kpi-cost-per-sqm-hint')).not.toBeInTheDocument();
    expect(screen.queryByTestId('portfolio-kpi-on-time-rate-hint')).not.toBeInTheDocument();
  });

  it('renders a dash for cost per sq.m. when no completed project has an area', () => {
    renderRow({ averageCostPerSqm: null });

    expect(value('portfolio-kpi-cost-per-sqm')).toHaveTextContent(/^—$/);
    expect(value('portfolio-kpi-cost-per-sqm')).not.toHaveTextContent('0');
    expect(screen.getByTestId('portfolio-kpi-cost-per-sqm-hint')).toHaveTextContent(
      'No completed project has an area recorded yet'
    );
    // The other figures are unaffected.
    expect(value('portfolio-kpi-total-cost')).toHaveTextContent('$123,456.78');
  });

  it('renders a dash with a hint for the on-time rate when no completed project can be judged', () => {
    renderRow({ onTimeCompletionRate: null });

    expect(value('portfolio-kpi-on-time-rate')).toHaveTextContent(/^—$/);
    expect(screen.getByTestId('portfolio-kpi-on-time-rate-hint')).toHaveTextContent(
      'No completed project with an actual end date'
    );
    expect(screen.queryByTestId('portfolio-kpi-cost-per-sqm-hint')).not.toBeInTheDocument();
  });

  it('renders a real zero on-time rate as 0%, not a dash', () => {
    renderRow({ onTimeCompletionRate: 0 });

    expect(value('portfolio-kpi-on-time-rate')).toHaveTextContent(/^0%$/);
    expect(screen.queryByTestId('portfolio-kpi-on-time-rate-hint')).not.toBeInTheDocument();
  });

  it('renders a real zero cost per sq.m. as money, not a dash', () => {
    renderRow({ averageCostPerSqm: 0 });

    expect(value('portfolio-kpi-cost-per-sqm')).toHaveTextContent('$0.00');
    expect(screen.queryByTestId('portfolio-kpi-cost-per-sqm-hint')).not.toBeInTheDocument();
  });

  it('labels the on-time rate with its definition', () => {
    renderRow();

    expect(screen.getByTestId('portfolio-kpi-on-time-rate-basis')).toHaveTextContent(
      'actual end date is on or before the estimated end date'
    );
    expect(screen.getByTestId('portfolio-kpi-on-time-rate-basis')).toHaveTextContent(
      'Not an average schedule variance'
    );
  });

  it('computes nothing client-side beyond formatting', () => {
    // Deliberately inconsistent values: 0 active projects with a positive total,
    // a cost per sq.m. unrelated to any total, and a rate that no ratio of the
    // other props could yield. A component that derived or "fixed" any of them
    // would not reproduce these.
    renderRow({
      activeProjectCount: 0,
      totalActualCost: 1,
      averageCostPerSqm: 9999.99,
      onTimeCompletionRate: 100,
    });

    expect(value('portfolio-kpi-active-projects')).toHaveTextContent(/^0$/);
    expect(value('portfolio-kpi-total-cost')).toHaveTextContent('$1.00');
    expect(value('portfolio-kpi-cost-per-sqm')).toHaveTextContent('$9,999.99');
    expect(value('portfolio-kpi-on-time-rate')).toHaveTextContent(/^100%$/);
  });

  it('takes only the KPI block as props', () => {
    // Compile-time contract: the component's props are exactly `{ kpis }`, so it
    // has no project list or status rows to derive anything from (X-4).
    const props: Parameters<typeof PortfolioKpiRow>[0] = { kpis: fullKpis };
    expect(Object.keys(props)).toEqual(['kpis']);
  });

  const flatten = (node: unknown, prefix = ''): string[] => {
    if (typeof node !== 'object' || node === null) {
      return [prefix];
    }
    return Object.entries(node).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key)
    );
  };

  it('has identical keys in en.json and uk.json', () => {
    expect(flatten(uk.reports.portfolio.kpis).sort()).toEqual(
      flatten(en.reports.portfolio.kpis).sort()
    );
  });
});
