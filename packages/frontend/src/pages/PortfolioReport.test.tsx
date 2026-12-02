import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  createMemoryRouter,
  MemoryRouter,
  Route,
  RouterProvider,
  Routes,
  useLocation,
} from 'react-router-dom';
import type { RouteObject } from 'react-router-dom';
import * as apiModule from '../utils/api';
import en from '../i18n/locales/en.json';
import uk from '../i18n/locales/uk.json';
import type {
  CohortStats,
  PortfolioReport as PortfolioReportPayload,
  ProjectBubblePoint,
  ReportProjectStatus,
  SizeCohort,
} from '../types/reports';
import { PortfolioReport } from './PortfolioReport';

vi.mock('../utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/api')>();
  return {
    ...actual,
    apiClient: {
      get: vi.fn(),
    },
  };
});

// Mutable so individual tests can flip the reports flag; defaults to on here
// because the page only exists while the flag is on.
const reportsConfig = vi.hoisted(() => ({ enabled: true }));

vi.mock('../config', () => ({
  default: {
    api: {
      url: 'http://localhost:4000',
    },
    reports: reportsConfig,
  },
}));

const get = vi.mocked(apiModule.apiClient.get);

const PANEL_TEST_IDS = [
  'portfolio-report-filters',
  'portfolio-report-status-summary',
  'portfolio-report-kpis',
  'portfolio-report-bubble',
  'portfolio-report-cohorts',
  'portfolio-report-outliers',
];

/**
 * The shell tests only need the panels' inputs to exist: the page renders the
 * (empty) status summary from `statusSummary` (T41) and the KPI row from `kpis`
 * (T42); the marker is otherwise opaque.
 */
const fakeReport = {
  marker: 'portfolio',
  statusSummary: [],
  projects: [],
  projectsWithoutArea: [],
  cohorts: [],
  kpis: {
    activeProjectCount: 0,
    totalActualCost: 0,
    averageCostPerSqm: null,
    onTimeCompletionRate: null,
  },
} as unknown as PortfolioReportPayload;

const renderAt = (entry: string) => {
  const routes: RouteObject[] = [{ path: '/reports', element: <PortfolioReport /> }];
  return render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [entry] })} />);
};

const portfolioRequests = () =>
  get.mock.calls.map(([endpoint]) => endpoint).filter((endpoint) => endpoint.startsWith('/api/reports/portfolio'));

