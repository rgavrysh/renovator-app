import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import type { Express } from 'express';

// Create mock functions before vi.mock calls
const mockGetProjectReport = vi.fn();
const mockGetPortfolioReport = vi.fn();
const mockValidateAccessToken = vi.fn();
const mockGetUserFromToken = vi.fn();

// Every express() application created while importing index.ts is recorded here,
// so the flag-guarded mounting in index.ts can be tested without exporting anything from it.
const createdApps = vi.hoisted((): Express[] => []);

vi.mock('express', async (importOriginal) => {
  const actual = await importOriginal<{ default: typeof import('express') }>();
  const realExpress = actual.default;
  const recordingExpress = Object.assign(
    (): Express => {
      const instance = realExpress();
      createdApps.push(instance);
      return instance;
    },
    realExpress
  );
  return { ...actual, default: recordingExpress };
});

// Mock the report service (no database needed)
vi.mock('../services/ProjectReportService', () => ({
  ProjectReportService: vi.fn().mockImplementation(() => ({
    getProjectReport: mockGetProjectReport,
  })),
}));

vi.mock('../services/PortfolioReportService', () => ({
  PortfolioReportService: vi.fn().mockImplementation(() => ({
    getPortfolioReport: mockGetPortfolioReport,
  })),
}));

// Keep the real `authenticate` middleware (so 401 behaviour is real) but fake the token backend
vi.mock('../services/AuthService', () => ({
  AuthService: vi.fn().mockImplementation(() => ({
    validateAccessToken: mockValidateAccessToken,
    getUserFromToken: mockGetUserFromToken,
  })),
}));

const AUTH_HEADER = 'Bearer valid-token';
const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';

// Import after mocks are set up
const reportRoutes = await import('./reports').then((m) => m.default);

const app = express();
app.use(express.json());
app.use('/api/reports', reportRoutes);

beforeEach(() => {
  vi.clearAllMocks();
  mockValidateAccessToken.mockResolvedValue({ valid: true });
  mockGetUserFromToken.mockResolvedValue({ id: USER_ID });
});

describe('Report Routes', () => {
  describe('GET /api/reports/projects/:projectId', () => {
    it('returns the project report scoped to the authenticated user', async () => {
      const report = { projectId: PROJECT_ID, milestones: [] };
      mockGetProjectReport.mockResolvedValue(report);

      const response = await request(app)
        .get(`/api/reports/projects/${PROJECT_ID}`)
        .set('Authorization', AUTH_HEADER);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(report);
      expect(mockGetProjectReport).toHaveBeenCalledTimes(1);
      expect(mockGetProjectReport).toHaveBeenCalledWith(PROJECT_ID, USER_ID);
    });

    it('returns 404 for a project owned by another user', async () => {
      mockGetProjectReport.mockRejectedValue(new Error('Project not found'));

      const response = await request(app)
        .get(`/api/reports/projects/${PROJECT_ID}`)
        .set('Authorization', AUTH_HEADER);

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: 'Project not found' });
      // The caller's id, not anything from the request, is what scopes the lookup (X-5)
      expect(mockGetProjectReport).toHaveBeenCalledWith(PROJECT_ID, USER_ID);
    });

    it('returns 500 and logs when the service fails unexpectedly', async () => {
      const failure = new Error('boom');
      mockGetProjectReport.mockRejectedValue(failure);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

      try {
        const response = await request(app)
          .get(`/api/reports/projects/${PROJECT_ID}`)
          .set('Authorization', AUTH_HEADER);

        expect(response.status).toBe(500);
        expect(response.body).toEqual({ error: 'Failed to generate project report' });
        expect(consoleError).toHaveBeenCalledWith(expect.any(String), failure);
      } finally {
        consoleError.mockRestore();
      }
    });

    it('rejects an unauthenticated request with 401', async () => {
      const response = await request(app).get(`/api/reports/projects/${PROJECT_ID}`);

      expect(response.status).toBe(401);
      expect(mockGetProjectReport).not.toHaveBeenCalled();
    });

    it('rejects an invalid token with 401', async () => {
      mockValidateAccessToken.mockResolvedValue({ valid: false });

      const response = await request(app)
        .get(`/api/reports/projects/${PROJECT_ID}`)
        .set('Authorization', AUTH_HEADER);

      expect(response.status).toBe(401);
      expect(mockGetProjectReport).not.toHaveBeenCalled();
    });
  });
});

