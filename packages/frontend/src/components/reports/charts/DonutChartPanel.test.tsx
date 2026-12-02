import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { DonutChartPanel, getSliceColor } from './DonutChartPanel';
import { formatCurrency } from '../../../utils/currency';
import type { SpendSlice } from '../../../types/reports';

const slice = (overrides: Partial<SpendSlice> & Pick<SpendSlice, 'key' | 'label' | 'amount'>): SpendSlice => ({
  isUnassigned: false,
  itemsOnly: false,
  category: null,
  ...overrides,
});

const milestoneSlices: SpendSlice[] = [
  slice({ key: 'm-1', label: 'Demolition', amount: 300 }),
  slice({ key: 'm-2', label: 'Plumbing', amount: 100 }),
  slice({ key: 'unassigned', label: 'Unassigned', amount: 100, isUnassigned: true }),
];

const categorySlices: SpendSlice[] = [
  slice({ key: 'labor', label: 'Labor', amount: 600, itemsOnly: true, category: 'labor' }),
  slice({ key: 'materials', label: 'Materials', amount: 400, itemsOnly: true, category: 'materials' }),
];

const CAPTION = 'Budget items only';

const arcs = (container: HTMLElement) => [...container.querySelectorAll('.recharts-pie-sector')];
const legendItems = () => screen.getAllByTestId('donut-legend-item');