describe('PortfolioReport', () => {
  beforeEach(() => {
    get.mockReset();
    reportsConfig.enabled = true;
  });

  it('renders the portfolio page at /reports', async () => {
    get.mockResolvedValue(fakeReport);
    renderAt('/reports');

    expect(screen.getByRole('heading', { level: 1, name: 'Portfolio report' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('portfolio-report-content')).toBeInTheDocument();
    });
  });

  it('shows a loading state then the shell', async () => {
    let resolveReport!: (report: PortfolioReportPayload) => void;
    get.mockReturnValue(
      new Promise<PortfolioReportPayload>((resolve) => {
        resolveReport = resolve;
      })
    );
    renderAt('/reports');

    expect(screen.getByTestId('portfolio-report-loading')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Loading portfolio report…');
    expect(screen.queryByTestId('portfolio-report-content')).not.toBeInTheDocument();

    resolveReport(fakeReport);

    await waitFor(() => {
      expect(screen.getByTestId('portfolio-report-content')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('portfolio-report-loading')).not.toBeInTheDocument();
    for (const testId of PANEL_TEST_IDS) {
      expect(screen.getByTestId(testId)).toBeInTheDocument();
    }
  });

  it('keeps the filter bar slot mounted while the report loads', () => {
    get.mockReturnValue(new Promise(() => {}));
    renderAt('/reports');

    expect(screen.getByTestId('portfolio-report-loading')).toBeInTheDocument();
    expect(screen.getByTestId('portfolio-report-filters')).toBeInTheDocument();
  });

  it('shows an error alert with a retry action when the report fails to load', async () => {
    get.mockRejectedValueOnce(new Error('boom'));
    get.mockResolvedValueOnce(fakeReport);
    renderAt('/reports');

    const alert = await screen.findByTestId('portfolio-report-error');
    expect(alert).toHaveTextContent("Couldn't load the portfolio report");
    expect(screen.queryByTestId('portfolio-report-content')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(screen.getByTestId('portfolio-report-content')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('portfolio-report-error')).not.toBeInTheDocument();
  });

  it('requests the portfolio endpoint with the URL filters and no owner parameter', async () => {
    get.mockResolvedValue(fakeReport);
    renderAt('/reports?status=active,completed&from=2026-01-01&to=2026-06-30');

    await waitFor(() => {
      expect(screen.getByTestId('portfolio-report-content')).toBeInTheDocument();
    });
    expect(portfolioRequests()).toEqual([
      '/api/reports/portfolio?status=active,completed&from=2026-01-01&to=2026-06-30',
    ]);
    expect(portfolioRequests()[0]).not.toMatch(/owner/i);
  });
});

/** Exposes the router's current search string so tests can assert URL writes. */
const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <output data-testid="location-search">{location.search}</output>;
};

// A data router's navigate builds a fetch Request, which jsdom's AbortSignal
// cannot satisfy; a plain MemoryRouter exercises the same URL writes.
const renderWithLocation = (entry: string) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route
          path="/reports"
          element={
            <>
              <PortfolioReport />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  );

const searchParams = () =>
  new URLSearchParams(screen.getByTestId('location-search').textContent ?? '');

describe('PortfolioReport filter controls', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue(fakeReport);
    reportsConfig.enabled = true;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows a trailing 12 month range on first load', async () => {
    // Only Date is faked so promises and the debounce timer keep working.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
    renderWithLocation('/reports');

    const filters = within(screen.getByTestId('portfolio-report-filters'));
    expect((filters.getByLabelText('From') as HTMLInputElement).value).toBe('2025-06-15');
    expect((filters.getByLabelText('To') as HTMLInputElement).value).toBe('2026-06-15');
    await screen.findByTestId('portfolio-report-content');
  });

  it('excludes archived by default and shows that it is excluded', async () => {
    renderWithLocation('/reports');
    await screen.findByTestId('portfolio-report-content');

    const filters = within(screen.getByTestId('portfolio-report-filters'));
    expect(filters.getByRole('checkbox', { name: 'Archived' })).not.toBeChecked();
    expect(filters.getByText('Excluded by default')).toBeInTheDocument();
  });

  it('reflects selected statuses in the URL', async () => {
    renderWithLocation('/reports');
    const filters = within(screen.getByTestId('portfolio-report-filters'));

    await userEvent.click(filters.getByRole('checkbox', { name: 'Archived' }));
    expect(searchParams().get('status')).toBe('planning,active,on_hold,completed,archived');

    await userEvent.click(filters.getByRole('checkbox', { name: 'On Hold' }));
    expect(searchParams().get('status')).toBe('planning,active,completed,archived');
    expect(filters.getByRole('checkbox', { name: 'On Hold' })).not.toBeChecked();
  });

  it('applies the date range on change', async () => {
    renderWithLocation('/reports?from=2026-01-01&to=2026-06-30');
    const filters = within(screen.getByTestId('portfolio-report-filters'));

    fireEvent.change(filters.getByLabelText('From'), { target: { value: '2026-02-01' } });

    expect(searchParams().get('from')).toBe('2026-02-01');
    expect(searchParams().get('to')).toBe('2026-06-30');
    await waitFor(() => {
      expect(portfolioRequests()).toContain(
        '/api/reports/portfolio?status=planning,active,on_hold,completed&from=2026-02-01&to=2026-06-30'
      );
    });
  });

  it('does not change the URL or request a bad range', async () => {
    renderWithLocation('/reports?from=2026-01-01&to=2026-06-30');
    await waitFor(() => {
      expect(screen.getByTestId('portfolio-report-content')).toBeInTheDocument();
    });
    const requestsBefore = portfolioRequests().length;
    const filters = within(screen.getByTestId('portfolio-report-filters'));

    fireEvent.change(filters.getByLabelText('To'), { target: { value: '2025-12-31' } });

    expect(filters.getByRole('alert')).toBeInTheDocument();
    expect(searchParams().get('to')).toBe('2026-06-30');
    expect(portfolioRequests()).toHaveLength(requestsBefore);
  });

  it('keeps the filter bar mounted while a filter change refetches', async () => {
    renderWithLocation('/reports');
    await waitFor(() => {
      expect(screen.getByTestId('portfolio-report-content')).toBeInTheDocument();
    });
    const bar = screen.getByTestId('portfolio-filter-bar');

    await userEvent.click(screen.getByRole('checkbox', { name: 'Archived' }));

    expect(screen.getByTestId('portfolio-filter-bar')).toBe(bar);
    expect(screen.getByRole('checkbox', { name: 'Archived' })).toBeChecked();
  });
});

