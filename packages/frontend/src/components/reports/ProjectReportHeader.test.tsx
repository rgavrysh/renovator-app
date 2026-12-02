import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { ProjectReportHeader as ProjectReportHeaderData } from '../../types/reports';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';
import { ProjectReportHeader } from './ProjectReportHeader';

const makeHeader = (overrides: Partial<ProjectReportHeaderData> = {}): ProjectReportHeaderData => ({
  projectId: 'p1',
  name: 'Kitchen renovation',
  clientName: 'Jane Doe',
  status: 'active',
  startDate: '2026-01-15',
  estimatedEndDate: '2026-06-30',
  actualEndDate: null,
  totalActual: 11000,
  totalEstimated: 10000,
  varianceAbsolute: 1000,
  variancePercent: 10,
  budgetHealth: 'ok',
  realizedToDate: 9000,
  committedTotal: 11000,
  ...overrides,
});

const renderHeader = (overrides: Partial<ProjectReportHeaderData> = {}) =>
  render(<ProjectReportHeader header={makeHeader(overrides)} />);

const text = (testId: string): string => screen.getByTestId(testId).textContent ?? '';

describe('ProjectReportHeader', () => {
  it('renders identity, status, dates and money', () => {
    renderHeader({ actualEndDate: '2026-07-02', status: 'completed' });

    expect(screen.getByTestId('project-report-name')).toHaveTextContent('Kitchen renovation');
    expect(screen.getByTestId('project-report-client')).toHaveTextContent('Jane Doe');
    expect(screen.getByTestId('project-report-status')).toHaveTextContent('Completed');
    expect(text('project-report-start-date')).toContain('Jan 15, 2026');
    expect(text('project-report-estimated-end-date')).toContain('Jun 30, 2026');
    expect(text('project-report-actual-end-date')).toContain('Jul 2, 2026');
    expect(text('project-report-actual-cost')).toContain('$11,000.00');
    expect(text('project-report-estimated-budget')).toContain('$10,000.00');
  });

  it('renders a placeholder when there is no client', () => {
    renderHeader({ clientName: null });

    expect(screen.getByTestId('project-report-client')).toHaveTextContent('No client');
  });

  it('renders absolute and percentage variance', () => {
    renderHeader({ varianceAbsolute: 1500, variancePercent: 15 });

    expect(text('project-report-variance-absolute')).toContain('+$1,500.00');
    expect(text('project-report-variance-percent')).toContain('+15.0%');
  });

  it('renders underspend variance without a plus sign', () => {
    renderHeader({
      totalActual: 8000,
      varianceAbsolute: -2000,
      variancePercent: -20,
      budgetHealth: 'ok',
    });

    expect(text('project-report-variance-absolute')).toContain('-$2,000.00');
    expect(text('project-report-variance-absolute')).not.toContain('+');
    expect(text('project-report-variance-percent')).toContain('-20.0%');
  });

  it('shows a critical indicator above 20 percent overspend', () => {
    renderHeader({ varianceAbsolute: 2500, variancePercent: 25, budgetHealth: 'critical' });

    const health = screen.getByTestId('project-report-budget-health');
    expect(health).toHaveAttribute('data-health', 'critical');
    expect(within(health).getByText('Critical alert')).toBeInTheDocument();
    expect(
      within(health).getByText('Actual cost exceeds the estimated budget by more than 20%.')
    ).toBeInTheDocument();
    expect(health.querySelector('.bg-danger-50')).toBeInTheDocument();
  });

  it('shows a warning indicator between 10 and 20 percent overspend', () => {
    renderHeader({ varianceAbsolute: 1500, variancePercent: 15, budgetHealth: 'warning' });

    const health = screen.getByTestId('project-report-budget-health');
    expect(health).toHaveAttribute('data-health', 'warning');
    expect(within(health).getByText('Budget alert')).toBeInTheDocument();
    expect(health.querySelector('.bg-warning-50')).toBeInTheDocument();
    expect(health.querySelector('.bg-danger-50')).not.toBeInTheDocument();
  });

  it('shows a healthy indicator when within budget', () => {
    renderHeader({ budgetHealth: 'ok' });

    const health = screen.getByTestId('project-report-budget-health');
    expect(health).toHaveAttribute('data-health', 'ok');
    expect(within(health).getByText('On budget')).toBeInTheDocument();
    expect(health.querySelector('.bg-success-50')).toBeInTheDocument();
  });

  it('omits the actual end date when absent', () => {
    renderHeader({ actualEndDate: null });

    expect(screen.queryByTestId('project-report-actual-end-date')).not.toBeInTheDocument();
    expect(screen.queryByText('Actual end date')).not.toBeInTheDocument();
    expect(screen.getByTestId('project-report-estimated-end-date')).toBeInTheDocument();
  });

  it('renders a dash for variance percent when the estimate is zero', () => {
    renderHeader({
      totalEstimated: 0,
      totalActual: 500,
      varianceAbsolute: 500,
      variancePercent: null,
      budgetHealth: 'ok',
    });

    const percent = screen.getByTestId('project-report-variance-percent');
    expect(percent).toHaveTextContent('—');
    expect(percent.textContent).not.toMatch(/NaN|Infinity/);
    expect(text('project-report-variance-absolute')).toContain('+$500.00');
  });

  it('renders a dash for missing start and estimated end dates', () => {
    renderHeader({ startDate: null, estimatedEndDate: null });

    expect(screen.getByTestId('project-report-start-date')).toHaveTextContent('—');
    expect(screen.getByTestId('project-report-estimated-end-date')).toHaveTextContent('—');
  });

  it('states that resource costs are excluded', () => {
    renderHeader();

    expect(
      screen.getByText('Resource costs are excluded from actual cost and budget totals.')
    ).toBeInTheDocument();
  });
});

describe('reports.project.header i18n', () => {
  const flatten = (value: unknown, prefix = ''): string[] => {
    if (typeof value !== 'object' || value === null) {
      return [prefix];
    }
    return Object.entries(value).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key)
    );
  };

  it('has identical keys in en.json and uk.json', () => {
    expect(flatten(uk.reports.project.header).sort()).toEqual(
      flatten(en.reports.project.header).sort()
    );
  });
});