describe('GET /api/reports/portfolio', () => {
  const NON_ARCHIVED = ['planning', 'active', 'on_hold', 'completed'];

  // Same shape contract as the real service: `filters` is a copy of the input.
  beforeEach(() => {
    mockGetPortfolioReport.mockImplementation(async (_ownerId: string, filters: unknown) => ({
      filters,
      statusSummary: [],
    }));
  });

  // Only Date is faked, so supertest's timers and sockets keep working.
  function setToday(isoDateTime: string): void {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(isoDateTime));
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  const get = (query: string) =>
    request(app).get(`/api/reports/portfolio${query}`).set('Authorization', AUTH_HEADER);

  it('returns the portfolio report scoped to the authenticated user', async () => {
    const response = await get('?status=active,completed&from=2026-01-01&to=2026-06-30');

    expect(response.status).toBe(200);
    expect(mockGetPortfolioReport).toHaveBeenCalledTimes(1);
    expect(mockGetPortfolioReport).toHaveBeenCalledWith(USER_ID, {
      statuses: ['active', 'completed'],
      from: '2026-01-01',
      to: '2026-06-30',
    });
  });

  it('defaults to a trailing 12 month range when no range is supplied', async () => {
    setToday('2026-11-06T12:00:00');

    const response = await get('');

    expect(response.status).toBe(200);
    expect(mockGetPortfolioReport).toHaveBeenCalledWith(USER_ID, {
      statuses: NON_ARCHIVED,
      from: '2025-11-06',
      to: '2026-11-06',
    });
  });

  it('defaults to every status except archived', async () => {
    await get('?from=2026-01-01&to=2026-06-30');

    const filters = mockGetPortfolioReport.mock.calls[0][1];
    expect(filters.statuses).toEqual(NON_ARCHIVED);
    expect(filters.statuses).not.toContain('archived');
  });

  it('treats empty parameters as omitted', async () => {
    setToday('2026-11-06T12:00:00');

    const response = await get('?status=&from=&to=');

    expect(response.status).toBe(200);
    expect(mockGetPortfolioReport).toHaveBeenCalledWith(USER_ID, {
      statuses: NON_ARCHIVED,
      from: '2025-11-06',
      to: '2026-11-06',
    });
  });

  it('resolves only the omitted bound to its default', async () => {
    setToday('2026-11-06T12:00:00');

    await get('?from=2026-03-01');
    expect(mockGetPortfolioReport).toHaveBeenLastCalledWith(
      USER_ID,
      expect.objectContaining({ from: '2026-03-01', to: '2026-11-06' })
    );

    await get('?to=2026-12-31');
    expect(mockGetPortfolioReport).toHaveBeenLastCalledWith(
      USER_ID,
      expect.objectContaining({ from: '2025-11-06', to: '2026-12-31' })
    );
  });

  it('clamps the default range start to the last day of a shorter month', async () => {
    setToday('2028-02-29T12:00:00');

    await get('');

    expect(mockGetPortfolioReport).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({ from: '2027-02-28', to: '2028-02-29' })
    );
  });

  it('uses the local calendar date for the default range', async () => {
    // Local noon avoids the UTC/local day boundary regardless of the runner's timezone
    setToday('2026-03-31T12:00:00');

    await get('');

    expect(mockGetPortfolioReport).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({ from: '2025-03-31', to: '2026-03-31' })
    );
  });

  it('echoes resolved filters in the response', async () => {
    setToday('2026-11-06T12:00:00');

    const defaulted = await get('');
    expect(defaulted.body.filters).toEqual({
      statuses: NON_ARCHIVED,
      from: '2025-11-06',
      to: '2026-11-06',
    });

    const explicit = await get('?status=archived,planning&from=2026-01-01&to=2026-02-01');
    expect(explicit.body.filters).toEqual({
      statuses: ['archived', 'planning'],
      from: '2026-01-01',
      to: '2026-02-01',
    });
  });

  it('includes archived projects only when the status filter names them', async () => {
    await get('?status=archived');

    expect(mockGetPortfolioReport).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({ statuses: ['archived'] })
    );
  });

  it('trims status entries and ignores repeats', async () => {
    const response = await get('?status=active,%20completed,active');

    expect(response.status).toBe(200);
    expect(response.body.filters.statuses).toEqual(['active', 'completed']);
  });

  it('accepts a range whose start and end are the same day', async () => {
    const response = await get('?from=2026-05-01&to=2026-05-01');

    expect(response.status).toBe(200);
    expect(response.body.filters).toEqual(
      expect.objectContaining({ from: '2026-05-01', to: '2026-05-01' })
    );
  });

  it('rejects an unknown status value', async () => {
    const response = await get('?status=active,bogus');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid project status' });
    expect(mockGetPortfolioReport).not.toHaveBeenCalled();
  });

  it('rejects blank and repeated status parameters', async () => {
    for (const query of ['?status=active,', '?status=,', '?status=active&status=completed']) {
      const response = await get(query);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: 'Invalid project status' });
    }
    expect(mockGetPortfolioReport).not.toHaveBeenCalled();
  });

  it('rejects malformed dates', async () => {
    const malformed = [
      '?from=yesterday',
      '?to=tomorrow',
      '?from=2026-1-1',
      '?from=2026-02-30',
      '?to=2026-13-01',
      '?from=2026-01-01T00:00:00Z',
      '?from=2026-01-01&from=2026-02-01',
    ];

    for (const query of malformed) {
      const response = await get(query);

      expect(response.status, query).toBe(400);
      expect(response.body, query).toEqual({ error: 'Invalid date format' });
    }
    expect(mockGetPortfolioReport).not.toHaveBeenCalled();
  });

  it('reports an invalid status before an invalid date', async () => {
    const response = await get('?status=bogus&from=nope');

    expect(response.body).toEqual({ error: 'Invalid project status' });
  });

  it('rejects a reversed date range', async () => {
    const response = await get('?from=2026-06-30&to=2026-01-01');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid date range' });
    expect(mockGetPortfolioReport).not.toHaveBeenCalled();
  });

  it('rejects a supplied bound that reverses the range against the other default', async () => {
    setToday('2026-11-06T12:00:00');

    const earlyTo = await get('?to=2020-01-01');
    const lateFrom = await get('?from=2027-01-01');

    expect(earlyTo.status).toBe(400);
    expect(lateFrom.status).toBe(400);
    expect(mockGetPortfolioReport).not.toHaveBeenCalled();
  });

  it('returns 500 and logs when the service fails unexpectedly', async () => {
    const failure = new Error('boom');
    mockGetPortfolioReport.mockRejectedValue(failure);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const response = await get('');

      expect(response.status).toBe(500);
      expect(response.body).toEqual({ error: 'Failed to generate portfolio report' });
      expect(consoleError).toHaveBeenCalledWith(expect.any(String), failure);
    } finally {
      consoleError.mockRestore();
    }
  });

  it('rejects an unauthenticated request with 401', async () => {
    const response = await request(app).get('/api/reports/portfolio');

    expect(response.status).toBe(401);
    expect(mockGetPortfolioReport).not.toHaveBeenCalled();
  });

  it('rejects an invalid token with 401', async () => {
    mockValidateAccessToken.mockResolvedValue({ valid: false });

    const response = await get('');

    expect(response.status).toBe(401);
    expect(mockGetPortfolioReport).not.toHaveBeenCalled();
  });

  it('does not shadow the project report route', async () => {
    mockGetProjectReport.mockResolvedValue({ projectId: PROJECT_ID });

    const response = await request(app)
      .get(`/api/reports/projects/${PROJECT_ID}`)
      .set('Authorization', AUTH_HEADER);

    expect(response.status).toBe(200);
    expect(mockGetPortfolioReport).not.toHaveBeenCalled();
  });
});

