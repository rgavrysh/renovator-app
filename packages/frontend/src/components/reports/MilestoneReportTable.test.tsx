import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { MilestoneReportRow } from '../../types/reports';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';
import { MilestoneReportTable } from './MilestoneReportTable';

const makeRow = (overrides: Partial<MilestoneReportRow> = {}): MilestoneReportRow => ({
  milestoneId: 'm1',
  isUnassigned: false,
  name: 'Demolition',
  orderIndex: 0,
  targetDate: '2026-03-01',
  completedDate: null,
  status: 'in_progress',
  scheduleVarianceDays: null,
  isOverdue: false,
  taskCount: 4,
  completedTaskCount: 1,
  actualCost: 1500,
  ...overrides,
});

const makeUnassigned = (overrides: Partial<MilestoneReportRow> = {}): MilestoneReportRow => ({
  milestoneId: null,
  isUnassigned: true,
  name: 'unassigned',
  orderIndex: null,
  targetDate: null,
  completedDate: null,
  status: null,
  scheduleVarianceDays: null,
  isOverdue: false,
  taskCount: 0,
  completedTaskCount: 0,
  actualCost: 0,
  ...overrides,
});

const renderTable = (rows: MilestoneReportRow[]) =>
  render(<MilestoneReportTable milestones={rows} />);

const rowTestIds = (): string[] =>
  within(screen.getByTestId('project-report-milestone-table'))
    .getAllByTestId(/^project-report-milestone-row-/)
    .map((row) => row.getAttribute('data-testid') ?? '');

