import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '../utils/api';
import type { PortfolioFilters, PortfolioReport } from '../types/reports';

/**
 * Shape returned by {@link usePortfolioReport}.
 */
export interface UsePortfolioReportResult {
  report: PortfolioReport | null;
  /**
   * `true` while a request is in flight and also while a filter change is
   * waiting out the debounce, so the UI never shows a settled report for
   * filters that are about to be replaced.
   */
  loading: boolean;
  /** Message for a failure; `null` while loading and on success. */
  error: string | null;
  /** Re-run the request now (skipping any pending debounce). No-op while disabled. */
  reload: () => void;
}

export interface UsePortfolioReportOptions {
  /**
   * How long a filter change must stay unchanged before it triggers a request.
   * Defaults to {@link PORTFOLIO_REPORT_DEBOUNCE_MS}; tests inject a value and
   * drive it with fake timers.
   */
  debounceMs?: number;
}

/** Coalesces rapid filter edits (e.g. dragging a date input) into one request. */
export const PORTFOLIO_REPORT_DEBOUNCE_MS = 300;

interface ReportState {
  report: PortfolioReport | null;
  loading: boolean;
  error: string | null;
}

const IDLE_STATE: ReportState = { report: null, loading: false, error: null };
const LOADING_STATE: ReportState = { report: null, loading: true, error: null };

const FALLBACK_ERROR = 'Failed to load portfolio report';

/**
 * Query string for `GET /api/reports/portfolio`, matching the backend contract:
 * `status` is a comma-separated list, `from`/`to` are `YYYY-MM-DD`. Archived
 * projects are included only when `archived` is in `statuses`; there is no
 * separate flag. Every parameter is always sent, so the request does not
 * depend on the server's day-relative defaults.
 */
function buildQuery(filters: PortfolioFilters): string {
  const parts: string[] = [];
  if (filters.statuses.length > 0) {
    parts.push(`status=${filters.statuses.map(encodeURIComponent).join(',')}`);
  }
  parts.push(`from=${encodeURIComponent(filters.from)}`, `to=${encodeURIComponent(filters.to)}`);
  return parts.join('&');
}

/**
 * Loads the portfolio report (`GET /api/reports/portfolio`) for `filters`.
 *
 * Fetches only while `enabled` is true; the hook does not read the reports
 * feature flag itself. The first request goes out immediately on mount. After
 * that, filter changes are debounced: each change restarts a short timer and
 * only the latest filters are requested once it elapses. Responses that
 * arrive after unmount or after the filters/`enabled` changed are ignored.
 */
export function usePortfolioReport(
  filters: PortfolioFilters,
  enabled: boolean,
  options: UsePortfolioReportOptions = {}
): UsePortfolioReportResult {
  const { debounceMs = PORTFOLIO_REPORT_DEBOUNCE_MS } = options;

  const query = buildQuery(filters);
  // The query the current/last request was (or will be) made for. Starting
  // equal to `query` is what makes the first fetch immediate.
  const [settledQuery, setSettledQuery] = useState(query);
  const [state, setState] = useState<ReportState>(IDLE_STATE);
  const [reloadToken, setReloadToken] = useState(0);

  const latestQuery = useRef(query);
  latestQuery.current = query;

  useEffect(() => {
    if (query === settledQuery) {
      return;
    }
    const timer = setTimeout(() => setSettledQuery(query), debounceMs);
    return () => clearTimeout(timer);
  }, [query, settledQuery, debounceMs]);

  useEffect(() => {
    if (!enabled) {
      setState(IDLE_STATE);
      return;
    }

    let cancelled = false;
    setState(LOADING_STATE);

    apiClient
      .get<PortfolioReport>(`/api/reports/portfolio?${settledQuery}`)
      .then((report) => {
        if (!cancelled) {
          setState({ report, loading: false, error: null });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        const message = err instanceof Error && err.message ? err.message : FALLBACK_ERROR;
        setState({ report: null, loading: false, error: message });
      });

    return () => {
      cancelled = true;
    };
  }, [settledQuery, enabled, reloadToken]);

  const reload = useCallback(() => {
    setSettledQuery(latestQuery.current);
    setReloadToken((token) => token + 1);
  }, []);

  const debouncing = enabled && query !== settledQuery;

  return { ...state, loading: state.loading || debouncing, reload };
}
