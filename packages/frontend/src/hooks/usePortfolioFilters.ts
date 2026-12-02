import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { IsoDate, PortfolioFilters, ReportProjectStatus } from '../types/reports';

/**
 * Portfolio report filter state, stored in the URL query string so a view can
 * be bookmarked and re-opened (RR-3).
 *
 * URL format (identical to the backend's `GET /api/reports/portfolio` query):
 *
 *   ?status=<s1>,<s2>,...&from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * - `status`: comma-separated `ProjectStatus` values (`planning`, `active`,
 *   `on_hold`, `completed`, `archived`). There is no separate "include
 *   archived" switch: archived projects are included only when `archived` is
 *   listed (RR-2).
 * - `from` / `to`: inclusive calendar dates. A project is included when its
 *   active span overlaps `[from, to]` (D2).
 *
 * Every parameter is optional. An empty query string resolves to the D2
 * defaults: every status except `archived`, and the trailing 12 months ending
 * today (`from` = today - 12 months with the day clamped to the end of a
 * shorter month, `to` = today), exactly as the backend resolves them.
 *
 * Reading never throws: an unknown or duplicated or blank `status` entry makes
 * the status set fall back to the default; a malformed, reversed or repeated
 * date makes the whole range fall back to the default. A single supplied bound
 * takes the other bound's default literally against today, as the backend does.
 *
 * Writing always serializes the full resolved state (statuses and both dates),
 * so a bookmarked URL pins the window instead of silently re-resolving to a
 * different trailing 12 months on a later day. The only exceptions are an empty
 * status selection (the backend cannot express "no statuses", so the `status`
 * parameter is dropped and the default set applies) and `resetFilters`, which
 * clears all three parameters. Unrelated query parameters are preserved, and
 * writes replace the current history entry so dragging a date input does not
 * fill the back stack.
 */

/** Every status in `ProjectStatus` enum order (the order the backend reports them). */
export const PORTFOLIO_STATUSES: readonly ReportProjectStatus[] = [
  'planning',
  'active',
  'on_hold',
  'completed',
  'archived',
];

/** D2: archived projects are excluded unless explicitly selected. */
export const DEFAULT_PORTFOLIO_STATUSES: readonly ReportProjectStatus[] = PORTFOLIO_STATUSES.filter(
  (status) => status !== 'archived'
);

/** D2: the default window is the trailing 12 months. */
export const DEFAULT_RANGE_MONTHS = 12;

const PARAM_STATUS = 'status';
const PARAM_FROM = 'from';
const PARAM_TO = 'to';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `true` for a real `YYYY-MM-DD` calendar date (rejects `2026-02-30`). */
export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
  );
}

function toIsoDate(year: number, monthIndex: number, day: number): IsoDate {
  return [
    String(year).padStart(4, '0'),
    String(monthIndex + 1).padStart(2, '0'),
    String(day).padStart(2, '0'),
  ].join('-');
}

/** Local calendar date of `date` as `YYYY-MM-DD`. */
export function toLocalIsoDate(date: Date): IsoDate {
  return toIsoDate(date.getFullYear(), date.getMonth(), date.getDate());
}

