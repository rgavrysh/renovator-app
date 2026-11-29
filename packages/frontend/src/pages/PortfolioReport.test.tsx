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
import type { PortfolioReport as PortfolioReportPayload, ProjectBubblePoint } from '../types/reports';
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