describe('PortfolioReport status summary', () => {
  const summaryReport = {
    marker: 'portfolio',
    statusSummary: [
      { status: 'planning', projectCount: 0, totalValue: 0 },
      { status: 'active', projectCount: 3, totalValue: 1500 },
      { status: 'on_hold', projectCount: 1, totalValue: 200 },
      { status: 'completed', projectCount: 2, totalValue: 900 },
    ],
    projects: [],
    projectsWithoutArea: [],
    cohorts: [],
    kpis: {
      activeProjectCount: 3,
      totalActualCost: 2600,
      averageCostPerSqm: null,
      onTimeCompletionRate: null,
    },
  } as unknown as PortfolioReportPayload;

  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue(summaryReport);
    reportsConfig.enabled = true;
  });

  it('renders the payload status rows inside the status summary slot', async () => {
    renderWithLocation('/reports');
    const slot = within(await screen.findByTestId('portfolio-report-status-summary'));

    expect(slot.getByTestId('portfolio-status-row-active')).toHaveTextContent('3');
    expect(slot.getByTestId('portfolio-status-value-active')).toHaveTextContent('$1,500.00');
    expect(slot.queryByTestId('portfolio-status-row-archived')).not.toBeInTheDocument();
  });

  it('narrows the status filter to the clicked status and updates the URL, keeping the range', async () => {
    renderWithLocation('/reports?from=2026-01-01&to=2026-06-30');
    const slot = within(await screen.findByTestId('portfolio-report-status-summary'));

    await userEvent.click(slot.getByRole('button', { name: /Show only Completed projects/ }));

    expect(searchParams().get('status')).toBe('completed');
    expect(searchParams().get('from')).toBe('2026-01-01');
    expect(searchParams().get('to')).toBe('2026-06-30');
    // The filter bar follows the same single filter state (RR-3).
    expect(screen.getByRole('checkbox', { name: 'Completed' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Active' })).not.toBeChecked();
    await waitFor(() => {
      expect(portfolioRequests()).toContain(
        '/api/reports/portfolio?status=completed&from=2026-01-01&to=2026-06-30'
      );
    });
  });
});

describe('PortfolioReport KPI row', () => {
  const kpiReport = {
    marker: 'portfolio',
    statusSummary: [],
    projects: [],
    projectsWithoutArea: [],
    cohorts: [],
    kpis: {
      activeProjectCount: 4,
      totalActualCost: 56789.5,
      averageCostPerSqm: 321.25,
      onTimeCompletionRate: 62.5,
    },
  } as unknown as PortfolioReportPayload;

  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue(kpiReport);
    reportsConfig.enabled = true;
  });

  it('renders the payload KPIs inside the KPI slot', async () => {
    renderWithLocation('/reports');
    const slot = within(await screen.findByTestId('portfolio-report-kpis'));

    expect(slot.getByTestId('portfolio-kpi-active-projects-value')).toHaveTextContent('4');
    expect(slot.getByTestId('portfolio-kpi-total-cost-value')).toHaveTextContent('$56,789.50');
    expect(slot.getByTestId('portfolio-kpi-cost-per-sqm-value')).toHaveTextContent('$321.25');
    expect(slot.getByTestId('portfolio-kpi-on-time-rate-value')).toHaveTextContent('62.5%');
  });
});

