import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import * as apiModule from '../../utils/api';
import type {
  CohortStats,
  PortfolioReport as PortfolioReportPayload,
  ProjectBubblePoint,
  ProjectDeviation,
  ProjectReport,
  SizeCohort,
  SpendSlice,
} from '../../types/reports';
import { PortfolioReport } from '../../pages/PortfolioReport';
import { ProjectReportModal } from './ProjectReportModal';

/**
 * T48 / X-6. jsdom has no layout engine, so these tests only assert that the
 * responsive class names are present on the layout containers; whether the
 * result looks right at 1440px and 390px is the maintainer's manual sign-off
 * (D6). No geometry is asserted anywhere in this file.
 */

vi.mock('../../utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/api')>();
  return {
    ...actual,
    apiClient: {
      get: vi.fn(),
    },
  };
});

vi.mock('../../config', () => ({
  default: {
    api: { url: 'http://localhost:4000' },
    reports: { enabled: true },
  },
}));

const get = vi.mocked(apiModule.apiClient.get);

const classesOf = (element: HTMLElement): string[] => Array.from(element.classList);

const expectClasses = (element: HTMLElement, expected: string[]) => {
  const classes = classesOf(element);
  for (const name of expected) {
    expect(classes, `expected class "${name}" on ${element.tagName.toLowerCase()}`).toContain(name);
  }
};

/** The element that gives a Recharts `ResponsiveContainer` its explicit size. */
const chartSizeWrapper = (scope: HTMLElement): HTMLElement => {
  const container = scope.querySelector<HTMLElement>('.recharts-responsive-container');
  const wrapper = container?.parentElement;
  if (!wrapper) {
    throw new Error('No chart wrapper found');
  }
  return wrapper;
};

/** A chart wrapper is sized by an explicit height at every breakpoint, never by content. */
const expectExplicitChartHeight = (wrapper: HTMLElement) => {
  const classes = classesOf(wrapper);
  expect(classes).toContain('w-full');
  expect(classes.some((name) => /^h-\d+$/.test(name))).toBe(true);
  expect(classes.some((name) => /^sm:h-\d+$/.test(name))).toBe(true);
  expect(classes.some((name) => /^lg:h-\d+$/.test(name))).toBe(true);
};

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const deviation: ProjectDeviation = {
  costAbsolute: 0,
  costPercent: 0,
  costPerSqmAbsolute: 0,
  costPerSqmPercent: 0,
  durationAbsolute: 0,
  durationPercent: 0,
  daysPerSqmAbsolute: 0,
  daysPerSqmPercent: 0,
  isOutlier: false,
  outlierMetrics: [],
  suppressed: false,
  suppressionReason: null,
};

const point = (overrides: Partial<ProjectBubblePoint> = {}): ProjectBubblePoint => ({
  projectId: 'p1',
  name: 'Kitchen',
  clientName: 'Ada',
  status: 'completed',
  areaSqm: 40,
  totalActual: 10000,
  durationDays: 30,
  cohort: 'small',
  deviation,
  ...overrides,
});

const cohortStats = (cohort: SizeCohort, overrides: Partial<CohortStats> = {}): CohortStats => ({
  cohort,
  projectCount: 0,
  completedCount: 0,
  durationSampleCount: 0,
  averageTotalCost: null,
  medianTotalCost: null,
  averageCostPerSqm: null,
  averageDurationDays: null,
  averageDaysPerSqm: null,
  outlierFlaggingSuppressed: true,
  suppressionReason: 'insufficient_sample',
  ...overrides,
});

const populatedPortfolio: PortfolioReportPayload = {
  filters: { statuses: ['planning', 'active', 'on_hold', 'completed'], from: '2025-12-01', to: '2026-11-29' },
  kpis: {
    activeProjectCount: 1,
    totalActualCost: 25000,
    averageCostPerSqm: 250,
    onTimeCompletionRate: 100,
  },
  statusSummary: [
    { status: 'active', projectCount: 1, totalValue: 15000 },
    { status: 'completed', projectCount: 1, totalValue: 10000 },
  ],
  projects: [point()],
  projectsWithoutArea: [
    point({ projectId: 'p2', name: 'Bathroom', areaSqm: null, cohort: 'unknown', deviation: null }),
  ],
  cohorts: [
    cohortStats('small', { projectCount: 1, completedCount: 1, averageTotalCost: 10000 }),
    cohortStats('medium'),
    cohortStats('large'),
    cohortStats('unknown', { projectCount: 1 }),
  ],
};

