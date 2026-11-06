import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';

// Prevent a developer's local packages/backend/.env from leaking into these tests.
vi.mock('dotenv', () => ({
  default: { config: vi.fn() },
  config: vi.fn(),
}));

async function loadConfig() {
  vi.resetModules();
  const mod = await import('./index');
  return mod.default;
}

describe('config.reports', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('defaults reports.enabled to false', async () => {
    vi.stubEnv('REPORTS_ENABLED', undefined);
    delete process.env.REPORTS_ENABLED;

    const config = await loadConfig();

    expect(config.reports).toEqual({ enabled: false });
  });

  test('enables reports when REPORTS_ENABLED is "true"', async () => {
    vi.stubEnv('REPORTS_ENABLED', 'true');

    const config = await loadConfig();

    expect(config.reports.enabled).toBe(true);
  });

  test('treats any other value as false', async () => {
    for (const value of ['false', 'TRUE', 'True', '1', 'yes', 'on', ' true', 'true ', '']) {
      vi.stubEnv('REPORTS_ENABLED', value);
      const config = await loadConfig();
      expect(config.reports.enabled, `REPORTS_ENABLED=${JSON.stringify(value)}`).toBe(false);
    }
  });
});