describe('Report route mounting in index.ts', () => {
  const originalCount = () => createdApps.length;

  // Loads the real application module (fresh config + fresh module graph) with the given flag value.
  // Database initialisation is stubbed to never resolve, so the server never starts listening.
  async function loadApp(reportsEnabled: 'true' | 'false'): Promise<Express> {
    vi.resetModules();
    vi.stubEnv('REPORTS_ENABLED', reportsEnabled);
    const before = originalCount();

    vi.doMock('../config/database', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../config/database')>()),
      initializeDatabase: vi.fn(() => new Promise<void>(() => {})),
    }));
    vi.doMock('../utils/sentry', () => {
      const passthrough = () => (_req: unknown, _res: unknown, next: () => void) => next();
      return {
        initSentry: vi.fn(),
        Sentry: {
          Handlers: {
            requestHandler: passthrough,
            tracingHandler: passthrough,
            errorHandler: passthrough,
          },
        },
      };
    });

    await import('../index');

    expect(createdApps.length).toBe(before + 1);
    return createdApps[createdApps.length - 1];
  }

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock('../config/database');
    vi.doUnmock('../utils/sentry');
  });

  it('is not mounted when config.reports.enabled is false', async () => {
    const indexApp = await loadApp('false');
    mockGetProjectReport.mockResolvedValue({ projectId: PROJECT_ID });

    // The app itself is up (guards against a vacuous 404 from a broken import)
    await request(indexApp).get('/health').expect(200);

    const response = await request(indexApp)
      .get(`/api/reports/projects/${PROJECT_ID}`)
      .set('Authorization', AUTH_HEADER);

    expect(response.status).toBe(404);
    expect(mockGetProjectReport).not.toHaveBeenCalled();
  });

  it('is mounted when config.reports.enabled is true', async () => {
    const indexApp = await loadApp('true');
    mockGetProjectReport.mockResolvedValue({ projectId: PROJECT_ID });

    const response = await request(indexApp)
      .get(`/api/reports/projects/${PROJECT_ID}`)
      .set('Authorization', AUTH_HEADER);

    expect(response.status).toBe(200);
    expect(mockGetProjectReport).toHaveBeenCalledWith(PROJECT_ID, USER_ID);
  });
});