const emptyPortfolio: PortfolioReportPayload = {
  ...populatedPortfolio,
  statusSummary: [],
  projects: [],
  projectsWithoutArea: [],
  cohorts: [],
};

const slice = (key: string, amount: number): SpendSlice => ({
  key,
  label: key,
  amount,
  isUnassigned: false,
  itemsOnly: false,
  category: null,
});

const populatedProject: ProjectReport = {
  header: {
    projectId: 'p1',
    name: 'Kitchen',
    clientName: 'Ada',
    status: 'active',
    startDate: '2026-01-01',
    estimatedEndDate: '2026-06-01',
    actualEndDate: null,
    totalActual: 5000,
    totalEstimated: 10000,
    varianceAbsolute: -5000,
    variancePercent: -50,
    budgetHealth: 'ok',
    realizedToDate: 4000,
    committedTotal: 5000,
  },
  progress: {
    milestoneCountPercent: 50,
    costWeightedPercent: 40,
    milestoneCount: 2,
    completedMilestoneCount: 1,
  },
  milestones: [
    {
      milestoneId: 'm1',
      isUnassigned: false,
      name: 'Demolition',
      orderIndex: 0,
      targetDate: '2026-02-01',
      completedDate: null,
      status: 'in_progress',
      scheduleVarianceDays: null,
      isOverdue: false,
      taskCount: 2,
      completedTaskCount: 1,
      actualCost: 1500,
    },
  ],
  burndown: {
    planned: [
      { date: '2026-01-01', value: 10000 },
      { date: '2026-06-01', value: 0 },
    ],
    actualRemaining: [
      { date: '2026-01-01', value: 10000 },
      { date: '2026-02-01', value: 6000 },
    ],
    remainingTaskCount: [
      { date: '2026-01-01', value: 4 },
      { date: '2026-02-01', value: 2 },
    ],
    remainingTaskValue: [
      { date: '2026-01-01', value: 4000 },
      { date: '2026-02-01', value: 2000 },
    ],
    todayMarker: '2026-02-10',
  },
  spendByMilestone: [slice('m1', 3000), slice('m2', 2000)],
  spendByCategory: [{ ...slice('materials', 1000), itemsOnly: true, category: 'materials' }],
};

const renderPortfolio = (payload: PortfolioReportPayload) => {
  get.mockResolvedValue(payload);
  return render(
    <RouterProvider
      router={createMemoryRouter([{ path: '/reports', element: <PortfolioReport /> }], {
        initialEntries: ['/reports'],
      })}
    />
  );
};

beforeEach(() => {
  get.mockReset();
});

// ---------------------------------------------------------------------------
// Portfolio page
// ---------------------------------------------------------------------------

