import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { SpendByCategoryPanel } from './SpendByCategoryPanel';
import { formatCurrency } from '../../utils/currency';
import type { ReportBudgetCategory, SpendSlice } from '../../types/reports';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';

/** A slice as the backend emits it: label = category key, or custom_category for `other`. */
const categorySlice = (
  category: ReportBudgetCategory,
  amount: number,
  label: string = category
): SpendSlice => ({
  key: label === category ? category : `${category}:${label}`,
  label,
  amount,
  isUnassigned: false,
  itemsOnly: true,
  category,
});

const ALL_CATEGORIES: ReportBudgetCategory[] = [
  'labor',
  'materials',
  'equipment',
  'subcontractors',
  'permits',
  'contingency',
  'other',
];

const arcs = (container: HTMLElement) => [...container.querySelectorAll('.recharts-pie-sector')];
const legendItems = () => screen.queryAllByTestId('donut-legend-item');
const legendText = () => legendItems().map((item) => item.textContent ?? '');

describe('SpendByCategoryPanel', () => {
  it('states that the chart covers budget items only', () => {
    render(<SpendByCategoryPanel spendByCategory={[categorySlice('labor', 100)]} />);

    const caption = screen.getByText(en.reports.project.spendByCategory.caption);
    expect(caption.tagName).toBe('FIGCAPTION');
    expect(caption).toHaveTextContent(/budget items only/i);
    expect(caption).toHaveTextContent(/not task cost/i);
    // The complement of T34's qualifier: it must not claim to cover all actual cost.
    expect(caption).not.toHaveTextContent(/all actual cost/i);
  });

  it('renders one slice per category with its translated label', () => {
    const { container } = render(
      <SpendByCategoryPanel spendByCategory={ALL_CATEGORIES.map((c, i) => categorySlice(c, (i + 1) * 100))} />
    );

    expect(arcs(container)).toHaveLength(7);
    expect(legendItems()).toHaveLength(7);
    ALL_CATEGORIES.forEach((category, index) => {
      const item = legendItems()[index];
      expect(within(item).getByText(en.budgetCategory[category])).toBeInTheDocument();
      // The raw key never leaks into the legend as a label.
      expect(within(item).queryByText(category)).not.toBeInTheDocument();
    });
    // 100 of 2800 in total.
    expect(legendItems()[0]).toHaveTextContent(`${formatCurrency(100, 'en')} (3.6%)`);
  });

  it('uses custom_category as the label for other', () => {
    const { container } = render(
      <SpendByCategoryPanel
        spendByCategory={[
          categorySlice('labor', 300),
          categorySlice('other', 120, 'Skip hire'),
          categorySlice('other', 80, 'Storage'),
        ]}
      />
    );

    expect(arcs(container)).toHaveLength(3);
    const texts = legendText();
    expect(texts[1]).toContain('Skip hire');
    expect(texts[1]).toContain(formatCurrency(120, 'en'));
    expect(texts[2]).toContain('Storage');
    // The custom name replaces the generic label rather than being added to it.
    expect(texts[1]).not.toContain(en.budgetCategory.other);
    expect(texts[2]).not.toContain(en.budgetCategory.other);
  });

  it('falls back to the generic other label when custom_category is null', () => {
    // The backend emits the plain `other` key as the label when custom_category is null/blank.
    render(
      <SpendByCategoryPanel
        spendByCategory={[categorySlice('labor', 300), categorySlice('other', 50)]}
      />
    );

    const item = legendItems()[1];
    expect(within(item).getByText(en.budgetCategory.other)).toBeInTheDocument();
    expect(within(item).queryByText('other')).not.toBeInTheDocument();
  });

  it('falls back to the generic other label when the label is blank', () => {
    render(
      <SpendByCategoryPanel
        spendByCategory={[{ ...categorySlice('other', 50), label: '   ' }]}
      />
    );

    expect(within(legendItems()[0]).getByText(en.budgetCategory.other)).toBeInTheDocument();
  });

  it('renders an empty state with no budget items', () => {
    const { container, rerender } = render(<SpendByCategoryPanel spendByCategory={[]} />);

    expect(screen.getByRole('status')).toHaveTextContent(en.reports.charts.donut.empty);
    expect(container.querySelector('svg.recharts-surface')).not.toBeInTheDocument();
    expect(arcs(container)).toHaveLength(0);
    expect(legendItems()).toHaveLength(0);
    // The qualifier is kept even with nothing to chart.
    expect(screen.getByText(en.reports.project.spendByCategory.caption)).toBeInTheDocument();

    rerender(<SpendByCategoryPanel spendByCategory={[categorySlice('labor', 0)]} />);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(arcs(container)).toHaveLength(0);
  });

  it('renders the title and subtitle', () => {
    render(<SpendByCategoryPanel spendByCategory={[categorySlice('labor', 100)]} />);

    expect(screen.getByRole('heading', { name: 'Spend by budget category' })).toBeInTheDocument();
    expect(screen.getByText(en.reports.project.spendByCategory.subtitle)).toBeInTheDocument();
  });

  it('has the same spendByCategory keys in en.json and uk.json', () => {
    const enBlock = en.reports.project.spendByCategory;
    const ukBlock = uk.reports.project.spendByCategory;

    expect(Object.keys(ukBlock).sort()).toEqual(Object.keys(enBlock).sort());
    Object.entries(ukBlock).forEach(([key, value]) => {
      expect(value.trim().length).toBeGreaterThan(0);
      expect(value).not.toEqual(enBlock[key as keyof typeof enBlock]);
    });
  });
});