describe('PortfolioReport bubble panel', () => {
  const bubblePoint = (
    overrides: Partial<ProjectBubblePoint> & Pick<ProjectBubblePoint, 'projectId' | 'name'>
  ): ProjectBubblePoint => ({
    clientName: null,
    status: 'active',
    areaSqm: 50,
    totalActual: 10000,
    durationDays: 30,
    cohort: 'medium',
    deviation: null,
    ...overrides,
  });

  const bubbleReport = {
    marker: 'portfolio',
    statusSummary: [],
    kpis: {
      activeProjectCount: 2,
      totalActualCost: 15000,
      averageCostPerSqm: null,
      onTimeCompletionRate: null,
    },
    cohorts: [],
    projects: [bubblePoint({ projectId: 'with-area', name: 'Kitchen remodel' })],
    projectsWithoutArea: [
      bubblePoint({
        projectId: 'no-area',
        name: 'Loft conversion',
        areaSqm: null,
        cohort: 'unknown',
        totalActual: 5000,
      }),
    ],
  } as unknown as PortfolioReportPayload;

  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue(bubbleReport);
    reportsConfig.enabled = true;
  });

  it('renders the payload projects and area-less list inside the bubble slot', async () => {
    renderWithLocation('/reports');
    const slot = within(await screen.findByTestId('portfolio-report-bubble'));

    expect(slot.getByTestId('bubble-chart-panel')).toBeInTheDocument();
    expect(slot.getByTestId('portfolio-bubble-no-area')).toHaveTextContent(
      '1 project has no area recorded'
    );
    expect(slot.getByRole('link', { name: 'Loft conversion' })).toHaveAttribute(
      'href',
      '/projects/no-area'
    );
  });
});

describe('PortfolioReport cohort analysis', () => {
  const cohortReport = {
    marker: 'portfolio',
    statusSummary: [],
    projects: [],
    projectsWithoutArea: [],
    kpis: {
      activeProjectCount: 0,
      totalActualCost: 0,
      averageCostPerSqm: null,
      onTimeCompletionRate: null,
    },
    cohorts: [
      {
        cohort: 'small',
        projectCount: 2,
        completedCount: 2,
        durationSampleCount: 2,
        averageTotalCost: 12345.5,
        medianTotalCost: 11000,
        averageCostPerSqm: 410.25,
        averageDurationDays: 45,
        averageDaysPerSqm: 1.5,
        outlierFlaggingSuppressed: true,
        suppressionReason: 'insufficient_sample',
      },
      {
        cohort: 'medium',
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
      },
      {
        cohort: 'large',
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
      },
      {
        cohort: 'unknown',
        projectCount: 3,
        completedCount: 1,
        durationSampleCount: 0,
        averageTotalCost: null,
        medianTotalCost: null,
        averageCostPerSqm: null,
        averageDurationDays: null,
        averageDaysPerSqm: null,
        outlierFlaggingSuppressed: true,
        suppressionReason: 'insufficient_sample',
      },
    ],
  } as unknown as PortfolioReportPayload;

  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue(cohortReport);
    reportsConfig.enabled = true;
  });

  it('renders the payload cohorts inside the cohort slot', async () => {
    renderWithLocation('/reports');
    const slot = within(await screen.findByTestId('portfolio-report-cohorts'));

    expect(slot.getByTestId('portfolio-cohort-small-count')).toHaveTextContent('2');
    expect(slot.getByTestId('portfolio-cohort-small-avg-cost')).toHaveTextContent('$12,345.50');
    expect(slot.getByTestId('portfolio-cohort-medium-avg-cost')).toHaveTextContent('—');
    expect(slot.getByTestId('portfolio-cohort-no-area-count')).toHaveTextContent(
      '3 projects have no area recorded'
    );
    expect(slot.getByTestId('portfolio-cohort-baseline')).toHaveTextContent('completed projects only');
  });
});