describe('PortfolioReport responsive layout (T48)', () => {
  it('stacks to one column below lg and uses a column grid from lg up', async () => {
    renderPortfolio(populatedPortfolio);

    const content = await screen.findByTestId('portfolio-report-content');
    expectClasses(content, ['grid', 'grid-cols-1', 'lg:grid-cols-2', 'gap-6']);
  });

  it('gives every panel a lg column span and lets it shrink inside the grid', async () => {
    renderPortfolio(populatedPortfolio);
    await screen.findByTestId('portfolio-report-content');

    for (const testId of [
      'portfolio-report-status-summary',
      'portfolio-report-kpis',
      'portfolio-report-bubble',
      'portfolio-report-cohorts',
      'portfolio-report-outliers',
    ]) {
      expectClasses(screen.getByTestId(testId), ['min-w-0', 'lg:col-span-2']);
    }
  });

  it('gives the empty-state blocks the same grid span as the panels', async () => {
    renderPortfolio(emptyPortfolio);
    await screen.findByTestId('portfolio-report-content');

    expectClasses(screen.getByTestId('portfolio-empty-no-match'), ['min-w-0', 'lg:col-span-2']);
  });

  it('wraps the cohort and outlier tables in explicit horizontal scroll containers', async () => {
    renderPortfolio(populatedPortfolio);
    await screen.findByTestId('portfolio-report-content');

    const cohortScroll = screen.getByTestId('portfolio-cohort-table-scroll');
    expectClasses(cohortScroll, ['overflow-x-auto']);
    expect(cohortScroll).toContainElement(screen.getByTestId('portfolio-cohort-table'));

    const outlierScroll = screen.getByTestId('portfolio-outlier-scroll-small');
    expectClasses(outlierScroll, ['overflow-x-auto']);
    expect(outlierScroll).toContainElement(screen.getByTestId('portfolio-outlier-table-small'));
  });

  it('gives the bubble chart an explicit height at every breakpoint', async () => {
    renderPortfolio(populatedPortfolio);
    await screen.findByTestId('portfolio-report-content');

    expectExplicitChartHeight(screen.getByTestId('bubble-chart-surface'));
  });

  it('stacks the card grids on mobile and widens them at sm and lg', async () => {
    renderPortfolio(populatedPortfolio);
    await screen.findByTestId('portfolio-report-content');

    const statusList = screen.getByTestId('portfolio-status-summary').querySelector('ul');
    const kpiList = screen.getByTestId('portfolio-kpi-row').querySelector('ul');
    const noAreaList = screen.getByTestId('portfolio-bubble-no-area').querySelector('ul');

    for (const list of [statusList, kpiList]) {
      expect(list).not.toBeNull();
      // No bare `grid-cols-N`: a single implicit column below `sm`.
      expect(classesOf(list as HTMLElement).some((name) => /^grid-cols-\d/.test(name))).toBe(false);
      expectClasses(list as HTMLElement, ['grid', 'sm:grid-cols-2', 'lg:grid-cols-4']);
    }
    expectClasses(noAreaList as HTMLElement, ['grid', 'grid-cols-1', 'sm:grid-cols-2', 'lg:grid-cols-3']);
  });

  it('lets the filter bar wrap its controls instead of overflowing', async () => {
    renderPortfolio(populatedPortfolio);
    await screen.findByTestId('portfolio-report-content');

    expectClasses(screen.getByTestId('portfolio-filter-bar'), ['flex', 'flex-col', 'md:flex-row']);
    expectClasses(screen.getByTestId('portfolio-filter-statuses').children[1] as HTMLElement, ['flex-wrap']);
    expectClasses(screen.getByTestId('portfolio-filter-range').children[1] as HTMLElement, ['flex-wrap']);
  });
});

// ---------------------------------------------------------------------------
// Project report modal
// ---------------------------------------------------------------------------