describe('MilestoneReportTable', () => {
  it('sorts rows by order index', () => {
    renderTable([
      makeRow({ milestoneId: 'c', name: 'Third', orderIndex: 2 }),
      makeUnassigned(),
      makeRow({ milestoneId: 'a', name: 'First', orderIndex: 0 }),
      makeRow({ milestoneId: 'b', name: 'Second', orderIndex: 1 }),
    ]);

    expect(rowTestIds()).toEqual([
      'project-report-milestone-row-a',
      'project-report-milestone-row-b',
      'project-report-milestone-row-c',
      'project-report-milestone-row-unassigned',
    ]);
  });

  it('renders one row with every column from the payload', () => {
    renderTable([
      makeRow({
        completedDate: '2026-03-03',
        status: 'completed',
        scheduleVarianceDays: 2,
        taskCount: 5,
        completedTaskCount: 5,
        actualCost: 2500,
      }),
    ]);

    const row = screen.getByTestId('project-report-milestone-row-m1');
    expect(within(row).getByText('Demolition')).toBeInTheDocument();
    expect(within(row).getByText('Mar 1, 2026')).toBeInTheDocument();
    expect(within(row).getByText('Mar 3, 2026')).toBeInTheDocument();
    expect(within(row).getByText('Completed')).toBeInTheDocument();
    expect(within(row).getByText('2 days late')).toBeInTheDocument();
    expect(within(row).getAllByText('5')).toHaveLength(2);
    expect(within(row).getByText('$2,500.00')).toBeInTheDocument();
  });

  it('always renders the Unassigned row', () => {
    renderTable([makeRow(), makeUnassigned({ taskCount: 2, actualCost: 300 })]);

    const row = screen.getByTestId('project-report-milestone-row-unassigned');
    expect(row).toHaveAttribute('data-unassigned', 'true');
    expect(within(row).getByText('Unassigned')).toBeInTheDocument();
    expect(within(row).getByText('$300.00')).toBeInTheDocument();
    // Visually distinguished from a real milestone row.
    expect(row.className).toContain('bg-gray-50');
    expect(screen.getByTestId('project-report-milestone-row-m1')).toHaveAttribute(
      'data-unassigned',
      'false'
    );
    // Dates, status and variance are not applicable to the bucket.
    expect(within(row).queryByText('Not Started')).not.toBeInTheDocument();
    expect(screen.getByTestId('project-report-milestone-variance-unassigned')).toHaveTextContent('—');
  });

  it('renders the Unassigned row even when it has no cost', () => {
    renderTable([makeRow(), makeUnassigned()]);

    const row = screen.getByTestId('project-report-milestone-row-unassigned');
    expect(within(row).getByText('$0.00')).toBeInTheDocument();
  });

  it('labels a negative variance as early', () => {
    renderTable([
      makeRow({
        completedDate: '2026-02-27',
        status: 'completed',
        scheduleVarianceDays: -2,
      }),
    ]);

    const cell = screen.getByTestId('project-report-milestone-variance-m1');
    expect(cell).toHaveTextContent('2 days early');
    expect(within(cell).getByText('2 days early')).toHaveClass('text-success-600');
  });

  it('labels a zero variance as on time and a positive variance as late', () => {
    renderTable([
      makeRow({ milestoneId: 'a', orderIndex: 0, status: 'completed', scheduleVarianceDays: 0 }),
      makeRow({ milestoneId: 'b', orderIndex: 1, status: 'completed', scheduleVarianceDays: 1 }),
    ]);

    expect(screen.getByTestId('project-report-milestone-variance-a')).toHaveTextContent('On time');
    const late = screen.getByTestId('project-report-milestone-variance-b');
    expect(late).toHaveTextContent('1 day late');
    expect(within(late).getByText('1 day late')).toHaveClass('text-danger-600');
  });

  it('renders a dash for variance before the milestone is completed', () => {
    renderTable([makeRow({ scheduleVarianceDays: null })]);

    expect(screen.getByTestId('project-report-milestone-variance-m1')).toHaveTextContent('—');
    expect(screen.getByTestId('project-report-milestone-row-m1').textContent).not.toMatch(
      /NaN|Infinity|null/
    );
  });

  it('marks a past-due incomplete milestone as overdue from dates alone', () => {
    renderTable([
      // Status is NOT 'overdue' (nothing writes it); only the date-based flag is set.
      makeRow({ milestoneId: 'late', orderIndex: 0, status: 'in_progress', isOverdue: true }),
      makeRow({ milestoneId: 'fine', orderIndex: 1, status: 'in_progress', isOverdue: false }),
    ]);

    const late = screen.getByTestId('project-report-milestone-row-late');
    expect(late).toHaveAttribute('data-overdue', 'true');
    expect(within(late).getByTestId('project-report-milestone-overdue')).toHaveTextContent(
      'Overdue'
    );
    const fine = screen.getByTestId('project-report-milestone-row-fine');
    expect(fine).toHaveAttribute('data-overdue', 'false');
    expect(within(fine).queryByTestId('project-report-milestone-overdue')).not.toBeInTheDocument();
  });

  it('does not style a row as overdue from status alone', () => {
    renderTable([makeRow({ status: 'overdue', isOverdue: false })]);

    const row = screen.getByTestId('project-report-milestone-row-m1');
    expect(row).toHaveAttribute('data-overdue', 'false');
    expect(within(row).queryByTestId('project-report-milestone-overdue')).not.toBeInTheDocument();
  });

  it('renders an empty state with no milestones', () => {
    renderTable([]);

    expect(screen.getByTestId('project-report-milestones-empty')).toHaveTextContent(
      'This project has no milestones yet.'
    );
    expect(screen.queryByTestId('project-report-milestone-row-unassigned')).not.toBeInTheDocument();
  });

  it('shows the empty state and the Unassigned row when only Unassigned is supplied', () => {
    renderTable([makeUnassigned({ taskCount: 1, actualCost: 20 })]);

    expect(screen.getByTestId('project-report-milestones-empty')).toBeInTheDocument();
    expect(screen.getByTestId('project-report-milestone-row-unassigned')).toBeInTheDocument();
  });

  it('wraps the table in a horizontal scroll container', () => {
    renderTable([makeRow()]);

    const scroll = screen.getByTestId('project-report-milestone-table-scroll');
    expect(scroll).toHaveClass('overflow-x-auto');
    expect(within(scroll).getByTestId('project-report-milestone-table')).toBeInTheDocument();
  });
});

describe('reports.project.milestones i18n', () => {
  const flatten = (value: unknown, prefix = ''): string[] => {
    if (typeof value !== 'object' || value === null) {
      return [prefix];
    }
    return Object.entries(value).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key)
    );
  };

  it('has identical keys in en.json and uk.json', () => {
    expect(flatten(uk.reports.project.milestones).sort()).toEqual(
      flatten(en.reports.project.milestones).sort()
    );
  });
});