describe('PortfolioReport outlier panel', () => {
  const deviationOf = (overrides: Record<string, unknown>) => ({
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
    suppressed: true,
    suppressionReason: 'insufficient_sample',
    ...overrides,
  });

  const cohort = (key: string, overrides: Record<string, unknown> = {}) => ({
    cohort: key,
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

  const outlierReport = {
    marker: 'portfolio',
    statusSummary: [],
    projectsWithoutArea: [],
    kpis: {
      activeProjectCount: 0,
      totalActualCost: 0,
      averageCostPerSqm: null,
      onTimeCompletionRate: null,
    },
    cohorts: [
      cohort('small', {
        projectCount: 4,
        completedCount: 4,
        outlierFlaggingSuppressed: false,
        suppressionReason: null,
      }),
      cohort('medium', { projectCount: 1, completedCount: 3 }),
      cohort('large'),
      cohort('unknown'),
    ],
    projects: [
      {
        projectId: 'small-1',
        name: 'Pricey bathroom',
        clientName: null,
        status: 'completed',
        areaSqm: 30,
        totalActual: 9000,
        durationDays: 20,
        cohort: 'small',
        deviation: deviationOf({
          costPerSqmAbsolute: 120,
          costPerSqmPercent: 40,
          isOutlier: true,
          outlierMetrics: ['costPerSqm'],
          suppressed: false,
          suppressionReason: null,
        }),
      },
      {
        projectId: 'medium-1',
        name: 'Living room',
        clientName: null,
        status: 'completed',
        areaSqm: 60,
        totalActual: 9000,
        durationDays: 20,
        cohort: 'medium',
        deviation: deviationOf({ costPerSqmAbsolute: -20, costPerSqmPercent: -10 }),
      },
    ],
  } as unknown as PortfolioReportPayload;

  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue(outlierReport);
    reportsConfig.enabled = true;
  });

  it('renders the payload deviations, flags and suppression inside the outlier slot', async () => {
    renderWithLocation('/reports');
    const slot = within(await screen.findByTestId('portfolio-report-outliers'));

    expect(slot.getByTestId('portfolio-outlier-flag-small-1')).toHaveAttribute('data-flag', 'outlier');
    expect(slot.getByTestId('portfolio-outlier-small-1-cost-sqm-percent')).toHaveTextContent('+40%');
    expect(slot.getByTestId('portfolio-outlier-small-1-cost-sqm')).toHaveAttribute(
      'data-direction',
      'above'
    );
    expect(slot.getByTestId('portfolio-outlier-suppressed-medium')).toHaveAttribute(
      'data-reason',
      'insufficient_sample'
    );
    expect(slot.getByTestId('portfolio-outlier-flag-medium-1')).toHaveAttribute(
      'data-flag',
      'suppressed'
    );
    expect(slot.getByRole('link', { name: 'Living room' })).toHaveAttribute(
      'href',
      '/projects/medium-1'
    );
  });
});

describe('reports route registration', () => {
  type RouterModule = typeof import('../router');

  const loadRouter = async (enabled: boolean): Promise<RouterModule['router']> => {
    reportsConfig.enabled = enabled;
    // router.tsx reads the flag once at module load, so re-evaluate it per case.
    vi.resetModules();
    const module = await import('../router');
    return module.router;
  };

  const shellChildren = (router: RouterModule['router']): RouteObject[] => {
    const shell = router.routes.find((route) => route.path === '/');
    return shell?.children ?? [];
  };

  afterEach(() => {
    reportsConfig.enabled = true;
  });

  it('registers /reports under the AppShell with a nav.reports crumb when reports are enabled', async () => {
    const router = await loadRouter(true);

    const reportsRoute = shellChildren(router).find((route) => route.path === 'reports');
    expect(reportsRoute).toBeDefined();
    expect(reportsRoute?.handle).toEqual({ crumbKey: 'nav.reports' });
  });

  it('does not register the /reports route when reports are disabled', async () => {
    const router = await loadRouter(false);

    expect(shellChildren(router).map((route) => route.path)).not.toContain('reports');
    expect(shellChildren(router).map((route) => route.path)).toEqual(
      expect.arrayContaining(['dashboard', 'work-items-library', 'suppliers'])
    );
  });
});

