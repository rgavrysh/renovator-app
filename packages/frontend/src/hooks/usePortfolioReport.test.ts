import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import * as apiModule from '../utils/api';
import type { PortfolioFilters, PortfolioReport } from '../types/reports';
import { PORTFOLIO_REPORT_DEBOUNCE_MS, usePortfolioReport } from './usePortfolioReport';

// Keep the real ApiError; only the client is mocked.
vi.mock('../utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/api')>();
  return {
    ...actual,
    apiClient: {
      get: vi.fn(),
    },
  };
});

const get = vi.mocked(apiModule.apiClient.get);

const FILTERS: PortfolioFilters = {
  statuses: ['planning', 'active', 'on_hold', 'completed'],
  from: '2025-11-29',
  to: '2026-11-29',
};

const FILTERS_URL =
  '/api/reports/portfolio?status=planning,active,on_hold,completed&from=2025-11-29&to=2026-11-29';

/** The hook never inspects the payload, so an opaque marker object is enough. */
function fakeReport(marker: string): PortfolioReport {
  return { marker } as unknown as PortfolioReport;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('usePortfolioReport', () => {
  beforeEach(() => {
    get.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not fetch when disabled', () => {
    const { result } = renderHook(() => usePortfolioReport(FILTERS, false));

    expect(get).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ report: null, loading: false, error: null });
  });

  it('does not fetch or report loading for a filter change while disabled', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(
      ({ filters }: { filters: PortfolioFilters }) => usePortfolioReport(filters, false),
      { initialProps: { filters: FILTERS } }
    );

    rerender({ filters: { ...FILTERS, statuses: ['active'] } });
    act(() => {
      vi.advanceTimersByTime(PORTFOLIO_REPORT_DEBOUNCE_MS * 2);
    });

    expect(get).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
  });

  it('fetches immediately on mount with the contract query parameters', async () => {
    const report = fakeReport('r1');
    get.mockResolvedValue(report);

    const { result } = renderHook(() => usePortfolioReport(FILTERS, true));

    // No debounce delay for the first request.
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(FILTERS_URL);
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.report).toBe(report);
    expect(result.current.error).toBeNull();
  });

  it('includes archived only when it is listed in the statuses', async () => {
    get.mockResolvedValue(fakeReport('r1'));

    const { result } = renderHook(() =>
      usePortfolioReport({ ...FILTERS, statuses: ['active', 'archived'] }, true)
    );

    expect(get).toHaveBeenCalledWith(
      '/api/reports/portfolio?status=active,archived&from=2025-11-29&to=2026-11-29'
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
  });

  it('starts fetching when enabled flips from false to true', async () => {
    get.mockResolvedValue(fakeReport('r1'));

    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => usePortfolioReport(FILTERS, enabled),
      { initialProps: { enabled: false } }
    );
    expect(get).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await waitFor(() => expect(result.current.report).not.toBeNull());

    expect(get).toHaveBeenCalledTimes(1);
  });

  it('refetches when filters change', async () => {
    vi.useFakeTimers();
    get.mockResolvedValueOnce(fakeReport('first')).mockResolvedValueOnce(fakeReport('second'));

    const { result, rerender } = renderHook(
      ({ filters }: { filters: PortfolioFilters }) => usePortfolioReport(filters, true),
      { initialProps: { filters: FILTERS } }
    );
    await act(async () => {});
    expect(result.current.report).toEqual({ marker: 'first' });

    rerender({ filters: { ...FILTERS, statuses: ['active'], to: '2026-06-30' } });
    await act(async () => {
      vi.advanceTimersByTime(PORTFOLIO_REPORT_DEBOUNCE_MS);
    });

    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenLastCalledWith(
      '/api/reports/portfolio?status=active&from=2025-11-29&to=2026-06-30'
    );
    expect(result.current.report).toEqual({ marker: 'second' });
  });

  it('does not refetch when re-rendered with equal filters', async () => {
    get.mockResolvedValue(fakeReport('r1'));

    const { result, rerender } = renderHook(
      ({ filters }: { filters: PortfolioFilters }) => usePortfolioReport(filters, true),
      { initialProps: { filters: FILTERS } }
    );
    await waitFor(() => expect(result.current.report).not.toBeNull());

    rerender({ filters: { ...FILTERS, statuses: [...FILTERS.statuses] } });

    expect(get).toHaveBeenCalledTimes(1);
  });

  it('coalesces rapid filter changes into a single request for the latest filters', async () => {
    vi.useFakeTimers();
    get.mockResolvedValue(fakeReport('r'));

    const { result, rerender } = renderHook(
      ({ filters }: { filters: PortfolioFilters }) => usePortfolioReport(filters, true),
      { initialProps: { filters: FILTERS } }
    );
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(1);

    // Simulate dragging a date input: many changes inside the debounce window.
    for (const to of ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04']) {
      rerender({ filters: { ...FILTERS, to } });
      act(() => {
        vi.advanceTimersByTime(PORTFOLIO_REPORT_DEBOUNCE_MS - 1);
      });
      // Pending change: still only the initial request, and the UI reports loading.
      expect(get).toHaveBeenCalledTimes(1);
      expect(result.current.loading).toBe(true);
    }

    await act(async () => {
      vi.advanceTimersByTime(PORTFOLIO_REPORT_DEBOUNCE_MS);
    });

    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenLastCalledWith(
      '/api/reports/portfolio?status=planning,active,on_hold,completed&from=2025-11-29&to=2026-10-04'
    );
    expect(result.current.loading).toBe(false);
  });

  it('honours an injected debounce interval', async () => {
    vi.useFakeTimers();
    get.mockResolvedValue(fakeReport('r'));

    const { rerender } = renderHook(
      ({ filters }: { filters: PortfolioFilters }) =>
        usePortfolioReport(filters, true, { debounceMs: 50 }),
      { initialProps: { filters: FILTERS } }
    );
    await act(async () => {});

    rerender({ filters: { ...FILTERS, to: '2026-10-01' } });
    act(() => {
      vi.advanceTimersByTime(49);
    });
    expect(get).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('exposes an error state on failure', async () => {
    get.mockRejectedValue(new Error('Failed to generate portfolio report'));

    const { result } = renderHook(() => usePortfolioReport(FILTERS, true));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe('Failed to generate portfolio report');
    expect(result.current.report).toBeNull();
  });

  it('exposes an error state for a 400 ApiError', async () => {
    get.mockRejectedValue(new apiModule.ApiError('Invalid date range', 400));

    const { result } = renderHook(() => usePortfolioReport(FILTERS, true));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe('Invalid date range');
    expect(result.current.report).toBeNull();
  });

  it('refetches on reload and clears a previous error', async () => {
    get
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(fakeReport('ok'));

    const { result } = renderHook(() => usePortfolioReport(FILTERS, true));
    await waitFor(() => expect(result.current.error).toBe('boom'));

    act(() => {
      result.current.reload();
    });

    await waitFor(() => expect(result.current.report).toEqual({ marker: 'ok' }));
    expect(result.current.error).toBeNull();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('reload skips a pending debounce and requests the latest filters', async () => {
    vi.useFakeTimers();
    get.mockResolvedValue(fakeReport('r'));

    const { result, rerender } = renderHook(
      ({ filters }: { filters: PortfolioFilters }) => usePortfolioReport(filters, true),
      { initialProps: { filters: FILTERS } }
    );
    await act(async () => {});

    rerender({ filters: { ...FILTERS, to: '2026-10-01' } });
    await act(async () => {
      result.current.reload();
    });

    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenLastCalledWith(
      '/api/reports/portfolio?status=planning,active,on_hold,completed&from=2025-11-29&to=2026-10-01'
    );

    // The abandoned debounce timer must not fire a third request.
    await act(async () => {
      vi.advanceTimersByTime(PORTFOLIO_REPORT_DEBOUNCE_MS * 2);
    });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('ignores a stale response after the filters change', async () => {
    vi.useFakeTimers();
    const first = deferred<PortfolioReport>();
    const second = deferred<PortfolioReport>();
    get.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const { result, rerender } = renderHook(
      ({ filters }: { filters: PortfolioFilters }) => usePortfolioReport(filters, true),
      { initialProps: { filters: FILTERS } }
    );

    rerender({ filters: { ...FILTERS, statuses: ['active'] } });
    await act(async () => {
      vi.advanceTimersByTime(PORTFOLIO_REPORT_DEBOUNCE_MS);
    });
    expect(get).toHaveBeenCalledTimes(2);

    await act(async () => {
      second.resolve(fakeReport('second'));
    });
    expect(result.current.report).toEqual({ marker: 'second' });

    await act(async () => {
      first.resolve(fakeReport('first'));
    });

    expect(result.current.report).toEqual({ marker: 'second' });
    expect(result.current.loading).toBe(false);
  });

  it('ignores a stale failure after the filters change', async () => {
    vi.useFakeTimers();
    const first = deferred<PortfolioReport>();
    get.mockReturnValueOnce(first.promise).mockResolvedValueOnce(fakeReport('second'));

    const { result, rerender } = renderHook(
      ({ filters }: { filters: PortfolioFilters }) => usePortfolioReport(filters, true),
      { initialProps: { filters: FILTERS } }
    );

    rerender({ filters: { ...FILTERS, statuses: ['active'] } });
    await act(async () => {
      vi.advanceTimersByTime(PORTFOLIO_REPORT_DEBOUNCE_MS);
    });
    expect(result.current.report).toEqual({ marker: 'second' });

    await act(async () => {
      first.reject(new Error('late failure'));
    });

    expect(result.current.error).toBeNull();
    expect(result.current.report).toEqual({ marker: 'second' });
  });

  it('does not update state after unmount', async () => {
    const pending = deferred<PortfolioReport>();
    get.mockReturnValue(pending.promise);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { unmount } = renderHook(() => usePortfolioReport(FILTERS, true));
    unmount();

    await act(async () => {
      pending.resolve(fakeReport('late'));
    });

    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('drops the report when disabled again', async () => {
    get.mockResolvedValue(fakeReport('r1'));

    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => usePortfolioReport(FILTERS, enabled),
      { initialProps: { enabled: true } }
    );
    await waitFor(() => expect(result.current.report).not.toBeNull());

    rerender({ enabled: false });

    await waitFor(() => expect(result.current.report).toBeNull());
    expect(result.current.loading).toBe(false);
  });
});
