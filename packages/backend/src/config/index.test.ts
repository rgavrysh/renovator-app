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

  test('defaults reports.enabled to true', async () => {
    vi.stubEnv('REPORTS_ENABLED', undefined);
    delete process.env.REPORTS_ENABLED;

    const config = await loadConfig();

    expect(config.reports).toEqual({ enabled: true });
  });

  test('keeps reports enabled when REPORTS_ENABLED is "true"', async () => {
    vi.stubEnv('REPORTS_ENABLED', 'true');

    const config = await loadConfig();

    expect(config.reports.enabled).toBe(true);
  });

  test('disables reports (kill switch) when REPORTS_ENABLED is "false"', async () => {
    vi.stubEnv('REPORTS_ENABLED', 'false');

    const config = await loadConfig();

    expect(config.reports.enabled).toBe(false);
  });

  test('only the exact string "false" disables reports; any other value leaves them enabled', async () => {
    for (const value of ['FALSE', 'False', '0', 'no', 'off', ' false', 'false ', '', '1', 'TRUE']) {
      vi.stubEnv('REPORTS_ENABLED', value);
      const config = await loadConfig();
      expect(config.reports.enabled, `REPORTS_ENABLED=${JSON.stringify(value)}`).toBe(true);
    }
  });
});
