import { useCallback, useEffect, useState } from 'react';
import { ApiError, apiClient } from '../utils/api';
import type { ProjectReport } from '../types/reports';

/**
 * Shape returned by {@link useProjectReport}.
 *
 * Not-found is a typed, non-error state: when the backend answers 404 (the
 * project does not exist or belongs to another user) `notFound` is `true`,
 * `error` stays `null` and `report` is `null`. `error` is reserved for real
 * failures (network, 5xx, ...), so callers can render the two cases differently.
 */
export interface UseProjectReportResult {
  report: ProjectReport | null;
  loading: boolean;
  /** Message for a real failure; `null` while loading, on success and on not-found. */
  error: string | null;
  /** `true` when the report endpoint responded 404. Never set together with `error`. */
  notFound: boolean;
  /** Re-run the request. No-op while the hook is disabled or `projectId` is null. */
  reload: () => void;
}

interface ReportState {
  report: ProjectReport | null;
  loading: boolean;
  error: string | null;
  notFound: boolean;
}

const IDLE_STATE: ReportState = { report: null, loading: false, error: null, notFound: false };
const LOADING_STATE: ReportState = { report: null, loading: true, error: null, notFound: false };

const FALLBACK_ERROR = 'Failed to load project report';

/**
 * Loads the project execution report (`GET /api/reports/projects/:projectId`).
 *
 * Fetches only while `enabled` is true and `projectId` is non-null, so a page
 * hosting the report modal pays nothing until the modal is opened. The hook does
 * not read the reports feature flag itself; callers pass it as `enabled`.
 * Responses that arrive after unmount or after `projectId`/`enabled` changed
 * are ignored.
 */
export function useProjectReport(
  projectId: string | null,
  enabled: boolean
): UseProjectReportResult {
  const [state, setState] = useState<ReportState>(IDLE_STATE);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!enabled || projectId === null) {
      setState(IDLE_STATE);
      return;
    }

    let cancelled = false;
    setState(LOADING_STATE);

    apiClient
      .get<ProjectReport>(`/api/reports/projects/${encodeURIComponent(projectId)}`)
      .then((report) => {
        if (!cancelled) {
          setState({ report, loading: false, error: null, notFound: false });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          setState({ report: null, loading: false, error: null, notFound: true });
          return;
        }
        const message = err instanceof Error && err.message ? err.message : FALLBACK_ERROR;
        setState({ report: null, loading: false, error: message, notFound: false });
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, enabled, reloadToken]);

  const reload = useCallback(() => {
    setReloadToken((token) => token + 1);
  }, []);

  return { ...state, reload };
}
