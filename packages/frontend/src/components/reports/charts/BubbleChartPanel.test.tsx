import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BubbleChartPanel } from './BubbleChartPanel';
import { formatCurrency } from '../../../utils/currency';
import { getProjectStatusChartColor } from '../../../utils/statusColors';
import type { ProjectBubblePoint } from '../../../types/reports';

const point = (overrides: Partial<ProjectBubblePoint> & Pick<ProjectBubblePoint, 'projectId' | 'name'>): ProjectBubblePoint => ({
  clientName: null,
  status: 'active',
  areaSqm: 50,
  totalActual: 10000,
  durationDays: null,
  cohort: 'medium',
  deviation: null,
  ...overrides,
});

const small = point({
  projectId: 'p-small',
  name: 'Studio refresh',
  clientName: 'Ada Lovelace',
  status: 'completed',
  areaSqm: 32,
  totalActual: 12000,
  durationDays: 21,
  cohort: 'small',
});
const medium = point({
  projectId: 'p-medium',
  name: 'Kitchen remodel',
  clientName: 'Grace Hopper',
  status: 'active',
  areaSqm: 64,
  totalActual: 48000,
  durationDays: 90,
});
const large = point({
  projectId: 'p-large',
  name: 'Whole-house renovation',
  clientName: null,
  status: 'planning',
  areaSqm: 180,
  totalActual: 250000,
  durationDays: 1,
  cohort: 'large',
});

// Deliberately NOT in area order, to prove the panel sorts for keyboard traversal.
const points = [large, small, medium];

const bubbles = (container: HTMLElement) => [...container.querySelectorAll('.recharts-scatter-symbol')];

