import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TimeBurndownPanel } from './TimeBurndownPanel';
import { formatCurrency } from '../../utils/currency';
import type { BurndownSeries } from '../../types/reports';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';

const burndown: BurndownSeries = {
  planned: [],
  actualRemaining: [],
  remainingTaskCount: [
    { date: '2026-01-01', value: 8 },
    { date: '2026-01-20', value: 5 },
    { date: '2026-02-05', value: 2 },
    { date: '2026-02-10', value: 2 },
  ],
  remainingTaskValue: [
    { date: '2026-01-01', value: 8000 },
    { date: '2026-01-20', value: 5000 },
    { date: '2026-02-05', value: 1200 },
    { date: '2026-02-10', value: 1200 },
  ],
  todayMarker: '2026-02-10',
};

const emptyBurndown: BurndownSeries = {
  ...burndown,
  remainingTaskCount: [],
  remainingTaskValue: [],
};

const yTicks = (container: HTMLElement): (string | null)[] =>
  [...container.querySelectorAll('.recharts-cartesian-axis-tick-value[orientation="left"]')].map(
    (node) => node.textContent,
  );

const countButton = (): HTMLElement => screen.getByRole('button', { name: 'Task count' });
const valueButton = (): HTMLElement => screen.getByRole('button', { name: 'Task value' });

describe('TimeBurndownPanel', () => {
  it('defaults to the task count unit', () => {
    const { container } = render(<TimeBurndownPanel burndown={burndown} />);

    expect(countButton()).toHaveAttribute('aria-pressed', 'true');
    expect(valueButton()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('heading', { name: 'Task burndown' })).toBeInTheDocument();
    expect(container.querySelectorAll('.recharts-line')).toHaveLength(1);
    expect(container.querySelectorAll('.recharts-reference-line')).toHaveLength(1);
    expect(screen.getByText('Remaining task count')).toBeInTheDocument();
    expect(screen.queryByText('Remaining task value')).not.toBeInTheDocument();
    expect(
      screen.getByText('Tasks not yet completed (number of tasks)'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('project-report-time-burndown-empty')).not.toBeInTheDocument();
  });

  it('switches the rendered series when toggled to value', async () => {
    const user = userEvent.setup();
    const { container } = render(<TimeBurndownPanel burndown={burndown} />);

    await user.click(valueButton());

    expect(valueButton()).toHaveAttribute('aria-pressed', 'true');
    expect(countButton()).toHaveAttribute('aria-pressed', 'false');
    // Still exactly one line: the active unit's series replaces the other.
    expect(container.querySelectorAll('.recharts-line')).toHaveLength(1);
    expect(screen.getByText('Remaining task value')).toBeInTheDocument();
    expect(screen.queryByText('Remaining task count')).not.toBeInTheDocument();
    expect(
      screen.getByText('Value of tasks not yet completed (currency)'),
    ).toBeInTheDocument();

    await user.click(countButton());
    expect(screen.getByText('Remaining task count')).toBeInTheDocument();
    expect(screen.queryByText('Remaining task value')).not.toBeInTheDocument();
  });

  it('formats the value unit as currency and the count unit as an integer', async () => {
    const user = userEvent.setup();
    const { container } = render(<TimeBurndownPanel burndown={burndown} />);

    const countTicks = yTicks(container);
    expect(countTicks.length).toBeGreaterThan(0);
    for (const tick of countTicks) {
      expect(tick).toMatch(/^-?[\d,]+$/);
    }

    await user.click(valueButton());

    const valueTicks = yTicks(container);
    expect(valueTicks.length).toBeGreaterThan(0);
    expect(valueTicks).toContain(formatCurrency(0, 'en'));
    for (const tick of valueTicks) {
      expect(tick).toMatch(/^\$[\d,]+\.\d{2}$/);
    }
  });

  it('renders an empty state with no completed tasks', async () => {
    const user = userEvent.setup();
    const { container } = render(<TimeBurndownPanel burndown={emptyBurndown} />);

    const expected = 'There are no completed tasks to chart yet.';
    expect(screen.getByTestId('project-report-time-burndown-empty')).toHaveTextContent(expected);
    expect(screen.getByRole('heading', { name: 'Task burndown' })).toBeInTheDocument();
    expect(container.querySelector('svg.recharts-surface')).not.toBeInTheDocument();

    // Same empty state in the other unit, and the toggle stays usable.
    await user.click(valueButton());
    expect(valueButton()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('project-report-time-burndown-empty')).toHaveTextContent(expected);
    expect(container.querySelector('svg.recharts-surface')).not.toBeInTheDocument();
  });

  it('exposes the toggle as a named group of real buttons operable by keyboard', async () => {
    const user = userEvent.setup();
    render(<TimeBurndownPanel burndown={burndown} />);

    expect(screen.getByRole('group', { name: 'Burndown unit' })).toBeInTheDocument();
    expect(countButton().tagName).toBe('BUTTON');
    expect(valueButton().tagName).toBe('BUTTON');

    await user.tab();
    expect(countButton()).toHaveFocus();
    await user.tab();
    expect(valueButton()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(valueButton()).toHaveAttribute('aria-pressed', 'true');
    await user.tab({ shift: true });
    await user.keyboard(' ');
    expect(countButton()).toHaveAttribute('aria-pressed', 'true');
  });

  it('names the unit in the toggle, legend and axis caption in both modes', async () => {
    const user = userEvent.setup();
    render(<TimeBurndownPanel burndown={burndown} />);

    expect(countButton()).toHaveTextContent('Task count');
    expect(screen.getByText('Remaining task count')).toBeInTheDocument();
    expect(screen.getByText('Tasks not yet completed (number of tasks)')).toBeInTheDocument();

    await user.click(valueButton());

    expect(valueButton()).toHaveTextContent('Task value');
    expect(screen.getByText('Remaining task value')).toBeInTheDocument();
    expect(screen.getByText('Value of tasks not yet completed (currency)')).toBeInTheDocument();
  });
});

describe('reports.project.timeBurndown i18n', () => {
  const flatten = (value: unknown, prefix = ''): string[] => {
    if (typeof value !== 'object' || value === null) return [prefix];
    return Object.entries(value).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    );
  };

  it('has identical keys in en.json and uk.json', () => {
    expect(flatten(uk.reports.project.timeBurndown).sort()).toEqual(
      flatten(en.reports.project.timeBurndown).sort(),
    );
  });

  it('is translated rather than copied for Ukrainian', () => {
    expect(uk.reports.project.timeBurndown.empty).not.toBe(en.reports.project.timeBurndown.empty);
    expect(uk.reports.project.timeBurndown.title).not.toBe(en.reports.project.timeBurndown.title);
    expect(uk.reports.project.timeBurndown.toggle.count).not.toBe(
      en.reports.project.timeBurndown.toggle.count,
    );
  });
});
