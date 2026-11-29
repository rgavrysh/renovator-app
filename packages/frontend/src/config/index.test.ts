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

  it('defaults reports.enabled to false', async () => {
    vi.stubEnv('VITE_REPORTS_ENABLED', undefined);
    delete import.meta.env.VITE_REPORTS_ENABLED;

    const config = await loadConfig();

    expect(config.reports).toEqual({ enabled: false });
  });

  it('enables reports when VITE_REPORTS_ENABLED is "true"', async () => {
    vi.stubEnv('VITE_REPORTS_ENABLED', 'true');

    const config = await loadConfig();

    expect(config.reports.enabled).toBe(true);
  });

  it('treats any other value as false', async () => {
    for (const value of ['false', 'TRUE', 'True', '1', 'yes', 'on', ' true', 'true ', '']) {
      vi.stubEnv('VITE_REPORTS_ENABLED', value);
      const config = await loadConfig();
      expect(config.reports.enabled, `VITE_REPORTS_ENABLED=${JSON.stringify(value)}`).toBe(false);
    }
  });
});
