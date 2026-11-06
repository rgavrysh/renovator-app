import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import type { Express } from 'express';

// Create mock functions before vi.mock calls
const mockGetProjectReport = vi.fn();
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
