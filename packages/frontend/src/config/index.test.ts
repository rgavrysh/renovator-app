import { describe, it, expect, vi, afterEach } from 'vitest';

async function loadConfig() {
  vi.resetModules();
  const mod = await import('./index');
  return mod.default;
}

describe('config.reports', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defaults reports.enabled to true', async () => {
    vi.stubEnv('VITE_REPORTS_ENABLED', undefined);
    delete import.meta.env.VITE_REPORTS_ENABLED;

    const config = await loadConfig();

    expect(config.reports).toEqual({ enabled: true });
  });

  it('keeps reports enabled when VITE_REPORTS_ENABLED is "true"', async () => {
    vi.stubEnv('VITE_REPORTS_ENABLED', 'true');

    const config = await loadConfig();

    expect(config.reports.enabled).toBe(true);
  });

  it('disables reports (kill switch) when VITE_REPORTS_ENABLED is "false"', async () => {
    vi.stubEnv('VITE_REPORTS_ENABLED', 'false');

    const config = await loadConfig();

    expect(config.reports.enabled).toBe(false);
  });

  it('only the exact string "false" disables reports; any other value leaves them enabled', async () => {
    for (const value of ['FALSE', 'False', '0', 'no', 'off', ' false', 'false ', '', '1', 'TRUE']) {
      vi.stubEnv('VITE_REPORTS_ENABLED', value);
      const config = await loadConfig();
      expect(config.reports.enabled, `VITE_REPORTS_ENABLED=${JSON.stringify(value)}`).toBe(true);
    }
  });
});
