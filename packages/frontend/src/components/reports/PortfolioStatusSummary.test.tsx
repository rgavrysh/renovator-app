import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';
import type { StatusSummaryRow } from '../../types/reports';
import { PortfolioStatusSummary } from './PortfolioStatusSummary';
import type { PortfolioStatusSummaryProps } from './PortfolioStatusSummary';

/** The default filter set: one row per selected status in enum order, zeros included (T18). */
const defaultRows: StatusSummaryRow[] = [
  { status: 'planning', projectCount: 2, totalValue: 1234.5 },
  { status: 'active', projectCount: 5, totalValue: 98000 },
  { status: 'on_hold', projectCount: 0, totalValue: 0 },
  { status: 'completed', projectCount: 1, totalValue: 450.25 },
];

const renderPanel = (overrides: Partial<PortfolioStatusSummaryProps> = {}) => {
  const onSelectStatus = vi.fn();
  const props: PortfolioStatusSummaryProps = {
    statusSummary: defaultRows,
    onSelectStatus,
    ...overrides,
  };
  const view = render(<PortfolioStatusSummary {...props} />);
  return { ...view, props, onSelectStatus };
};

describe('PortfolioStatusSummary', () => {
  it('renders a row per status with count and value', () => {
    renderPanel();

    expect(screen.getAllByRole('listitem')).toHaveLength(4);

    const planning = within(screen.getByTestId('portfolio-status-row-planning'));
    expect(planning.getByText('Planning')).toBeInTheDocument();
    expect(planning.getByRole('button')).toHaveTextContent('2');
    expect(planning.getByTestId('portfolio-status-value-planning')).toHaveTextContent('$1,234.50');

    const active = within(screen.getByTestId('portfolio-status-row-active'));
    expect(active.getByText('Active')).toBeInTheDocument();
    expect(active.getByRole('button')).toHaveTextContent('5');
    expect(active.getByTestId('portfolio-status-value-active')).toHaveTextContent('$98,000.00');

    const completed = within(screen.getByTestId('portfolio-status-row-completed'));
    expect(completed.getByRole('button')).toHaveTextContent('1');
    expect(completed.getByTestId('portfolio-status-value-completed')).toHaveTextContent('$450.25');
  });

  it('renders zero rows for statuses with no projects', () => {
    renderPanel();

    const onHold = within(screen.getByTestId('portfolio-status-row-on_hold'));
    expect(onHold.getByText('On Hold')).toBeInTheDocument();
    expect(onHold.getByRole('button')).toHaveTextContent('0');
    expect(onHold.getByTestId('portfolio-status-value-on_hold')).toHaveTextContent('$0.00');
  });

  it('renders exactly the statuses in the payload, so an excluded archived status has no row', () => {
    renderPanel();

    expect(screen.queryByTestId('portfolio-status-row-archived')).not.toBeInTheDocument();
  });

  it('renders an archived row only when the payload includes one', () => {
    renderPanel({
      statusSummary: [...defaultRows, { status: 'archived', projectCount: 0, totalValue: 0 }],
    });

    const archived = within(screen.getByTestId('portfolio-status-row-archived'));
    expect(archived.getByText('Archived')).toBeInTheDocument();
    expect(archived.getByRole('button')).toHaveTextContent('0');
  });

  it('shows the payload values as given without computing anything client-side', () => {
    // Deliberately inconsistent numbers: a component that summed or re-derived
    // would not reproduce them.
    renderPanel({ statusSummary: [{ status: 'active', projectCount: 7, totalValue: 12.34 }] });

    expect(screen.getByTestId('portfolio-status-count-active')).toHaveTextContent('7');
    expect(screen.getByTestId('portfolio-status-value-active')).toHaveTextContent('$12.34');
  });

  it('colours each status badge from the shared project status variants', () => {
    renderPanel();

    // utils/statusColors.ts: planning -> info, active -> success, on_hold -> warning.
    expect(within(screen.getByTestId('portfolio-status-row-planning')).getByText('Planning')).toHaveClass(
      'bg-info-100'
    );
    expect(within(screen.getByTestId('portfolio-status-row-active')).getByText('Active')).toHaveClass(
      'bg-success-100'
    );
    expect(within(screen.getByTestId('portfolio-status-row-on_hold')).getByText('On Hold')).toHaveClass(
      'bg-warning-100'
    );
  });

  it('narrows the status filter on click', async () => {
    const { onSelectStatus } = renderPanel();

    await userEvent.click(screen.getByRole('button', { name: 'Show only Active projects (5)' }));

    expect(onSelectStatus).toHaveBeenCalledTimes(1);
    expect(onSelectStatus).toHaveBeenCalledWith('active');
  });

  it('lets a zero row be selected too', async () => {
    const { onSelectStatus } = renderPanel();

    await userEvent.click(screen.getByRole('button', { name: 'Show only On Hold projects (0)' }));

    expect(onSelectStatus).toHaveBeenCalledWith('on_hold');
  });

  it('activates a count from the keyboard', async () => {
    const { onSelectStatus } = renderPanel();
    const user = userEvent.setup();

    await user.tab();
    expect(screen.getByRole('button', { name: 'Show only Planning projects (2)' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onSelectStatus).toHaveBeenLastCalledWith('planning');

    await user.tab();
    expect(screen.getByRole('button', { name: 'Show only Active projects (5)' })).toHaveFocus();
    await user.keyboard(' ');
    expect(onSelectStatus).toHaveBeenLastCalledWith('active');
    expect(onSelectStatus).toHaveBeenCalledTimes(2);
  });

  it('renders every count as a real button', () => {
    renderPanel();

    expect(screen.getAllByRole('button')).toHaveLength(defaultRows.length);
  });

  it('shows an empty message instead of rows when the payload has none', () => {
    renderPanel({ statusSummary: [] });

    expect(screen.getByTestId('portfolio-status-summary-empty')).toHaveTextContent(
      'No statuses to show for the current filters.'
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  const flatten = (value: unknown, prefix = ''): string[] => {
    if (typeof value !== 'object' || value === null) {
      return [prefix];
    }
    return Object.entries(value).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key)
    );
  };

  it('has identical keys in en.json and uk.json', () => {
    expect(flatten(uk.reports.portfolio.statusSummary).sort()).toEqual(
      flatten(en.reports.portfolio.statusSummary).sort()
    );
  });
});
