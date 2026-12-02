import { createElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import {
  DEFAULT_PORTFOLIO_STATUSES,
  getDefaultPortfolioFilters,
  usePortfolioFilters,
} from './usePortfolioFilters';

// 2026-11-29 -> trailing 12 months starts 2025-11-29.
const TODAY = new Date(2026, 10, 29);
const DEFAULT_FROM = '2025-11-29';
const DEFAULT_TO = '2026-11-29';

function renderFilters(initialEntry = '/reports') {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(MemoryRouter, { initialEntries: [initialEntry] }, children);
  return renderHook(
    () => ({
      api: usePortfolioFilters({ today: TODAY }),
      location: useLocation(),
    }),
    { wrapper }
  );
}

function searchOf(result: { current: { location: { search: string } } }): URLSearchParams {
  return new URLSearchParams(result.current.location.search);
}

describe('usePortfolioFilters', () => {
  it('resolves an empty query string to a trailing 12 month range', () => {
    const { result } = renderFilters('/reports');

    expect(result.current.api.filters).toEqual({
      statuses: ['planning', 'active', 'on_hold', 'completed'],
      from: DEFAULT_FROM,
      to: DEFAULT_TO,
    });
    expect(result.current.api.filters.statuses).not.toContain('archived');
    expect(result.current.api.isDefault).toBe(true);
    // Reading never rewrites the URL.
    expect(result.current.location.search).toBe('');
  });

  it('clamps the default start to the end of a shorter month', () => {
    const defaults = getDefaultPortfolioFilters(new Date(2028, 1, 29));

    expect(defaults.from).toBe('2027-02-28');
    expect(defaults.to).toBe('2028-02-29');
  });

  it('hydrates filters from the URL on mount', () => {
    const { result } = renderFilters(
      '/reports?status=archived,active&from=2024-01-01&to=2024-06-30'
    );

    expect(result.current.api.filters).toEqual({
      statuses: ['active', 'archived'],
      from: '2024-01-01',
      to: '2024-06-30',
    });
    expect(result.current.api.isDefault).toBe(false);
  });

  it('serializes status and range into the URL', () => {
    const { result } = renderFilters('/reports');

    act(() => {
      result.current.api.setStatuses(['completed', 'active']);
    });
    expect(searchOf(result).get('status')).toBe('active,completed');
    expect(result.current.api.filters.statuses).toEqual(['active', 'completed']);

    let accepted = false;
    act(() => {
      accepted = result.current.api.setDateRange({ from: '2025-01-01', to: '2025-03-31' });
    });
    expect(accepted).toBe(true);
    expect(searchOf(result).get('from')).toBe('2025-01-01');
    expect(searchOf(result).get('to')).toBe('2025-03-31');
    expect(searchOf(result).get('status')).toBe('active,completed');
    expect(result.current.api.filters).toEqual({
      statuses: ['active', 'completed'],
      from: '2025-01-01',
      to: '2025-03-31',
    });
    expect(result.current.api.isDefault).toBe(false);
  });

  it('pins the resolved range into the URL when only the statuses change', () => {
    const { result } = renderFilters('/reports');

    act(() => {
      result.current.api.setStatuses(['planning']);
    });

    expect(searchOf(result).get('from')).toBe(DEFAULT_FROM);
    expect(searchOf(result).get('to')).toBe(DEFAULT_TO);
  });

  it('falls back to defaults for an unparseable range', () => {
    const { result } = renderFilters('/reports?from=not-a-date&to=2025-13-45');

    expect(result.current.api.filters.from).toBe(DEFAULT_FROM);
    expect(result.current.api.filters.to).toBe(DEFAULT_TO);
    expect(result.current.api.isDefault).toBe(true);
  });

  it('falls back to the default range when one bound is malformed, keeping valid statuses', () => {
    const { result } = renderFilters('/reports?status=active&from=2025-02-30&to=2025-06-01');

    expect(result.current.api.filters).toEqual({
      statuses: ['active'],
      from: DEFAULT_FROM,
      to: DEFAULT_TO,
    });
  });

  it('falls back to the default range for a reversed range', () => {
    const { result } = renderFilters('/reports?from=2025-06-01&to=2025-01-01');

    expect(result.current.api.filters.from).toBe(DEFAULT_FROM);
    expect(result.current.api.filters.to).toBe(DEFAULT_TO);
  });

  it('applies the default to the omitted bound when only one is supplied', () => {
    const { result } = renderFilters('/reports?from=2026-01-15');

    expect(result.current.api.filters.from).toBe('2026-01-15');
    expect(result.current.api.filters.to).toBe(DEFAULT_TO);
  });

  it.each([
    ['an unknown status', '/reports?status=active,bogus'],
    ['a blank status entry', '/reports?status=active,,planning'],
    ['an empty status', '/reports?status='],
    ['a repeated status parameter', '/reports?status=active&status=planning'],
  ])('falls back to the default statuses for %s', (_label, entry) => {
    const { result } = renderFilters(entry);

    expect(result.current.api.filters.statuses).toEqual([...DEFAULT_PORTFOLIO_STATUSES]);
  });

  it('ignores unrelated and unknown parameters', () => {
    const { result } = renderFilters('/reports?foo=bar&sort=cost');

    expect(result.current.api.isDefault).toBe(true);
  });

  it('keeps unrelated parameters when writing filters', () => {
    const { result } = renderFilters('/reports?foo=bar');

    act(() => {
      result.current.api.setStatuses(['active']);
    });

    expect(searchOf(result).get('foo')).toBe('bar');
    expect(searchOf(result).get('status')).toBe('active');
  });

  it('de-duplicates statuses and writes them in enum order', () => {
    const { result } = renderFilters('/reports');

    act(() => {
      result.current.api.setStatuses(['archived', 'planning', 'archived']);
    });

    expect(searchOf(result).get('status')).toBe('planning,archived');
  });

  it('restores the default statuses when the selection is cleared', () => {
    const { result } = renderFilters('/reports?status=active');

    act(() => {
      result.current.api.setStatuses([]);
    });

    expect(searchOf(result).has('status')).toBe(false);
    expect(result.current.api.filters.statuses).toEqual([...DEFAULT_PORTFOLIO_STATUSES]);
  });

  it('narrows to a single status and keeps the range', () => {
    const { result } = renderFilters('/reports?from=2025-01-01&to=2025-03-31');

    act(() => {
      result.current.api.narrowToStatus('on_hold');
    });

    expect(result.current.api.filters).toEqual({
      statuses: ['on_hold'],
      from: '2025-01-01',
      to: '2025-03-31',
    });
    expect(searchOf(result).get('status')).toBe('on_hold');
  });

  it('rejects an invalid or reversed range without touching the URL', () => {
    const { result } = renderFilters('/reports');

    let accepted = true;
    act(() => {
      accepted = result.current.api.setDateRange({ from: '2025-06-01', to: '2025-01-01' });
    });
    expect(accepted).toBe(false);

    act(() => {
      accepted = result.current.api.setDateRange({ from: 'nope', to: '2025-01-01' });
    });
    expect(accepted).toBe(false);

    expect(result.current.location.search).toBe('');
  });

  it('accepts a single-day range', () => {
    const { result } = renderFilters('/reports');

    act(() => {
      result.current.api.setDateRange({ from: '2025-06-01', to: '2025-06-01' });
    });

    expect(result.current.api.filters.from).toBe('2025-06-01');
    expect(result.current.api.filters.to).toBe('2025-06-01');
  });

  it('resets to the defaults and clears the URL parameters', () => {
    const { result } = renderFilters('/reports?foo=bar&status=archived&from=2024-01-01&to=2024-02-01');
    expect(result.current.api.isDefault).toBe(false);

    act(() => {
      result.current.api.resetFilters();
    });

    expect(result.current.location.search).toBe('?foo=bar');
    expect(result.current.api.filters).toEqual(result.current.api.defaults);
    expect(result.current.api.isDefault).toBe(true);
  });

  it('reports isDefault when the URL spells out the default values', () => {
    const { result } = renderFilters(
      `/reports?status=planning,active,on_hold,completed&from=${DEFAULT_FROM}&to=${DEFAULT_TO}`
    );

    expect(result.current.api.isDefault).toBe(true);
  });

  it('reports not-default when archived is selected', () => {
    const { result } = renderFilters('/reports');

    act(() => {
      result.current.api.setStatuses([...DEFAULT_PORTFOLIO_STATUSES, 'archived']);
    });

    expect(result.current.api.isDefault).toBe(false);
  });

  it('keeps the filters object stable across unrelated re-renders', () => {
    const { result, rerender } = renderFilters('/reports');
    const first = result.current.api.filters;

    rerender();

    expect(result.current.api.filters).toBe(first);
  });
});