describe('Report surface is read-only (X-7)', () => {
  // Express keeps `methods` on each route and the nested stack on a mounted router,
  // but @types/express-serve-static-core declares neither, so describe them here.
  interface RouteLayer {
    route?: { path: string; methods: Record<string, boolean | undefined> };
    handle?: { stack?: RouteLayer[] };
  }

  interface RegisteredRoute {
    path: string;
    methods: string[];
  }

  /** Every route reachable through the router, including routers nested via `router.use`. */
  function collectRoutes(layers: RouteLayer[]): RegisteredRoute[] {
    return layers.flatMap((layer): RegisteredRoute[] => {
      if (layer.route) {
        const { methods, path } = layer.route;
        const registered = Object.keys(methods).filter((method) => methods[method]);
        // `router.all()` flags `_all` and registers no per-method entry.
        return [{ path, methods: methods._all ? [...registered, '_all'] : registered }];
      }
      return layer.handle?.stack ? collectRoutes(layer.handle.stack) : [];
    });
  }

  const registeredRoutes = collectRoutes((reportRoutes as unknown as { stack: RouteLayer[] }).stack);
  const FORBIDDEN_METHODS = ['post', 'put', 'patch', 'delete'] as const;

  it('exposes only GET handlers on /api/reports', () => {
    // Non-vacuous: the two known report endpoints really are in the stack we inspect.
    expect(registeredRoutes.map((route) => route.path).sort()).toEqual(
      expect.arrayContaining(['/portfolio', '/projects/:projectId'])
    );

    for (const route of registeredRoutes) {
      expect(route.methods, `methods registered on ${route.path}`).toEqual(['get']);
    }
    const allMethods = new Set(registeredRoutes.flatMap((route) => route.methods));
    for (const method of FORBIDDEN_METHODS) {
      expect(allMethods.has(method), `${method.toUpperCase()} route registered`).toBe(false);
    }
    expect(allMethods.has('_all')).toBe(false);
  });

  it('does not handle POST, PUT, PATCH or DELETE on report paths at runtime', async () => {
    mockGetProjectReport.mockResolvedValue({ projectId: PROJECT_ID });
    const paths = [`/api/reports/projects/${PROJECT_ID}`, '/api/reports/portfolio'];

    // Control: the same paths do succeed for GET, so a 404 below is about the method.
    for (const path of paths) {
      const control = await request(app).get(path).set('Authorization', AUTH_HEADER);
      expect(control.status, `GET ${path}`).toBe(200);
    }
    vi.clearAllMocks();
    mockValidateAccessToken.mockResolvedValue({ valid: true });
    mockGetUserFromToken.mockResolvedValue({ id: USER_ID });

    for (const method of FORBIDDEN_METHODS) {
      for (const path of paths) {
        const response = await request(app)
          [method](path)
          .set('Authorization', AUTH_HEADER)
          .send({ name: 'tampered' });

        expect([404, 405], `${method.toUpperCase()} ${path}`).toContain(response.status);
      }
    }
    expect(mockGetProjectReport).not.toHaveBeenCalled();
    expect(mockGetPortfolioReport).not.toHaveBeenCalled();
  });
});