describe('BubbleChartPanel', () => {
  it('renders one bubble per point', () => {
    const { container } = render(<BubbleChartPanel points={points} onSelect={vi.fn()} />);

    expect(container.querySelector('svg.recharts-surface')).toBeInTheDocument();
    expect(bubbles(container)).toHaveLength(3);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('colors each bubble by project status using the shared status colors', () => {
    const { container } = render(<BubbleChartPanel points={points} onSelect={vi.fn()} />);

    // Rendered in ascending area order: small (completed), medium (active), large (planning).
    const fills = bubbles(container).map((node) => node.querySelector('path')?.getAttribute('fill'));
    expect(fills).toEqual([
      getProjectStatusChartColor('completed'),
      getProjectStatusChartColor('active'),
      getProjectStatusChartColor('planning'),
    ]);
    expect(new Set(fills).size).toBe(3);

    // Legend lists each status present, with the same translated names as elsewhere.
    const legend = screen.getAllByTestId('bubble-legend-item').map((item) => item.textContent);
    expect(legend).toEqual(expect.arrayContaining(['Completed', 'Active', 'Planning']));
    expect(legend).toHaveLength(3);
  });

  it('sizes bubbles by total actual cost', () => {
    const { container } = render(<BubbleChartPanel points={points} onSelect={vi.fn()} />);

    // jsdom has no layout, so read the symbol geometry: a larger cost draws a larger path.
    const radii = bubbles(container).map((node) => {
      const d = node.querySelector('path')?.getAttribute('d') ?? '';
      // Symbol paths start with "M-r,0A..." style arcs; the first coordinate magnitude is the radius.
      const match = /^M\s*(-?\d+(?:\.\d+)?)/.exec(d);
      return match ? Math.abs(Number(match[1])) : 0;
    });
    expect(radii[0]).toBeLessThan(radii[1]);
    expect(radii[1]).toBeLessThan(radii[2]);
  });

  it('calls onSelect with the project id on click', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { container } = render(<BubbleChartPanel points={points} onSelect={onSelect} />);

    // Second bubble in area order is the 64 sq.m. kitchen remodel.
    await user.click(bubbles(container)[1]);

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('p-medium');
  });

  it('shows name, client, area, cost, and duration in the tooltip', async () => {
    const user = userEvent.setup();
    const { container } = render(<BubbleChartPanel points={points} onSelect={vi.fn()} />);

    await user.hover(bubbles(container)[1]);

    const tooltip = await screen.findByTestId('bubble-tooltip');
    expect(within(tooltip).getByText('Kitchen remodel')).toBeInTheDocument();
    expect(tooltip).toHaveTextContent('Grace Hopper');
    expect(tooltip).toHaveTextContent('64 sq.m.');
    expect(tooltip).toHaveTextContent(formatCurrency(48000, 'en'));
    expect(tooltip).toHaveTextContent('90 days');
    expect(tooltip).toHaveTextContent('Active');
  });

  it('shows placeholders in the tooltip for a missing client and singular duration', async () => {
    const user = userEvent.setup();
    const { container } = render(<BubbleChartPanel points={points} onSelect={vi.fn()} />);

    await user.hover(bubbles(container)[2]);

    const tooltip = await screen.findByTestId('bubble-tooltip');
    expect(tooltip).toHaveTextContent('Whole-house renovation');
    expect(tooltip).toHaveTextContent('No client');
    expect(tooltip).toHaveTextContent('1 day');
    expect(tooltip).not.toHaveTextContent('1 days');
  });

  it('shows an unavailable duration when the project has none', async () => {
    const user = userEvent.setup();
    const noDuration = point({ projectId: 'p-open', name: 'Open project', durationDays: null });
    const { container } = render(<BubbleChartPanel points={[noDuration]} onSelect={vi.fn()} />);

    await user.hover(bubbles(container)[0]);

    const tooltip = await screen.findByTestId('bubble-tooltip');
    expect(tooltip).toHaveTextContent('Not available');
  });

  it('renders an empty state with no points', () => {
    const { container } = render(<BubbleChartPanel points={[]} onSelect={vi.fn()} />);

    expect(screen.getByRole('status')).toHaveTextContent('No projects with an area to chart yet.');
    expect(container.querySelector('svg.recharts-surface')).not.toBeInTheDocument();
    expect(bubbles(container)).toHaveLength(0);
  });

  it('does not draw points that have no area', () => {
    const noArea = point({ projectId: 'p-none', name: 'No area', areaSqm: null, cohort: 'unknown' });
    const { container } = render(<BubbleChartPanel points={[noArea, medium]} onSelect={vi.fn()} />);

    expect(bubbles(container)).toHaveLength(1);
  });

  it('renders the empty state when every point lacks an area', () => {
    const noArea = point({ projectId: 'p-none', name: 'No area', areaSqm: null, cohort: 'unknown' });
    render(<BubbleChartPanel points={[noArea]} onSelect={vi.fn()} />);

    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders the title and subtitle when supplied', () => {
    render(<BubbleChartPanel points={points} onSelect={vi.fn()} title="Size vs cost" subtitle="All projects" />);

    expect(screen.getByText('Size vs cost')).toBeInTheDocument();
    expect(screen.getByText('All projects')).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Size vs cost' })).toBeInTheDocument();
  });

  describe('keyboard access', () => {
    it('keeps the Recharts accessibility layer active (focusable application surface)', () => {
      const { container } = render(<BubbleChartPanel points={points} onSelect={vi.fn()} />);

      const surface = container.querySelector('svg.recharts-surface');
      expect(surface).toHaveAttribute('role', 'application');
      expect(surface).toHaveAttribute('tabindex', '0');
    });

    it('moves between bubbles with the arrow keys and selects the focused one with Enter', async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      const { container } = render(<BubbleChartPanel points={points} onSelect={onSelect} />);
      const surface = container.querySelector('svg.recharts-surface') as SVGElement;

      await user.tab();
      expect(surface).toHaveFocus();

      // Focus activates the first bubble in area order (the 32 sq.m. studio).
      await waitFor(() => expect(screen.getByTestId('bubble-tooltip')).toHaveTextContent('Studio refresh'));

      await user.keyboard('{ArrowRight}');
      await waitFor(() => expect(screen.getByTestId('bubble-tooltip')).toHaveTextContent('Kitchen remodel'));

      await user.keyboard('{Enter}');
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledWith('p-medium');
    });

    it('selects the focused bubble with Space', async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      render(<BubbleChartPanel points={points} onSelect={onSelect} />);

      await user.tab();
      await user.keyboard('{ArrowRight}{ArrowRight}');
      await waitFor(() => expect(screen.getByTestId('bubble-tooltip')).toHaveTextContent('Whole-house renovation'));

      await user.keyboard(' ');
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledWith('p-large');
    });

    it('does not select anything on other keys', async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      render(<BubbleChartPanel points={points} onSelect={onSelect} />);

      await user.tab();
      await waitFor(() => expect(screen.getByTestId('bubble-tooltip')).toBeInTheDocument());
      await user.keyboard('{ArrowRight}a{Escape}');

      expect(onSelect).not.toHaveBeenCalled();
    });
  });
});
