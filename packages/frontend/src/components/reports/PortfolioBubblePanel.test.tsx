import { describe, expect, it } from 'vitest';
import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';
import type { ProjectBubblePoint } from '../../types/reports';
import { PortfolioBubblePanel } from './PortfolioBubblePanel';

const point = (
  overrides: Partial<ProjectBubblePoint> & Pick<ProjectBubblePoint, 'projectId' | 'name'>
): ProjectBubblePoint => ({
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
  status: 'completed',
  areaSqm: 32,
  totalActual: 12000,
  cohort: 'small',
});
const medium = point({
  projectId: 'p-medium',
  name: 'Kitchen remodel',
  areaSqm: 64,
  totalActual: 48000,
});

const noAreaA = point({
  projectId: 'na-1',
  name: 'Loft conversion',
  clientName: 'Ada Lovelace',
  status: 'planning',
  areaSqm: null,
  cohort: 'unknown',
  totalActual: 5000.5,
});
const noAreaB = point({
  projectId: 'na-2',
  name: 'Garage fit-out',
  areaSqm: null,
  cohort: 'unknown',
  totalActual: 0,
});

/** Renders the project route as plain text so a navigation is observable. */
const ProjectRouteProbe: React.FC = () => {
  const location = useLocation();
  return <output data-testid="project-route">{location.pathname}</output>;
};

const renderPanel = (projects: ProjectBubblePoint[], projectsWithoutArea: ProjectBubblePoint[] = []) =>
  render(
    <MemoryRouter initialEntries={['/reports']}>
      <Routes>
        <Route
          path="/reports"
          element={<PortfolioBubblePanel projects={projects} projectsWithoutArea={projectsWithoutArea} />}
        />
        <Route path="/projects/:id" element={<ProjectRouteProbe />} />
      </Routes>
    </MemoryRouter>
  );

const bubbles = (container: HTMLElement) => [...container.querySelectorAll('.recharts-scatter-symbol')];

describe('PortfolioBubblePanel', () => {
  it('navigates to the project on bubble click', async () => {
    const user = userEvent.setup();
    const { container } = renderPanel([medium, small]);

    // Area order: the 32 sq.m. studio first, then the 64 sq.m. kitchen.
    await user.click(bubbles(container)[1]);

    expect(await screen.findByTestId('project-route')).toHaveTextContent('/projects/p-medium');
    expect(screen.queryByTestId('portfolio-bubble-panel')).not.toBeInTheDocument();
  });

  it('navigates to the focused project with Enter from the keyboard', async () => {
    const user = userEvent.setup();
    renderPanel([medium, small]);

    await user.tab();
    await waitFor(() => expect(screen.getByTestId('bubble-tooltip')).toHaveTextContent('Studio refresh'));
    await user.keyboard('{ArrowRight}');
    await waitFor(() => expect(screen.getByTestId('bubble-tooltip')).toHaveTextContent('Kitchen remodel'));
    await user.keyboard('{Enter}');

    expect(await screen.findByTestId('project-route')).toHaveTextContent('/projects/p-medium');
  });

  it('lists area-less projects beneath the chart', () => {
    const { container } = renderPanel([medium], [noAreaA, noAreaB]);

    const list = within(screen.getByTestId('portfolio-bubble-no-area'));
    expect(list.getByRole('heading', { name: '2 projects have no area recorded' })).toBeInTheDocument();
    expect(list.getByText(/add its area/i)).toBeInTheDocument();

    const first = within(screen.getByTestId('portfolio-bubble-no-area-item-na-1'));
    expect(first.getByText('Loft conversion')).toBeInTheDocument();
    expect(first.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(first.getByText('Planning')).toBeInTheDocument();
    expect(first.getByText('$5,000.50')).toBeInTheDocument();

    const second = within(screen.getByTestId('portfolio-bubble-no-area-item-na-2'));
    expect(second.getByText('Garage fit-out')).toBeInTheDocument();
    expect(second.getByText('No client')).toBeInTheDocument();

    // Beneath the chart, and never plotted as a bubble.
    const chart = screen.getByTestId('bubble-chart-panel');
    const noArea = screen.getByTestId('portfolio-bubble-no-area');
    expect(chart.compareDocumentPosition(noArea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bubbles(container)).toHaveLength(1);
  });

  it('uses the singular count for one area-less project', () => {
    renderPanel([medium], [noAreaA]);

    expect(screen.getByRole('heading', { name: '1 project has no area recorded' })).toBeInTheDocument();
  });

  it('links each area-less project to its project page', async () => {
    const user = userEvent.setup();
    renderPanel([medium], [noAreaA, noAreaB]);

    expect(screen.getByRole('link', { name: 'Loft conversion' })).toHaveAttribute('href', '/projects/na-1');
    expect(screen.getByRole('link', { name: 'Garage fit-out' })).toHaveAttribute('href', '/projects/na-2');

    await user.click(screen.getByRole('link', { name: 'Garage fit-out' }));
    expect(await screen.findByTestId('project-route')).toHaveTextContent('/projects/na-2');
  });

  it('omits the area-less list when every project has an area', () => {
    renderPanel([medium, small], []);

    expect(screen.queryByTestId('portfolio-bubble-no-area')).not.toBeInTheDocument();
  });

  it('renders an empty state when no project has an area', () => {
    const { container } = renderPanel([], []);

    expect(screen.getByRole('status')).toHaveTextContent('No projects with an area to chart yet.');
    expect(bubbles(container)).toHaveLength(0);
    expect(screen.queryByTestId('portfolio-bubble-no-area')).not.toBeInTheDocument();
  });

  it('still lists area-less projects beside the chart empty state', () => {
    const { container } = renderPanel([], [noAreaA]);

    expect(screen.getByRole('status')).toHaveTextContent('No projects with an area to chart yet.');
    expect(bubbles(container)).toHaveLength(0);
    expect(screen.getByRole('link', { name: 'Loft conversion' })).toHaveAttribute('href', '/projects/na-1');
  });

  const flatten = (value: unknown, prefix = ''): string[] => {
    if (typeof value !== 'object' || value === null) {
      return [prefix];
    }
    return Object.entries(value).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key)
    );
  };

  it('has uk.json keys for every en.json bubble key (plural forms differ by language)', () => {
    const base = (keys: string[]) =>
      [...new Set(keys.map((key) => key.replace(/_(zero|one|two|few|many|other)$/, '')))].sort();

    expect(base(flatten(uk.reports.portfolio.bubble))).toEqual(
      base(flatten(en.reports.portfolio.bubble))
    );
    for (const key of ['withoutAreaTitle_one', 'withoutAreaTitle_few', 'withoutAreaTitle_many', 'withoutAreaTitle_other']) {
      expect(uk.reports.portfolio.bubble).toHaveProperty(key);
    }
  });
});