describe('PortfolioReport empty states (RR-9)', () => {
  const EMPTY_STATE_TEST_IDS = [
    'portfolio-empty-no-match',
    'portfolio-empty-no-area',
    'portfolio-empty-no-baseline',
  ] as const;

  const point = (
    projectId: string,
    overrides: Partial<ProjectBubblePoint> = {}
  ): ProjectBubblePoint => ({
    projectId,
    name: `Project ${projectId}`,
    clientName: null,
    status: 'active',
    areaSqm: 40,
    totalActual: 1000,
    durationDays: 30,
    cohort: 'small',
    deviation: null,
    ...overrides,
  });

  const withoutArea = (projectId: string, overrides: Partial<ProjectBubblePoint> = {}) =>
    point(projectId, { areaSqm: null, cohort: 'unknown', ...overrides });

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

  const allCohorts = (overrides: Partial<Record<SizeCohort, Partial<CohortStats>>> = {}) =>
    (['small', 'medium', 'large', 'unknown'] as const).map((cohort) =>
      cohortStats(cohort, overrides[cohort])
    );

  const summaryRows = (counts: Partial<Record<ReportProjectStatus, number>>) =>
    (['planning', 'active', 'on_hold', 'completed'] as const).map((status) => ({
      status,
      projectCount: counts[status] ?? 0,
      totalValue: (counts[status] ?? 0) * 1000,
    }));

  const buildReport = (overrides: Partial<PortfolioReportPayload>): PortfolioReportPayload => ({
    filters: { statuses: ['planning', 'active', 'on_hold', 'completed'], from: '2025-06-15', to: '2026-06-15' },
    kpis: {
      activeProjectCount: 0,
      totalActualCost: 0,
      averageCostPerSqm: null,
      onTimeCompletionRate: null,
    },
    statusSummary: summaryRows({}),
    projects: [],
    projectsWithoutArea: [],
    cohorts: allCohorts(),
    ...overrides,
  });

  /** Nothing matches: the backend still answers 200 with zero rows. */
  const noMatchReport = buildReport({});

  /** Two area-less projects, none completed. */
  const noAreaReport = buildReport({
    statusSummary: summaryRows({ active: 2 }),
    projectsWithoutArea: [withoutArea('a1'), withoutArea('a2')],
    cohorts: allCohorts({ unknown: { projectCount: 2 } }),
  });

  /** Plottable projects, none completed. */
  const noBaselineReport = buildReport({
    statusSummary: summaryRows({ active: 2 }),
    projects: [point('b1'), point('b2', { areaSqm: 70, cohort: 'medium' })],
    cohorts: allCohorts({ small: { projectCount: 1 }, medium: { projectCount: 1 } }),
  });

  /** Plottable projects with a completed baseline and a project without area. */
  const healthyReport = buildReport({
    statusSummary: summaryRows({ active: 1, completed: 1 }),
    projects: [point('c1', { status: 'completed' }), point('c2')],
    projectsWithoutArea: [withoutArea('c3')],
    cohorts: allCohorts({
      small: { projectCount: 2, completedCount: 1 },
      unknown: { projectCount: 1 },
    }),
  });

  const expectNoEmptyStates = () => {
    for (const testId of EMPTY_STATE_TEST_IDS) {
      expect(screen.queryByTestId(testId)).not.toBeInTheDocument();
    }
  };

  const expectAllPanels = () => {
    for (const testId of PANEL_TEST_IDS) {
      expect(screen.getByTestId(testId)).toBeInTheDocument();
    }
  };

  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue(healthyReport);
    reportsConfig.enabled = true;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows a no-match state with a reset action', async () => {
    get.mockResolvedValue(noMatchReport);
    renderWithLocation('/reports?status=completed&from=2026-01-01&to=2026-02-01');

    const state = within(await screen.findByTestId('portfolio-empty-no-match'));
    expect(state.getByRole('heading', { name: 'No projects match these filters' })).toBeInTheDocument();
    expect(state.getByText(/Try widening the date range/)).toBeInTheDocument();
    expect(state.getByRole('button', { name: 'Reset filters' })).toBeInTheDocument();
    // The other two cases are not claimed when nothing matched at all.
    expect(screen.queryByTestId('portfolio-empty-no-area')).not.toBeInTheDocument();
    expect(screen.queryByTestId('portfolio-empty-no-baseline')).not.toBeInTheDocument();
  });

  it('restores the default filters when the reset action is used', async () => {
    // Only Date is faked so promises and the debounce timer keep working.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
    get.mockImplementation(async (endpoint: string) =>
      endpoint.includes('from=2026-01-01') ? noMatchReport : healthyReport
    );
    renderWithLocation('/reports?status=completed&from=2026-01-01&to=2026-02-01&view=keep');

    await userEvent.click(
      await within(await screen.findByTestId('portfolio-empty-no-match')).findByRole('button', {
        name: 'Reset filters',
      })
    );

    // The filter params are cleared (the defaults are implicit); unrelated ones stay.
    expect(searchParams().get('status')).toBeNull();
    expect(searchParams().get('from')).toBeNull();
    expect(searchParams().get('to')).toBeNull();
    expect(searchParams().get('view')).toBe('keep');
    const filters = within(screen.getByTestId('portfolio-report-filters'));
    expect((filters.getByLabelText('From') as HTMLInputElement).value).toBe('2025-06-15');
    expect((filters.getByLabelText('To') as HTMLInputElement).value).toBe('2026-06-15');
    expect(filters.getByRole('checkbox', { name: 'Active' })).toBeChecked();
    expect(filters.getByRole('checkbox', { name: 'Archived' })).not.toBeChecked();
    await waitFor(() => {
      expect(portfolioRequests().at(-1)).toBe(
        '/api/reports/portfolio?status=planning,active,on_hold,completed&from=2025-06-15&to=2026-06-15'
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId('portfolio-empty-no-match')).not.toBeInTheDocument();
    });
    expectNoEmptyStates();
  });

  it('does not offer a no-op reset when the default view itself is empty', async () => {
    get.mockResolvedValue(noMatchReport);
    renderWithLocation('/reports');

    const state = within(await screen.findByTestId('portfolio-empty-no-match'));
    expect(state.getByText(/There are no projects in the default view/)).toBeInTheDocument();
    expect(state.queryByRole('button', { name: 'Reset filters' })).not.toBeInTheDocument();
  });

  it('keeps every panel mounted alongside the no-match state', async () => {
    get.mockResolvedValue(noMatchReport);
    renderWithLocation('/reports?status=completed&from=2026-01-01&to=2026-02-01');

    await screen.findByTestId('portfolio-empty-no-match');
    expectAllPanels();
    // The status summary still reports the (zero) rows the server sent.
    expect(screen.getByTestId('portfolio-status-row-completed')).toHaveTextContent('0');
  });

  it('shows a no-area state linking to project editing', async () => {
    get.mockResolvedValue(noAreaReport);
    renderWithLocation('/reports');

    const state = within(await screen.findByTestId('portfolio-empty-no-area'));
    expect(state.getByRole('heading', { name: 'No project has an area recorded' })).toBeInTheDocument();
    expect(state.getByRole('link', { name: 'Add area: Project a1' })).toHaveAttribute(
      'href',
      '/projects/a1/edit'
    );
    expect(state.getByRole('link', { name: 'Add area: Project a2' })).toHaveAttribute(
      'href',
      '/projects/a2/edit'
    );
    expect(screen.queryByTestId('portfolio-empty-no-match')).not.toBeInTheDocument();
  });

  it('keeps the other panels when no project has an area', async () => {
    get.mockResolvedValue(noAreaReport);
    renderWithLocation('/reports');

    await screen.findByTestId('portfolio-empty-no-area');
    expectAllPanels();
    // The area-less list and the status rows still come from the payload.
    expect(screen.getByTestId('portfolio-bubble-no-area')).toBeInTheDocument();
    expect(screen.getByTestId('portfolio-status-row-active')).toHaveTextContent('2');
    // Nothing is completed in this payload, so both partial states are shown, as distinct messages.
    expect(screen.getByTestId('portfolio-empty-no-baseline')).toBeInTheDocument();
  });

  it('lists only a few edit links and points to the full list for the rest', async () => {
    const many = Array.from({ length: 7 }, (_, index) => withoutArea(`m${index + 1}`));
    get.mockResolvedValue(
      buildReport({
        statusSummary: summaryRows({ active: 7 }),
        projectsWithoutArea: many,
        cohorts: allCohorts({ unknown: { projectCount: 7 } }),
      })
    );
    renderWithLocation('/reports');

    const state = within(await screen.findByTestId('portfolio-empty-no-area'));
    expect(state.getAllByRole('link')).toHaveLength(5);
    expect(state.getByText('Other projects with no area are listed below the chart.')).toBeInTheDocument();
    expect(screen.getByTestId('portfolio-bubble-no-area')).toBeInTheDocument();
  });

  it('tells no-area apart from no-baseline when the only completed project has no area', async () => {
    get.mockResolvedValue(
      buildReport({
        statusSummary: summaryRows({ completed: 1 }),
        projectsWithoutArea: [withoutArea('d1', { status: 'completed' })],
        cohorts: allCohorts({ unknown: { projectCount: 1, completedCount: 1 } }),
      })
    );
    renderWithLocation('/reports');

    await screen.findByTestId('portfolio-empty-no-area');
    expect(screen.queryByTestId('portfolio-empty-no-baseline')).not.toBeInTheDocument();
    expect(screen.queryByTestId('portfolio-empty-no-match')).not.toBeInTheDocument();
  });

  it('shows a no-baseline state when nothing is completed', async () => {
    get.mockResolvedValue(noBaselineReport);
    renderWithLocation('/reports');

    const state = within(await screen.findByTestId('portfolio-empty-no-baseline'));
    expect(state.getByRole('heading', { name: 'No completed projects yet' })).toBeInTheDocument();
    expect(state.getByText(/there is no baseline to compare against yet/)).toBeInTheDocument();
    expect(screen.queryByTestId('portfolio-empty-no-match')).not.toBeInTheDocument();
    expect(screen.queryByTestId('portfolio-empty-no-area')).not.toBeInTheDocument();
  });

  it('keeps the other panels when nothing is completed', async () => {
    get.mockResolvedValue(noBaselineReport);
    renderWithLocation('/reports');

    await screen.findByTestId('portfolio-empty-no-baseline');
    expectAllPanels();
    expect(screen.getByTestId('bubble-chart-panel')).toBeInTheDocument();
    expect(screen.getByTestId('portfolio-status-row-active')).toHaveTextContent('2');
    expect(screen.getByTestId('portfolio-cohort-small-count')).toHaveTextContent('1');
  });

  it('shows none of the three states for a payload with projects, areas and a baseline', async () => {
    renderWithLocation('/reports');

    await screen.findByTestId('portfolio-report-content');
    expectNoEmptyStates();
    expectAllPanels();
  });

  it('does not show an empty state while the report is loading or has failed', async () => {
    get.mockReturnValue(new Promise(() => {}));
    const { unmount } = renderWithLocation('/reports');
    expect(screen.getByTestId('portfolio-report-loading')).toBeInTheDocument();
    expectNoEmptyStates();
    unmount();

    get.mockReset();
    get.mockRejectedValue(new Error('boom'));
    renderWithLocation('/reports');
    await screen.findByTestId('portfolio-report-error');
    expectNoEmptyStates();
  });

  const flatten = (node: unknown, prefix = ''): string[] => {
    if (typeof node !== 'object' || node === null) {
      return [prefix];
    }
    return Object.entries(node).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key)
    );
  };

  it('has identical empty-state keys in en.json and uk.json', () => {
    const enKeys = flatten(en.reports.portfolio.empty).sort();
    expect(enKeys.length).toBeGreaterThan(0);
    expect(flatten(uk.reports.portfolio.empty).sort()).toEqual(enKeys);
  });
});
