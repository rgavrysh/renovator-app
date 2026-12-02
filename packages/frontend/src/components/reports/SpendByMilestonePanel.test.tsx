import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { SpendByMilestonePanel } from './SpendByMilestonePanel';
import { formatCurrency } from '../../utils/currency';
import type { SpendSlice } from '../../types/reports';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';

const slice = (
  overrides: Partial<SpendSlice> & Pick<SpendSlice, 'key' | 'label' | 'amount'>
): SpendSlice => ({
  isUnassigned: false,
  itemsOnly: false,
  category: null,
  ...overrides,
});

const unassigned = (amount: number): SpendSlice =>
  slice({ key: 'unassigned', label: 'Unassigned', amount, isUnassigned: true });

const arcs = (container: HTMLElement) => [...container.querySelectorAll('.recharts-pie-sector')];
const legendItems = () => screen.queryAllByTestId('donut-legend-item');

describe('SpendByMilestonePanel', () => {
  it('renders a slice per milestone including Unassigned', () => {
    const { container } = render(
      <SpendByMilestonePanel
        spendByMilestone={[
          slice({ key: 'm-1', label: 'Demolition', amount: 300 }),
          slice({ key: 'm-2', label: 'Plumbing', amount: 100 }),
          unassigned(100),
        ]}
      />
    );

    expect(arcs(container)).toHaveLength(3);
    expect(legendItems()).toHaveLength(3);
    const unassignedItem = legendItems()[2];
    expect(within(unassignedItem).getByText('Unassigned')).toBeInTheDocument();
    // 100 of 500 in total: Unassigned is part of the total, not excluded from it (D5).
    expect(unassignedItem).toHaveTextContent(`${formatCurrency(100, 'en')} (20%)`);
    expect(legendItems()[0]).toHaveTextContent(`${formatCurrency(300, 'en')} (60%)`);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('renders the Unassigned slice even when it is the only one', () => {
    const { container } = render(
      <SpendByMilestonePanel spendByMilestone={[unassigned(750)]} />
    );

    expect(arcs(container)).toHaveLength(1);
    expect(legendItems()).toHaveLength(1);
    expect(legendItems()[0]).toHaveTextContent('Unassigned');
    expect(legendItems()[0]).toHaveTextContent(`${formatCurrency(750, 'en')} (100%)`);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps a zero-value Unassigned slice in the legend without an arc', () => {
    const { container } = render(
      <SpendByMilestonePanel
        spendByMilestone={[slice({ key: 'm-1', label: 'Demolition', amount: 300 }), unassigned(0)]}
      />
    );

    expect(arcs(container)).toHaveLength(1);
    expect(legendItems()).toHaveLength(2);
    expect(legendItems()[1]).toHaveTextContent(`Unassigned${formatCurrency(0, 'en')} (0%)`);
  });

  it('renders an empty state with no actual cost', () => {
    const { container, rerender } = render(<SpendByMilestonePanel spendByMilestone={[]} />);

    expect(screen.getByRole('status')).toHaveTextContent(en.reports.charts.donut.empty);
    expect(container.querySelector('svg.recharts-surface')).not.toBeInTheDocument();
    expect(arcs(container)).toHaveLength(0);

    // Every slice zero (including the always-present zero Unassigned): still empty,
    // with no chart and no legend, and the caption is kept.
    rerender(
      <SpendByMilestonePanel
        spendByMilestone={[slice({ key: 'm-1', label: 'Demolition', amount: 0 }), unassigned(0)]}
      />
    );
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(container.querySelector('svg.recharts-surface')).not.toBeInTheDocument();
    expect(legendItems()).toHaveLength(0);
    expect(screen.getByText(en.reports.project.spendByMilestone.caption)).toBeInTheDocument();
  });

  it('states that the chart covers all actual cost, tasks plus budget items', () => {
    render(<SpendByMilestonePanel spendByMilestone={[unassigned(100)]} />);

    const caption = screen.getByText(en.reports.project.spendByMilestone.caption);
    expect(caption.tagName).toBe('FIGCAPTION');
    expect(caption).toHaveTextContent(/all actual cost/i);
    expect(caption).toHaveTextContent(/tasks plus budget items/i);
    // The complement of T35's qualifier: it must not claim budget items only.
    expect(caption).not.toHaveTextContent(/budget items only/i);
  });

  it('renders the title and subtitle', () => {
    render(<SpendByMilestonePanel spendByMilestone={[unassigned(100)]} />);

    expect(screen.getByRole('heading', { name: 'Spend by milestone' })).toBeInTheDocument();
    expect(screen.getByText(en.reports.project.spendByMilestone.subtitle)).toBeInTheDocument();
  });

  it('has the same spendByMilestone keys in en.json and uk.json', () => {
    const enBlock = en.reports.project.spendByMilestone;
    const ukBlock = uk.reports.project.spendByMilestone;

    expect(Object.keys(ukBlock).sort()).toEqual(Object.keys(enBlock).sort());
    Object.entries(ukBlock).forEach(([key, value]) => {
      expect(value.trim().length).toBeGreaterThan(0);
      expect(value).not.toEqual(enBlock[key as keyof typeof enBlock]);
    });
  });
});