/** `today` minus `months`, clamping the day to the last day of the target month (29 Feb -> 28 Feb). */
function monthsBefore(today: Date, months: number): IsoDate {
  const target = new Date(today.getFullYear(), today.getMonth() - months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return toIsoDate(target.getFullYear(), target.getMonth(), Math.min(today.getDate(), lastDay));
}

/** The D2 default filters as of `today`. */
export function getDefaultPortfolioFilters(today: Date): PortfolioFilters {
  return {
    statuses: [...DEFAULT_PORTFOLIO_STATUSES],
    from: monthsBefore(today, DEFAULT_RANGE_MONTHS),
    to: toLocalIsoDate(today),
  };
}

function isReportStatus(value: string): value is ReportProjectStatus {
  return (PORTFOLIO_STATUSES as readonly string[]).includes(value);
}

/** Canonical (enum) order, duplicates removed. */
function normalizeStatuses(statuses: readonly ReportProjectStatus[]): ReportProjectStatus[] {
  return PORTFOLIO_STATUSES.filter((status) => statuses.includes(status));
}

function parseStatuses(params: URLSearchParams): ReportProjectStatus[] | null {
  const values = params.getAll(PARAM_STATUS);
  if (values.length !== 1 || values[0] === '') {
    return null;
  }
  const entries = values[0].split(',').map((entry) => entry.trim());
  if (!entries.every(isReportStatus)) {
    return null;
  }
  return normalizeStatuses(entries);
}

/** `undefined` = omitted, `null` = present but unusable. */
function parseDate(params: URLSearchParams, name: string): IsoDate | null | undefined {
  const values = params.getAll(name);
  if (values.length === 0 || (values.length === 1 && values[0] === '')) {
    return undefined;
  }
  if (values.length !== 1 || !isIsoDate(values[0])) {
    return null;
  }
  return values[0];
}

/**
 * Resolves filters from a query string. Never throws; anything missing or
 * unusable falls back to the D2 defaults for `today` (see the header comment).
 */
export function parsePortfolioFilters(params: URLSearchParams, today: Date): PortfolioFilters {
  const defaults = getDefaultPortfolioFilters(today);

  const statuses = parseStatuses(params) ?? defaults.statuses;

  const rawFrom = parseDate(params, PARAM_FROM);
  const rawTo = parseDate(params, PARAM_TO);
  if (rawFrom === null || rawTo === null) {
    return { statuses, from: defaults.from, to: defaults.to };
  }
  const from = rawFrom ?? defaults.from;
  const to = rawTo ?? defaults.to;
  if (to < from) {
    return { statuses, from: defaults.from, to: defaults.to };
  }
  return { statuses, from, to };
}

/** `true` when the two filter sets select the same statuses and the same range. */
export function arePortfolioFiltersEqual(a: PortfolioFilters, b: PortfolioFilters): boolean {
  const left = normalizeStatuses(a.statuses);
  const right = normalizeStatuses(b.statuses);
  return (
    a.from === b.from &&
    a.to === b.to &&
    left.length === right.length &&
    left.every((status, index) => status === right[index])
  );
}

/**
 * Writes `filters` into `params` (in place). An empty status list removes the
 * `status` parameter, which the backend reads as the default set.
 */
function writePortfolioFilters(params: URLSearchParams, filters: PortfolioFilters): void {
  const statuses = normalizeStatuses(filters.statuses);
  if (statuses.length === 0) {
    params.delete(PARAM_STATUS);
  } else {
    params.set(PARAM_STATUS, statuses.join(','));
  }
  params.set(PARAM_FROM, filters.from);
  params.set(PARAM_TO, filters.to);
}

export interface DateRange {
  from: IsoDate;
  to: IsoDate;
}

export interface UsePortfolioFiltersOptions {
  /**
   * The date treated as "today" when resolving defaults. Defaults to the
   * current local date; tests inject a fixed value.
   */
  today?: Date;
}

export interface UsePortfolioFiltersResult {
  /** Resolved filters (URL values, or the D2 defaults where the URL is silent). */
  filters: PortfolioFilters;
  /** The D2 defaults for today; what `resetFilters` returns to. */
  defaults: PortfolioFilters;
  /** `true` when `filters` equal `defaults`, however the URL spells them. */
  isDefault: boolean;
  /**
   * Replace the status selection (stored in enum order, de-duplicated). An
   * empty list restores the default set, since "no statuses" is not expressible.
   */
  setStatuses: (statuses: readonly ReportProjectStatus[]) => void;
  /** Narrow to exactly one status (e.g. clicking a status card), keeping the range. */
  narrowToStatus: (status: ReportProjectStatus) => void;
  /**
   * Replace the date range. Returns `false` and leaves the URL untouched when a
   * bound is not a real `YYYY-MM-DD` date or `to` is before `from`.
   */
  setDateRange: (range: DateRange) => boolean;
  /** Clear status and range from the URL, returning to the defaults. */
  resetFilters: () => void;
}

/** See the header comment for the URL format and fallback rules. */
export function usePortfolioFilters(
  options: UsePortfolioFiltersOptions = {}
): UsePortfolioFiltersResult {
  const [searchParams, setSearchParams] = useSearchParams();

  const todayIso = toLocalIsoDate(options.today ?? new Date());
  const search = searchParams.toString();

  const { filters, defaults, isDefault } = useMemo(() => {
    // `todayIso` is a local calendar date; rebuilding from it keeps the memo
    // key a plain string while resolving the same defaults.
    const [year, month, day] = todayIso.split('-').map(Number);
    const today = new Date(year, month - 1, day);
    const resolvedDefaults = getDefaultPortfolioFilters(today);
    const resolved = parsePortfolioFilters(new URLSearchParams(search), today);
    return {
      filters: resolved,
      defaults: resolvedDefaults,
      isDefault: arePortfolioFiltersEqual(resolved, resolvedDefaults),
    };
  }, [search, todayIso]);

  const update = useCallback(
    (change: (current: PortfolioFilters) => PortfolioFilters) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          const [year, month, day] = todayIso.split('-').map(Number);
          const current = parsePortfolioFilters(previous, new Date(year, month - 1, day));
          writePortfolioFilters(next, change(current));
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams, todayIso]
  );

  const setStatuses = useCallback(
    (statuses: readonly ReportProjectStatus[]) => {
      update((current) => ({ ...current, statuses: normalizeStatuses(statuses) }));
    },
    [update]
  );

  const narrowToStatus = useCallback(
    (status: ReportProjectStatus) => {
      update((current) => ({ ...current, statuses: normalizeStatuses([status]) }));
    },
    [update]
  );

  const setDateRange = useCallback(
    (range: DateRange): boolean => {
      if (!isIsoDate(range.from) || !isIsoDate(range.to) || range.to < range.from) {
        return false;
      }
      update((current) => ({ ...current, from: range.from, to: range.to }));
      return true;
    },
    [update]
  );

  const resetFilters = useCallback(() => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete(PARAM_STATUS);
        next.delete(PARAM_FROM);
        next.delete(PARAM_TO);
        return next;
      },
      { replace: true }
    );
  }, [setSearchParams]);

  return { filters, defaults, isDefault, setStatuses, narrowToStatus, setDateRange, resetFilters };
}
