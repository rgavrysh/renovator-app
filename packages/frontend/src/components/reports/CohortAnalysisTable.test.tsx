import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';
import type { CohortStats, SizeCohort } from '../../types/reports';
import { CohortAnalysisTable } from './CohortAnalysisTable';

const emptyStats = (cohort: SizeCohort, projectCount = 0): CohortStats => ({
  cohort,
  projectCount,
  completedCount: 0,
  durationSampleCount: 0,
  averageTotalCost: null,
  medianTotalCost: null,
  averageCostPerSqm: null,
  averageDurationDays: null,
  averageDaysPerSqm: null,
  outlierFlaggingSuppressed: true,
  suppressionReason: 'insufficient_sample',
});

const small: CohortStats = {
  ...emptyStats('small', 5),
  completedCount: 4,
  durationSampleCount: 4,
  averageTotalCost: 12345.5,
  medianTotalCost: 11000,
  averageCostPerSqm: 410.25,
  averageDurationDays: 45.5,
  averageDaysPerSqm: 1.25,
  outlierFlaggingSuppressed: false,
  suppressionReason: null,
};

const medium: CohortStats = {
  ...emptyStats('medium', 3),
  completedCount: 2,
  durationSampleCount: 2,
  averageTotalCost: 48000,
  medianTotalCost: 47000.75,
  averageCostPerSqm: 700,
  averageDurationDays: 90,
  averageDaysPerSqm: 1.5,
};

const large: CohortStats = emptyStats('large');
const unknown: CohortStats = { ...emptyStats('unknown', 2), completedCount: 1 };

const allCohorts = [small, medium, large, unknown];

const cell = (cohort: string, stat: string) => screen.getByTestId(`portfolio-cohort-${cohort}-${stat}`);

