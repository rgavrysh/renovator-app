import { Repository } from 'typeorm';
import { AppDataSource } from '../config/database';
import { Project, ProjectStatus } from '../entities/Project';
import { Budget } from '../entities/Budget';
import type {
  IsoDate,
  PortfolioFilters,
  PortfolioKpis,
  PortfolioReport,
  ProjectBubblePoint,
  ReportProjectStatus,
  StatusSummaryRow,
} from './reports/contracts';
import {
  averageCostPerSqm,
  classifyCohort,
  computeCohortStats,
  computeDeviations,
} from './reports/metrics/cohorts';
import type { CohortProjectInput } from './reports/metrics/cohorts';
import type { MoneyInput } from './reports/metrics/money';
import { projectDurationDays, scheduleVarianceDays } from './reports/metrics/schedule';

// UUID validation regex (same convention as ProjectService)
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUUID(id: string): boolean {
  return UUID_REGEX.test(id);
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `true` for a real `YYYY-MM-DD` calendar date (rejects `2026-02-30`). */
function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string') {
    return false;
  }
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

/** Local calendar date of a `Date` as `YYYY-MM-DD` (same convention as ProjectReportService). */
function toLocalIsoDate(value: Date): IsoDate {
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${value.getFullYear()}-${month}-${day}`;
}

/** Coerces a pg `decimal` (string) or number to a finite number; absent values are 0. */
function toAmount(value: MoneyInput): number {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

/** Rounds a sum of cent-precision amounts to cents, removing float noise (and `-0`). */
function roundMoney(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/** A positive, finite area, or `null` (the "no area recorded" bucket, DM-1). */
function toArea(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const area = Number(value);
  return Number.isFinite(area) && area > 0 ? area : null;
}

/** One lean row per filtered project: only the columns the report needs. */
interface PortfolioRow {
  id: string;
  name: string;
  clientName: string | null;
  status: ReportProjectStatus;
  areaSqm: string | number | null;
  startDate: IsoDate;
  estimatedEndDate: IsoDate | null;
  actualEndDate: IsoDate | null;
  totalActual: string | number | null;
}

const COMPLETED: ReportProjectStatus = 'completed';

export class PortfolioReportService {
  private projectRepository: Repository<Project>;

  /**
   * @param now Clock, injectable so tests are deterministic. The metric
   *   modules never read the clock; this is the only place "today" comes from.
   */
  constructor(private readonly now: () => Date = () => new Date()) {
    this.projectRepository = AppDataSource.getRepository(Project);
  }

  /**
   * Builds the renovator portfolio report (RR-2, RR-4..RR-8, RR-10).
   *
   * Read-only (X-7) and always owner-scoped (X-5): `ownerId` is required. A
   * malformed `ownerId` cannot own any project, so it yields an empty report,
   * indistinguishable from an owner with no matching projects.
   *
   * Projects flagged `excludeFromReporting` are removed in the query, before any
   * figure is derived, so every panel and every cohort baseline sees the same
   * project set (DM-7, RR-10).
   *
   * Cost is bounded in the number of queries: ONE statement returns one lean row
   * per project (no entity hydration, no per-project follow-up queries). The
   * statistics are then delegated to the pure T14 functions.
   *
   * @throws RangeError when `filters.from` or `filters.to` is not a real
   *   `YYYY-MM-DD` date (a caller bug; the route validates user input).
   */
  async getPortfolioReport(ownerId: string, filters: PortfolioFilters): Promise<PortfolioReport> {
    if (!isIsoDate(filters.from) || !isIsoDate(filters.to)) {
      throw new RangeError('Portfolio filters require valid YYYY-MM-DD from and to dates');
    }

    const today = toLocalIsoDate(this.now());
    const rows =
      isValidUUID(ownerId) && filters.statuses.length > 0
        ? await this.loadProjectRows(ownerId, filters, today)
        : [];

    return this.buildReport(rows, filters, today);
  }

  /**
   * The filtered project set (RR-2, D2, RR-10), in a single query.
   *
   * Overlap (D2): a project is included when `start <= to` and `end >= from`,
   * both bounds inclusive, where `end` is `actual_end_date` for a completed
   * project and today otherwise. The end is never earlier than the start, so a
   * project that has not started yet (or one with an end before its start) is a
   * one-day span at its start date.
   *
   * A completed project with no `actual_end_date` falls back to its
   * `estimated_end_date` for the span only. PROVISIONAL: the plan does not say
   * what the span of such a project is (open question for the maintainer).
   */
  private async loadProjectRows(
    ownerId: string,
    filters: PortfolioFilters,
    today: IsoDate
  ): Promise<PortfolioRow[]> {
    const spanEnd =
      'GREATEST(project.startDate, CASE WHEN project.status = :completed ' +
      'THEN COALESCE(project.actualEndDate, project.estimatedEndDate) ' +
      'ELSE CAST(:today AS date) END)';

    const raw = await this.projectRepository
      .createQueryBuilder('project')
      .leftJoin(Budget, 'budget', 'budget.projectId = project.id')
      .select('project.id', 'id')
      .addSelect('project.name', 'name')
      .addSelect('project.clientName', 'clientName')
      .addSelect('project.status', 'status')
      .addSelect('project.areaSqm', 'areaSqm')
      .addSelect('CAST(project.startDate AS text)', 'startDate')
      .addSelect('CAST(project.estimatedEndDate AS text)', 'estimatedEndDate')
      .addSelect('CAST(project.actualEndDate AS text)', 'actualEndDate')
      .addSelect('budget.totalActual', 'totalActual')
      .where('project.ownerId = :ownerId', { ownerId })
      .andWhere('project.excludeFromReporting = false')
      .andWhere('project.status IN (:...statuses)', { statuses: [...new Set(filters.statuses)] })
      .andWhere('project.startDate <= CAST(:to AS date)', { to: filters.to })
      .andWhere(`${spanEnd} >= CAST(:from AS date)`, {
        from: filters.from,
        completed: ProjectStatus.COMPLETED,
        today,
      })
      .orderBy('project.startDate', 'ASC')
      .addOrderBy('project.name', 'ASC')
      .addOrderBy('project.id', 'ASC')
      .getRawMany<PortfolioRow>();

    return raw;
  }

  private buildReport(
    rows: PortfolioRow[],
    filters: PortfolioFilters,
    today: IsoDate
  ): PortfolioReport {
    // One CohortProjectInput per project (T14 design): the single input to the
    // cohort stats, the deviations and the RR-5 cost-per-sq.m. KPI, so they
    // share one definition.
    const inputs: CohortProjectInput[] = rows.map((row) => ({
      status: row.status,
      areaSqm: row.areaSqm,
      totalActual: roundMoney(toAmount(row.totalActual)),
      durationDays: this.durationOf(row, today),
    }));

    const cohorts = computeCohortStats(inputs);

    const points = rows.map((row, index): ProjectBubblePoint => ({
      projectId: row.id,
      name: row.name,
      clientName: row.clientName ?? null,
      status: row.status,
      areaSqm: toArea(row.areaSqm),
      totalActual: inputs[index].totalActual as number,
      durationDays: inputs[index].durationDays,
      cohort: classifyCohort(row.areaSqm),
      deviation: computeDeviations(inputs[index], cohorts),
    }));

    return {
      filters: { statuses: [...filters.statuses], from: filters.from, to: filters.to },
      kpis: this.buildKpis(rows, inputs),
      statusSummary: this.buildStatusSummary(rows, filters.statuses),
      // RR-6, DM-1: area-less projects are listed separately, never dropped.
      // Everything above was computed from ALL filtered projects, so they
      // still count in the status summary, totals and the unknown cohort.
      projects: points.filter((point) => point.areaSqm !== null),
      projectsWithoutArea: points.filter((point) => point.areaSqm === null),
      cohorts,
    };
  }

  /**
   * §3 project duration through T11. A completed project with no
   * `actual_end_date` gets `null` rather than "today - start", which would grow
   * every day (T14 note). Not-yet-started projects (negative) get `null`.
   */
  private durationOf(row: PortfolioRow, today: IsoDate): number | null {
    const completed = row.status === COMPLETED;
    if (completed && !row.actualEndDate) {
      return null;
    }
    const days = projectDurationDays(row.startDate, completed ? row.actualEndDate : null, today);
    return days !== null && days >= 0 ? days : null;
  }

  /** RR-5. */
  private buildKpis(rows: PortfolioRow[], inputs: CohortProjectInput[]): PortfolioKpis {
    let totalActualCost = 0;
    for (const input of inputs) {
      totalActualCost += toAmount(input.totalActual);
    }

    // On-time: completed projects with an actual end date, on or before the
    // estimated end date. A completed project with no actual end date cannot be
    // judged and is left out of both numerator and denominator.
    let judged = 0;
    let onTime = 0;
    for (const row of rows) {
      if (row.status !== COMPLETED || !row.actualEndDate) {
        continue;
      }
      const lateness = scheduleVarianceDays(row.estimatedEndDate, row.actualEndDate);
      if (lateness === null) {
        continue;
      }
      judged += 1;
      if (lateness <= 0) {
        onTime += 1;
      }
    }

    return {
      activeProjectCount: rows.filter((row) => row.status === ProjectStatus.ACTIVE).length,
      totalActualCost: roundMoney(totalActualCost),
      averageCostPerSqm: averageCostPerSqm(inputs),
      onTimeCompletionRate: judged === 0 ? null : (onTime / judged) * 100,
    };
  }

  /** RR-4: one row per selected status, in enum order, zeros included. */
  private buildStatusSummary(
    rows: PortfolioRow[],
    statuses: ReportProjectStatus[]
  ): StatusSummaryRow[] {
    const selected = new Set<ReportProjectStatus>(statuses);
    return Object.values(ProjectStatus)
      .filter((status) => selected.has(status))
      .map((status) => {
        const members = rows.filter((row) => row.status === status);
        return {
          status,
          projectCount: members.length,
          totalValue: roundMoney(members.reduce((sum, row) => sum + toAmount(row.totalActual), 0)),
        };
      });
  }
}
