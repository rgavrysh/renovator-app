import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';
import type { PortfolioFilters } from '../../types/reports';
import { PortfolioFilterBar } from './PortfolioFilterBar';
import type { PortfolioFilterBarProps } from './PortfolioFilterBar';

const defaults: PortfolioFilters = {
  statuses: ['planning', 'active', 'on_hold', 'completed'],
  from: '2025-06-15',
  to: '2026-06-15',
};

const renderBar = (overrides: Partial<PortfolioFilterBarProps> = {}) => {
  const onStatusesChange = vi.fn();
  const onDateRangeChange = vi.fn(() => true);
  const props: PortfolioFilterBarProps = {
    filters: defaults,
    isDefault: true,
    onStatusesChange,
    onDateRangeChange,
    ...overrides,
  };
  const view = render(<PortfolioFilterBar {...props} />);
  return { ...view, props, onStatusesChange, onDateRangeChange };
};

const dateInput = (name: 'From' | 'To') => screen.getByLabelText(name) as HTMLInputElement;

describe('PortfolioFilterBar', () => {
  it('shows a trailing 12 month range on first load', () => {
    renderBar();

    expect(dateInput('From').value).toBe('2025-06-15');
    expect(dateInput('To').value).toBe('2026-06-15');
    expect(screen.getByTestId('portfolio-filter-range-caption')).toHaveTextContent(
      'Trailing 12 months: Jun 15, 2025 – Jun 15, 2026.'
    );
  });

  it('names the applied range instead of the default once the filters differ from it', () => {
    renderBar({ filters: { ...defaults, from: '2026-01-01' }, isDefault: false });

    expect(dateInput('From').value).toBe('2026-01-01');
    expect(screen.getByTestId('portfolio-filter-range-caption')).toHaveTextContent(
      'Showing Jan 1, 2026 – Jun 15, 2026.'
    );
  });

  it('renders a labelled checkbox for each of the five statuses', () => {
    renderBar();

    for (const label of ['Planning', 'Active', 'On Hold', 'Completed', 'Archived']) {
      expect(screen.getByRole('checkbox', { name: label })).toBeInTheDocument();
    }
    expect(screen.getAllByRole('checkbox')).toHaveLength(5);
  });

  it('excludes archived by default and shows that it is excluded', () => {
    renderBar();

    expect(screen.getByRole('checkbox', { name: 'Archived' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Planning' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Completed' })).toBeChecked();
    expect(screen.getByText('Excluded by default')).toBeInTheDocument();
  });

  it('drops the excluded hint once archived is explicitly selected', () => {
    renderBar({
      filters: { ...defaults, statuses: [...defaults.statuses, 'archived'] },
      isDefault: false,
    });

    expect(screen.getByRole('checkbox', { name: 'Archived' })).toBeChecked();
    expect(screen.queryByText('Excluded by default')).not.toBeInTheDocument();
  });

  it('reports the new selection in enum order when a status is toggled', async () => {
    const { onStatusesChange } = renderBar();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Archived' }));
    expect(onStatusesChange).toHaveBeenLastCalledWith([
      'planning',
      'active',
      'on_hold',
      'completed',
      'archived',
    ]);

    await userEvent.click(screen.getByRole('checkbox', { name: 'On Hold' }));
    expect(onStatusesChange).toHaveBeenLastCalledWith(['planning', 'active', 'completed']);
  });

  it('applies the date range on change', () => {
    const { onDateRangeChange } = renderBar();

    fireEvent.change(dateInput('From'), { target: { value: '2026-01-01' } });
    expect(onDateRangeChange).toHaveBeenLastCalledWith({ from: '2026-01-01', to: '2026-06-15' });

    fireEvent.change(dateInput('To'), { target: { value: '2026-03-31' } });
    expect(onDateRangeChange).toHaveBeenLastCalledWith({ from: '2026-01-01', to: '2026-03-31' });

    expect(screen.queryByTestId('portfolio-filter-range-error')).not.toBeInTheDocument();
  });

  it('keeps the typed value and shows a message when the range is rejected, then clears it', () => {
    const onDateRangeChange = vi.fn(() => false);
    renderBar({ onDateRangeChange });

    fireEvent.change(dateInput('To'), { target: { value: '2025-01-01' } });

    expect(dateInput('To').value).toBe('2025-01-01');
    expect(screen.getByRole('alert')).toHaveTextContent(
      "Enter a valid range. The end date can't be before the start date."
    );
    expect(dateInput('From')).toHaveAttribute('aria-invalid', 'true');

    onDateRangeChange.mockReturnValue(true);
    fireEvent.change(dateInput('To'), { target: { value: '2026-02-01' } });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(dateInput('From')).toHaveAttribute('aria-invalid', 'false');
  });

  it('follows the applied range when the filters change from outside', () => {
    const { rerender, props } = renderBar();

    rerender(
      <PortfolioFilterBar
        {...props}
        filters={{ ...defaults, from: '2026-02-01', to: '2026-03-01' }}
        isDefault={false}
      />
    );

    expect(dateInput('From').value).toBe('2026-02-01');
    expect(dateInput('To').value).toBe('2026-03-01');
  });
});

describe('reports.portfolio.filters i18n', () => {
  const flatten = (value: unknown, prefix = ''): string[] => {
    if (typeof value !== 'object' || value === null) {
      return [prefix];
    }
    return Object.entries(value).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key)
    );
  };

  it('has identical keys in en.json and uk.json', () => {
    expect(flatten(uk.reports.portfolio.filters).sort()).toEqual(
      flatten(en.reports.portfolio.filters).sort()
    );
  });
});
