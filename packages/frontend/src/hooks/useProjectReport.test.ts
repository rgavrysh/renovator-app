import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import * as apiModule from '../utils/api';
import type { ProjectReport } from '../types/reports';
import { useProjectReport } from './useProjectReport';

// Keep the real ApiError (the hook uses `instanceof`); only the client is mocked.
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

/** The hook never inspects the payload, so an opaque marker object is enough. */
function fakeReport(marker: string): ProjectReport {
  return { marker } as unknown as ProjectReport;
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

describe('useProjectReport', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('does not fetch when disabled', () => {
    const { result } = renderHook(() => useProjectReport('p1', false));

    expect(get).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({
      report: null,
      loading: false,
      error: null,
      notFound: false,
    });
  });

  it('does not fetch when projectId is null', () => {
    const { result } = renderHook(() => useProjectReport(null, true));

    expect(get).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.report).toBeNull();
  });

  it('fetches once when enabled', async () => {
    const report = fakeReport('r1');
    get.mockResolvedValue(report);

    const { result } = renderHook(() => useProjectReport('p1', true));

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/api/reports/projects/p1');
    expect(result.current.report).toBe(report);
    expect(result.current.error).toBeNull();
    expect(result.current.notFound).toBe(false);
  });

  it('starts fetching when enabled flips from false to true', async () => {
    get.mockResolvedValue(fakeReport('r1'));

    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => useProjectReport('p1', enabled),
      { initialProps: { enabled: false } }
    );
    expect(get).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await waitFor(() => expect(result.current.report).not.toBeNull());

    expect(get).toHaveBeenCalledTimes(1);
  });

  it('exposes an error state on failure', async () => {
    get.mockRejectedValue(new Error('Failed to generate project report'));

    const { result } = renderHook(() => useProjectReport('p1', true));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe('Failed to generate project report');
    expect(result.current.notFound).toBe(false);
    expect(result.current.report).toBeNull();
  });

  it('exposes an error state for a non-404 ApiError', async () => {
    get.mockRejectedValue(new apiModule.ApiError('Failed to generate project report', 500));

    const { result } = renderHook(() => useProjectReport('p1', true));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe('Failed to generate project report');
    expect(result.current.notFound).toBe(false);
  });

  it('surfaces a 404 as notFound rather than an error', async () => {
    get.mockRejectedValue(new apiModule.ApiError('Project not found', 404));

    const { result } = renderHook(() => useProjectReport('p1', true));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.notFound).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.report).toBeNull();
  });

  it('refetches on reload', async () => {
    get.mockResolvedValueOnce(fakeReport('first')).mockResolvedValueOnce(fakeReport('second'));

    const { result } = renderHook(() => useProjectReport('p1', true));
    await waitFor(() => expect(result.current.report).toEqual({ marker: 'first' }));

    act(() => {
      result.current.reload();
    });

    await waitFor(() => expect(result.current.report).toEqual({ marker: 'second' }));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('clears a previous not-found state when reload succeeds', async () => {
    get
      .mockRejectedValueOnce(new apiModule.ApiError('Project not found', 404))
      .mockResolvedValueOnce(fakeReport('ok'));

    const { result } = renderHook(() => useProjectReport('p1', true));
    await waitFor(() => expect(result.current.notFound).toBe(true));

    act(() => {
      result.current.reload();
    });

    await waitFor(() => expect(result.current.report).toEqual({ marker: 'ok' }));
    expect(result.current.notFound).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('ignores a stale response after projectId changes', async () => {
    const first = deferred<ProjectReport>();
    const second = deferred<ProjectReport>();
    get.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useProjectReport(id, true),
      { initialProps: { id: 'p1' } }
    );

    rerender({ id: 'p2' });
    expect(get).toHaveBeenNthCalledWith(2, '/api/reports/projects/p2');

    await act(async () => {
      second.resolve(fakeReport('p2'));
    });
    await waitFor(() => expect(result.current.report).toEqual({ marker: 'p2' }));

    await act(async () => {
      first.resolve(fakeReport('p1'));
    });

    expect(result.current.report).toEqual({ marker: 'p2' });
    expect(result.current.loading).toBe(false);
  });

  it('ignores a stale failure after projectId changes', async () => {
    const first = deferred<ProjectReport>();
    get.mockReturnValueOnce(first.promise).mockResolvedValueOnce(fakeReport('p2'));

    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useProjectReport(id, true),
      { initialProps: { id: 'p1' } }
    );

    rerender({ id: 'p2' });
    await waitFor(() => expect(result.current.report).toEqual({ marker: 'p2' }));

    await act(async () => {
      first.reject(new apiModule.ApiError('Project not found', 404));
    });

    expect(result.current.notFound).toBe(false);
    expect(result.current.report).toEqual({ marker: 'p2' });
  });

  it('does not update state after unmount', async () => {
    const pending = deferred<ProjectReport>();
    get.mockReturnValue(pending.promise);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { unmount } = renderHook(() => useProjectReport('p1', true));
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
      ({ enabled }: { enabled: boolean }) => useProjectReport('p1', enabled),
      { initialProps: { enabled: true } }
    );
    await waitFor(() => expect(result.current.report).not.toBeNull());

    rerender({ enabled: false });

    await waitFor(() => expect(result.current.report).toBeNull());
    expect(result.current.loading).toBe(false);
  });
});