describe('CohortAnalysisTable', () => {
  it('renders a row per cohort with all six statistics', () => {
    render(<CohortAnalysisTable cohorts={allCohorts} />);

    const rows = within(screen.getByTestId('portfolio-cohort-table')).getAllByRole('row');
    // Two header rows, then small / medium / large.
    expect(rows).toHaveLength(5);

    expect(cell('small', 'count')).toHaveTextContent('5');
    expect(cell('small', 'avg-cost')).toHaveTextContent('$12,345.50');
    expect(cell('small', 'median-cost')).toHaveTextContent('$11,000.00');
    expect(cell('small', 'avg-cost-sqm')).toHaveTextContent('$410.25');
    expect(cell('small', 'avg-days')).toHaveTextContent('45.5');
    expect(cell('small', 'avg-days-sqm')).toHaveTextContent('1.25');

    expect(cell('medium', 'count')).toHaveTextContent('3');
    expect(cell('medium', 'avg-cost')).toHaveTextContent('$48,000.00');
    expect(cell('medium', 'median-cost')).toHaveTextContent('$47,000.75');
    expect(cell('medium', 'avg-cost-sqm')).toHaveTextContent('$700.00');
    expect(cell('medium', 'avg-days')).toHaveTextContent('90');
    expect(cell('medium', 'avg-days-sqm')).toHaveTextContent('1.5');
  });

  it('shows raw totals and per-sq.m. values as separate column groups', () => {
    render(<CohortAnalysisTable cohorts={allCohorts} />);

    expect(screen.getByRole('columnheader', { name: 'Raw totals' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Per sq.m.' })).toBeInTheDocument();
    for (const name of [
      'Average total cost',
      'Median total cost',
      'Average duration (days)',
      'Average cost per sq.m.',
      'Average days per sq.m.',
    ]) {
      expect(screen.getByRole('columnheader', { name })).toBeInTheDocument();
    }
  });

  it('states the size band thresholds', () => {
    render(<CohortAnalysisTable cohorts={allCohorts} />);

    expect(cell('small', 'range')).toHaveTextContent('Under 50 sq.m.');
    expect(cell('medium', 'range')).toHaveTextContent('50–90 sq.m., inclusive');
    expect(cell('large', 'range')).toHaveTextContent('Over 90 sq.m.');
    expect(screen.getByTestId('portfolio-cohort-bands-hint')).toHaveTextContent(
      'under 50 sq.m., 50–90 sq.m. (inclusive) and over 90 sq.m.'
    );
  });

  it('states that averages use completed projects only', () => {
    render(<CohortAnalysisTable cohorts={allCohorts} />);

    expect(screen.getByTestId('portfolio-cohort-baseline')).toHaveTextContent(
      'Averages and medians come from completed projects only.'
    );
    // The sample behind each row is visible too.
    expect(cell('small', 'count')).toHaveTextContent('Completed: 4');
  });

  it('renders the no-area-recorded bucket', () => {
    render(<CohortAnalysisTable cohorts={allCohorts} />);

    expect(screen.getByTestId('portfolio-cohort-no-area-count')).toHaveTextContent(
      '2 projects have no area recorded'
    );
    // Never a fourth size band.
    expect(screen.queryByTestId('portfolio-cohort-row-unknown')).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^portfolio-cohort-row-/)).toHaveLength(3);
  });

  it('uses the singular for one project without an area and still shows zero', () => {
    const { rerender } = render(
      <CohortAnalysisTable cohorts={[small, medium, large, emptyStats('unknown', 1)]} />
    );
    expect(screen.getByTestId('portfolio-cohort-no-area-count')).toHaveTextContent(
      '1 project has no area recorded'
    );

    rerender(<CohortAnalysisTable cohorts={[small, medium, large, emptyStats('unknown', 0)]} />);
    expect(screen.getByTestId('portfolio-cohort-no-area-count')).toHaveTextContent(
      '0 projects have no area recorded'
    );
  });

  it('renders an empty cohort row rather than omitting the cohort', () => {
    render(<CohortAnalysisTable cohorts={allCohorts} />);

    const row = screen.getByTestId('portfolio-cohort-row-large');
    expect(row).toHaveAttribute('data-empty', 'true');
    expect(within(row).getByRole('rowheader')).toHaveTextContent('Large');
    expect(cell('large', 'count')).toHaveTextContent('0');
    for (const stat of ['avg-cost', 'median-cost', 'avg-days', 'avg-cost-sqm', 'avg-days-sqm']) {
      expect(cell('large', stat)).toHaveTextContent('—');
    }
  });

  it('renders a zero row for a band the payload does not list', () => {
    render(<CohortAnalysisTable cohorts={[]} />);

    expect(screen.getAllByTestId(/^portfolio-cohort-row-/)).toHaveLength(3);
    expect(cell('medium', 'count')).toHaveTextContent('0');
    expect(cell('medium', 'avg-cost')).toHaveTextContent('—');
    expect(screen.getByTestId('portfolio-cohort-no-area-count')).toHaveTextContent(
      '0 projects have no area recorded'
    );
  });

  it('renders null statistics as an em dash, never 0, and keeps real zeros', () => {
    // In-progress projects only: counted, but nothing to average.
    const inProgressOnly: CohortStats = { ...emptyStats('small', 3) };
    const zeroValues: CohortStats = {
      ...emptyStats('medium', 1),
      completedCount: 1,
      averageTotalCost: 0,
      medianTotalCost: 0,
      averageCostPerSqm: 0,
      averageDurationDays: 0,
      averageDaysPerSqm: 0,
    };
    render(<CohortAnalysisTable cohorts={[inProgressOnly, zeroValues, large, unknown]} />);

    expect(cell('small', 'count')).toHaveTextContent('3');
    for (const stat of ['avg-cost', 'median-cost', 'avg-days', 'avg-cost-sqm', 'avg-days-sqm']) {
      expect(cell('small', stat)).toHaveTextContent('—');
      expect(cell('small', stat)).not.toHaveTextContent('0');
    }
    expect(cell('medium', 'avg-cost')).toHaveTextContent('$0.00');
    expect(cell('medium', 'avg-days')).toHaveTextContent(/^0$/);
    expect(cell('medium', 'avg-days-sqm')).toHaveTextContent(/^0$/);
  });

  it('finds each cohort by key regardless of payload order', () => {
    render(<CohortAnalysisTable cohorts={[unknown, large, medium, small]} />);

    expect(cell('small', 'avg-cost')).toHaveTextContent('$12,345.50');
    expect(cell('medium', 'avg-cost')).toHaveTextContent('$48,000.00');
    const order = screen
      .getAllByTestId(/^portfolio-cohort-row-/)
      .map((row) => row.getAttribute('data-testid'));
    expect(order).toEqual([
      'portfolio-cohort-row-small',
      'portfolio-cohort-row-medium',
      'portfolio-cohort-row-large',
    ]);
  });

  it('scrolls horizontally on narrow screens', () => {
    render(<CohortAnalysisTable cohorts={allCohorts} />);

    expect(screen.getByTestId('portfolio-cohort-table-scroll')).toHaveClass('overflow-x-auto');
  });

  const flatten = (value: unknown, prefix = ''): string[] => {
    if (typeof value !== 'object' || value === null) {
      return [prefix];
    }
    return Object.entries(value).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key)
    );
  };

  it('has uk.json keys for every en.json cohort key (plural forms differ by language)', () => {
    const base = (keys: string[]) =>
      [...new Set(keys.map((key) => key.replace(/_(zero|one|two|few|many|other)$/, '')))].sort();

    expect(base(flatten(uk.reports.portfolio.cohorts))).toEqual(
      base(flatten(en.reports.portfolio.cohorts))
    );
    for (const key of [
      'noAreaTitle_one',
      'noAreaTitle_few',
      'noAreaTitle_many',
      'noAreaTitle_other',
    ]) {
      expect(uk.reports.portfolio.cohorts).toHaveProperty(key);
    }
  });
});
