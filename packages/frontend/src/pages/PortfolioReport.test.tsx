import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { RouteObject } from 'react-router-dom';
import * as apiModule from '../utils/api';
import type { PortfolioReport as PortfolioReportPayload } from '../types/reports';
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

/** The page never inspects the payload at this stage, so an opaque marker is enough. */
const fakeReport = { marker: 'portfolio' } as unknown as PortfolioReportPayload;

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
