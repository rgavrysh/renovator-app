import React from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '../ui/Checkbox';
import { Input } from '../ui/Input';
import { PORTFOLIO_STATUSES } from '../../hooks/usePortfolioFilters';
import type { DateRange } from '../../hooks/usePortfolioFilters';
import type { PortfolioFilters, ReportProjectStatus } from '../../types/reports';
import { formatDate } from '../../utils/date';

export interface PortfolioFilterBarProps {
  /** The resolved filters currently applied to the report (URL values or the D2 defaults). */
  filters: PortfolioFilters;
  /** `true` when `filters` equal the D2 defaults; the range caption then names the default window. */
  isDefault: boolean;
  /**
   * Replace the status selection. An empty list means "restore the default
   * set" (`usePortfolioFilters.setStatuses`), because the backend cannot
   * express "no statuses".
   */
  onStatusesChange: (statuses: ReportProjectStatus[]) => void;
  /**
   * Apply a date range. Returns `false` when the range was rejected (a blank
   * or malformed bound, or `to` before `from`) and nothing was applied
   * (`usePortfolioFilters.setDateRange`).
   */
  onDateRangeChange: (range: DateRange) => boolean;
}

const ARCHIVED: ReportProjectStatus = 'archived';

/**
 * Filter controls for the portfolio report (RR-2): a status multi-select over
 * the five `ProjectStatus` values and a from/to date range.
 *
 * This is a controlled component with no filter state of its own beyond the
 * in-progress text of the two date inputs. It is wired to `usePortfolioFilters`
 * by the page, and that single filter set drives the single
 * `usePortfolioReport` payload every panel renders from, so no panel can hold
 * a filter of its own (RR-3).
 *
 * Archived is excluded by default (RR-2); the unchecked box carries an explicit
 * "excluded by default" hint so that default is visible rather than implicit.
 * The range inputs are always filled with concrete dates (the trailing 12
 * months on first load, D2), never empty.
 *
 * Invalid range input (cleared, or an end before the start) is never sent up
 * as a filter change: the typed value stays in the input, an inline message is
 * shown, and the applied filters (and so the request) stay as they were until
 * the range is valid again.
 */
export const PortfolioFilterBar: React.FC<PortfolioFilterBarProps> = ({
  filters,
  isDefault,
  onStatusesChange,
  onDateRangeChange,
}) => {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = React.useState<DateRange>({ from: filters.from, to: filters.to });
  const [rangeInvalid, setRangeInvalid] = React.useState(false);

  // Follow the applied range (URL navigation, a status-card click, a reset).
  React.useEffect(() => {
    setDraft({ from: filters.from, to: filters.to });
    setRangeInvalid(false);
  }, [filters.from, filters.to]);

  const toggleStatus = (status: ReportProjectStatus, checked: boolean) => {
    const selected = PORTFOLIO_STATUSES.filter((candidate) =>
      candidate === status ? checked : filters.statuses.includes(candidate)
    );
    onStatusesChange([...selected]);
  };

  const changeRange = (change: Partial<DateRange>) => {
    const next = { ...draft, ...change };
    setDraft(next);
    setRangeInvalid(!onDateRangeChange(next));
  };

  const applied = {
    from: formatDate(filters.from, i18n.language),
    to: formatDate(filters.to, i18n.language),
  };
  const rangeHintId = React.useId();
  const rangeErrorId = React.useId();
  const describedBy = rangeInvalid ? `${rangeHintId} ${rangeErrorId}` : rangeHintId;

  return (
    <div data-testid="portfolio-filter-bar" className="flex flex-col gap-6 md:flex-row md:gap-10">
      <fieldset data-testid="portfolio-filter-statuses">
        <legend className="mb-1.5 text-ui-sm font-medium text-gray-700">
          {t('reports.portfolio.filters.statusLegend')}
        </legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {PORTFOLIO_STATUSES.map((status) => {
            const checked = filters.statuses.includes(status);
            return (
              <Checkbox
                key={status}
                label={t(`projectStatus.${status}`)}
                checked={checked}
                onChange={(event) => toggleStatus(status, event.target.checked)}
                helperText={
                  status === ARCHIVED && !checked
                    ? t('reports.portfolio.filters.archivedExcluded')
                    : undefined
                }
              />
            );
          })}
        </div>
      </fieldset>

      <fieldset data-testid="portfolio-filter-range">
        <legend className="mb-1.5 text-ui-sm font-medium text-gray-700">
          {t('reports.portfolio.filters.rangeLegend')}
        </legend>
        <div className="flex flex-wrap items-start gap-3">
          <Input
            type="date"
            size="sm"
            label={t('reports.portfolio.filters.from')}
            value={draft.from}
            onChange={(event) => changeRange({ from: event.target.value })}
            aria-invalid={rangeInvalid}
            aria-describedby={describedBy}
          />
          <Input
            type="date"
            size="sm"
            label={t('reports.portfolio.filters.to')}
            value={draft.to}
            onChange={(event) => changeRange({ to: event.target.value })}
            aria-invalid={rangeInvalid}
            aria-describedby={describedBy}
          />
        </div>
        <p
          id={rangeHintId}
          data-testid="portfolio-filter-range-caption"
          className="mt-1.5 text-ui-sm text-gray-500"
        >
          {isDefault
            ? t('reports.portfolio.filters.rangeDefault', applied)
            : t('reports.portfolio.filters.rangeApplied', applied)}{' '}
          {t('reports.portfolio.filters.overlapHint')}
        </p>
        {rangeInvalid && (
          <p
            id={rangeErrorId}
            role="alert"
            data-testid="portfolio-filter-range-error"
            className="mt-1.5 text-ui-sm text-red-600"
          >
            {t('reports.portfolio.filters.invalidRange')}
          </p>
        )}
      </fieldset>
    </div>
  );
};