describe('ProjectReportModal responsive layout (T48)', () => {
  const renderModal = async () => {
    get.mockResolvedValue(populatedProject);
    render(<ProjectReportModal projectId="p1" isOpen onClose={vi.fn()} />);
    return screen.findByTestId('project-report-content');
  };

  it('stacks to one column below lg and uses a column grid from lg up', async () => {
    const content = await renderModal();

    expectClasses(content, ['grid', 'grid-cols-1', 'lg:grid-cols-2', 'gap-6']);
  });

  it('spans wide blocks across both columns and pairs only the two spend donuts', async () => {
    await renderModal();

    for (const testId of [
      'project-report-header',
      'project-report-progress',
      'project-report-milestones',
      'project-report-budget-burndown',
      'project-report-time-burndown',
    ]) {
      expectClasses(screen.getByTestId(testId), ['min-w-0', 'lg:col-span-2']);
    }
    for (const testId of ['project-report-spend-by-milestone', 'project-report-spend-by-category']) {
      const block = screen.getByTestId(testId);
      expectClasses(block, ['min-w-0', 'lg:col-span-1']);
      expect(classesOf(block)).not.toContain('lg:col-span-2');
    }
  });

  it('wraps the milestone table in an explicit horizontal scroll container', async () => {
    await renderModal();

    const scroll = screen.getByTestId('project-report-milestone-table-scroll');
    expectClasses(scroll, ['overflow-x-auto']);
    expect(scroll).toContainElement(screen.getByTestId('project-report-milestone-table'));
  });

  it('gives every chart an explicit height at every breakpoint', async () => {
    await renderModal();

    for (const testId of [
      'project-report-budget-burndown',
      'project-report-time-burndown',
      'project-report-spend-by-milestone',
      'project-report-spend-by-category',
    ]) {
      await waitFor(() => {
        expect(screen.getByTestId(testId).querySelector('.recharts-responsive-container')).not.toBeNull();
      });
      expectExplicitChartHeight(chartSizeWrapper(screen.getByTestId(testId)));
    }
  });

  it('keeps the modal body scrolling vertically inside the modal', async () => {
    await renderModal();

    // The shared Modal owns scrolling: the content wrapper scrolls on y within
    // the viewport-capped panel, so the report never needs its own max-height.
    const body = screen.getByTestId('project-report-modal-body');
    const scroller = body.parentElement as HTMLElement;
    expectClasses(scroller, ['flex-1', 'overflow-y-auto']);
    expectClasses(scroller.parentElement as HTMLElement, ['w-full', 'max-w-7xl', 'max-h-[calc(100vh-4rem)]']);
  });

  it('stacks the progress and header figure grids on mobile', async () => {
    await renderModal();

    const progress = screen.getByTestId('project-report-progress').querySelector('.grid');
    expect(progress).not.toBeNull();
    expectClasses(progress as HTMLElement, ['grid-cols-1', 'md:grid-cols-2']);
  });
});

// ---------------------------------------------------------------------------
// Source audit: no fixed pixel widths in report surfaces
// ---------------------------------------------------------------------------

describe('report surfaces: fixed width audit (T48)', () => {
  const here = dirname(fileURLToPath(import.meta.url));

  const listSources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) return listSources(full);
      return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
    });

  const sources = [...listSources(here), join(here, '..', '..', 'pages', 'PortfolioReport.tsx')].map(
    (file) => ({ file, text: readFileSync(file, 'utf8') })
  );

  it('finds the report sources', () => {
    expect(sources.length).toBeGreaterThan(15);
  });

  it('uses no pixel-based arbitrary width or min-width classes', () => {
    const offenders = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/(?:min-|max-)?\bw-\[[^\]]*px\]/g)].map((match) => `${file}: ${match[0]}`)
    );
    expect(offenders).toEqual([]);
  });

  it('allows an arbitrary min-width only as a table floor inside an overflow-x-auto wrapper', () => {
    for (const { file, text } of sources) {
      const floors = [...text.matchAll(/min-w-\[([^\]]+)\]/g)];
      for (const [, value] of floors) {
        expect(value, `${file} floor must be in rem`).toMatch(/^[\d.]+rem$/);
        expect(text, `${file} needs an overflow-x-auto wrapper for its min-width`).toContain('overflow-x-auto');
        expect(text, `${file} min-width belongs on a table`).toMatch(/<table[^>]*min-w-\[/);
      }
    }
  });

  it('sets no inline widths other than percentages', () => {
    const offenders = sources.flatMap(({ file, text }) =>
      text
        .split('\n')
        .filter((line) => /style=\{\{.*\b(?:min|max)?[wW]idth\s*:/.test(line))
        .filter((line) => !/[wW]idth\s*:\s*`\$\{[^}]+\}%`/.test(line))
        .map((line) => `${file}: ${line.trim()}`)
    );
    expect(offenders).toEqual([]);
  });

  it('sizes every chart container from its parent', () => {
    const containers = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/<ResponsiveContainer\b[^>]*>/g)].map((match) => ({ file, tag: match[0] }))
    );
    expect(containers.length).toBeGreaterThanOrEqual(3);
    for (const { file, tag } of containers) {
      expect(tag, file).toContain('width="100%"');
      expect(tag, file).toContain('height="100%"');
    }
  });
});