describe('DonutChartPanel', () => {
  it('renders one slice per non-zero entry', () => {
    const { container } = render(
      <DonutChartPanel
        caption={CAPTION}
        slices={[...milestoneSlices, slice({ key: 'm-3', label: 'Painting', amount: 0 })]}
      />,
    );

    expect(container.querySelector('svg.recharts-surface')).toBeInTheDocument();
    // Three non-zero entries, so three arcs; the zero-amount Painting gets none.
    expect(arcs(container)).toHaveLength(3);
    arcs(container).forEach((arc) => expect(arc.querySelector('path.recharts-sector')).toBeInTheDocument());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    // Legend: one entry per drawn slice, with its amount and share (300/500 = 60%).
    expect(legendItems()).toHaveLength(3);
    expect(screen.queryByText('Painting')).not.toBeInTheDocument();
    const demolition = legendItems()[0];
    expect(within(demolition).getByText('Demolition')).toBeInTheDocument();
    expect(demolition).toHaveTextContent(`${formatCurrency(300, 'en')} (60%)`);
  });

  it('draws arcs with the fill color of their slice', () => {
    const { container } = render(<DonutChartPanel caption={CAPTION} slices={categorySlices} />);

    const fills = arcs(container).map((arc) => arc.querySelector('path')?.getAttribute('fill'));
    expect(fills).toEqual([getSliceColor(categorySlices[0]), getSliceColor(categorySlices[1])]);
    expect(fills[0]).not.toEqual(fills[1]);
  });

  it('renders percentage labels for the drawn slices', () => {
    const { container } = render(<DonutChartPanel caption={CAPTION} slices={categorySlices} />);

    const labels = [...container.querySelectorAll('.recharts-pie-label-text')].map((node) => node.textContent);
    expect(labels).toEqual(['60%', '40%']);
  });

  it('keeps a zero-value slice in the legend when flagged', () => {
    const slices = [
      slice({ key: 'm-1', label: 'Demolition', amount: 300 }),
      slice({ key: 'unassigned', label: 'Unassigned', amount: 0, isUnassigned: true }),
      slice({ key: 'm-2', label: 'Empty milestone', amount: 0 }),
    ];
    const { container } = render(<DonutChartPanel caption={CAPTION} slices={slices} />);

    // Only the non-zero slice has an arc...
    expect(arcs(container)).toHaveLength(1);
    // ...but the flagged zero slice stays listed, with its zero amount and share.
    expect(legendItems()).toHaveLength(2);
    const unassigned = legendItems()[1];
    expect(within(unassigned).getByText('Unassigned')).toBeInTheDocument();
    expect(unassigned).toHaveTextContent(`${formatCurrency(0, 'en')} (0%)`);
    // An unflagged zero slice is dropped from the legend as well.
    expect(screen.queryByText('Empty milestone')).not.toBeInTheDocument();
  });

  it('renders the required caption', () => {
    const { rerender } = render(<DonutChartPanel caption={CAPTION} slices={categorySlices} />);

    expect(screen.getByText(CAPTION).tagName).toBe('FIGCAPTION');
    expect(screen.getByRole('figure')).toContainElement(screen.getByText(CAPTION));

    // The qualifier must survive the empty state too.
    rerender(<DonutChartPanel caption={CAPTION} slices={[]} />);
    expect(screen.getByText(CAPTION)).toBeInTheDocument();
  });

  it('makes omitting the caption a compile error', () => {
    // The build's `tsc` excludes test files, so run `tsc` with this file
    // included to enforce it: it reports an unused expect-error directive if
    // `caption` ever becomes optional.
    // @ts-expect-error caption is required
    const element = <DonutChartPanel slices={categorySlices} />;
    expect(element.props.caption).toBeUndefined();
  });

  it('renders an empty state when every slice is zero', () => {
    const { container } = render(
      <DonutChartPanel
        caption={CAPTION}
        slices={[
          slice({ key: 'm-1', label: 'Demolition', amount: 0 }),
          slice({ key: 'unassigned', label: 'Unassigned', amount: 0, isUnassigned: true }),
        ]}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('No spend to chart yet.');
    expect(container.querySelector('svg.recharts-surface')).not.toBeInTheDocument();
    expect(arcs(container)).toHaveLength(0);
    expect(screen.queryAllByTestId('donut-legend-item')).toHaveLength(0);
  });

  it('renders an empty state when there are no slices at all', () => {
    const { container } = render(<DonutChartPanel caption={CAPTION} slices={[]} />);

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(container.querySelector('svg.recharts-surface')).not.toBeInTheDocument();
  });

  it('renders the title and subtitle', () => {
    render(<DonutChartPanel caption={CAPTION} slices={categorySlices} title="Spend by category" subtitle="Items" />);

    expect(screen.getByRole('heading', { name: 'Spend by category' })).toBeInTheDocument();
    expect(screen.getByText('Items')).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Spend by category' })).toBeInTheDocument();
  });

  it('formats legend amounts with the supplied formatter', () => {
    render(
      <DonutChartPanel caption={CAPTION} slices={categorySlices} formatValue={(value) => `${value} pts`} />,
    );

    expect(legendItems()[0]).toHaveTextContent('600 pts (60%)');
  });

  describe('getSliceColor', () => {
    it('gives different categories different colors', () => {
      expect(getSliceColor(categorySlices[0])).not.toBe(getSliceColor(categorySlices[1]));
    });

    it('gives every budget category a distinct color', () => {
      const categories = ['labor', 'materials', 'equipment', 'subcontractors', 'permits', 'contingency', 'other'] as const;
      const colors = categories.map((category) =>
        getSliceColor({ key: category, category, isUnassigned: false }),
      );

      expect(new Set(colors).size).toBe(categories.length);
    });

    it('derives a milestone color from its key, not its position', () => {
      const a = getSliceColor({ key: 'milestone-a', category: null, isUnassigned: false });

      expect(getSliceColor({ key: 'milestone-a', category: null, isUnassigned: false })).toBe(a);
      expect(a).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('uses a fixed neutral color for the Unassigned slice', () => {
      const unassigned = getSliceColor({ key: 'unassigned', category: null, isUnassigned: true });

      expect(unassigned).toBe(getSliceColor({ key: 'anything', category: null, isUnassigned: true }));
    });

    it('is stable between renders of the panel', () => {
      const first = render(<DonutChartPanel caption={CAPTION} slices={categorySlices} />);
      const before = arcs(first.container).map((arc) => arc.querySelector('path')?.getAttribute('fill'));
      first.unmount();
      const second = render(<DonutChartPanel caption={CAPTION} slices={[...categorySlices].reverse()} />);
      const after = arcs(second.container).map((arc) => arc.querySelector('path')?.getAttribute('fill'));

      expect(after).toEqual([...before].reverse());
    });
  });
});
