import { describe, test, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import { Repository } from 'typeorm';
import { AppDataSource } from '../config/database';
import { PortfolioReportService } from './PortfolioReportService';
import { User } from '../entities/User';
import { Project, ProjectStatus } from '../entities/Project';
import { Budget } from '../entities/Budget';
import type { PortfolioFilters } from './reports/contracts';
import { averageCostPerSqm, computeCohortStats } from './reports/metrics/cohorts';

// Local noon on 2026-06-15, so the local calendar date is 2026-06-15 in any timezone.
const TODAY = new Date(2026, 5, 15, 12, 0, 0);

const ALL_BUT_ARCHIVED: PortfolioFilters['statuses'] = ['planning', 'active', 'on_hold', 'completed'];
const ALL_STATUSES: PortfolioFilters['statuses'] = [...ALL_BUT_ARCHIVED, 'archived'];

const YEAR_2026: PortfolioFilters = {
  statuses: ALL_BUT_ARCHIVED,
  from: '2026-01-01',
  to: '2026-12-31',
};

/** `date` columns accept `YYYY-MM-DD` strings; the entity types them as `Date`. */
const day = (value: string): Date => value as unknown as Date;

describe('PortfolioReportService', () => {
  let service: PortfolioReportService;
  let owner: User;
  let otherUser: User;

  const projectRepo = () => AppDataSource.getRepository(Project);
  const budgetRepo = () => AppDataSource.getRepository(Budget);

  async function createUser(label: string): Promise<User> {
    const repo = AppDataSource.getRepository(User);
    return repo.save(
      repo.create({
        email: `portfolio-report-${label}-${randomUUID()}@example.com`,
        firstName: 'Portfolio',
        lastName: label,
        idpUserId: `portfolio-report-${label}-${randomUUID()}`,
      })
    );
  }

  interface SeedOptions {
    totalActual?: number;
    noBudget?: boolean;
  }

  async function seedProject(
    overrides: Partial<Project> = {},
    options: SeedOptions = {}
  ): Promise<Project> {
    const project = await projectRepo().save(
      projectRepo().create({
        name: 'Portfolio Project',
        clientName: 'Portfolio Client',
        startDate: day('2026-02-01'),
        estimatedEndDate: day('2026-08-01'),
        ownerId: owner.id,
        status: ProjectStatus.ACTIVE,
        ...overrides,
      })
    );
    if (!options.noBudget) {
      await budgetRepo().save(
        budgetRepo().create({ projectId: project.id, totalActual: options.totalActual ?? 0 })
      );
    }
    return project;
  }

  async function ids(filters: PortfolioFilters = YEAR_2026): Promise<string[]> {
    const report = await service.getPortfolioReport(owner.id, filters);
    return [...report.projects, ...report.projectsWithoutArea].map((point) => point.projectId);
  }

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }
    service = new PortfolioReportService(() => TODAY);
    owner = await createUser('owner');
    otherUser = await createUser('other');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    // Isolate every test: each one starts from an empty portfolio.
    await projectRepo().delete({ ownerId: owner.id });
    await projectRepo().delete({ ownerId: otherUser.id });
  });

  afterAll(async () => {
    if (AppDataSource.isInitialized) {
      await projectRepo().delete({ ownerId: owner.id });
      await projectRepo().delete({ ownerId: otherUser.id });
      const userRepo = AppDataSource.getRepository(User);
      await userRepo.delete({ id: owner.id });
      await userRepo.delete({ id: otherUser.id });
      await AppDataSource.destroy();
    }
  });

  describe('owner scoping (X-5)', () => {
    test('never returns a project owned by another user', async () => {
      const mine = await seedProject({ name: 'Mine', areaSqm: 60 }, { totalActual: 100 });
      const theirs = await seedProject(
        { name: 'Theirs', areaSqm: 60, ownerId: otherUser.id },
        { totalActual: 9999 }
      );

      const report = await service.getPortfolioReport(owner.id, YEAR_2026);
      const reported = report.projects.map((point) => point.projectId);
      expect(reported).toContain(mine.id);
      expect(reported).not.toContain(theirs.id);
      expect(report.kpis.totalActualCost).toBe(100);

      const theirReport = await service.getPortfolioReport(otherUser.id, YEAR_2026);
      expect(theirReport.projects.map((point) => point.projectId)).toEqual([theirs.id]);
    });

    test('returns an empty report for a malformed owner id', async () => {
      await seedProject();
      const report = await service.getPortfolioReport('not-a-uuid', YEAR_2026);
      expect(report.projects).toEqual([]);
      expect(report.projectsWithoutArea).toEqual([]);
    });
  });

  describe('query shape (X-4)', () => {
    test('issues a bounded number of queries regardless of project count', async () => {
      const countQueries = async (): Promise<number> => {
        const spy = vi.spyOn(PostgresQueryRunner.prototype, 'query');
        await service.getPortfolioReport(owner.id, YEAR_2026);
        const calls = spy.mock.calls.length;
        spy.mockRestore();
        return calls;
      };

      await seedProject({ name: 'One', areaSqm: 60 }, { totalActual: 10 });
      const withOne = await countQueries();

      for (let i = 0; i < 8; i += 1) {
        await seedProject(
          { name: `Extra ${i}`, areaSqm: 40 + i, status: ProjectStatus.COMPLETED, actualEndDate: day('2026-05-01') },
          { totalActual: 100 * i }
        );
      }
      const withNine = await countQueries();

      expect(withOne).toBeGreaterThan(0); // the spy is actually observing queries
      expect(withNine).toBe(withOne);
      expect(withNine).toBeLessThanOrEqual(2);
    });
  });

  describe('date-range overlap (D2)', () => {
    const range: PortfolioFilters = {
      statuses: ALL_BUT_ARCHIVED,
      from: '2026-03-01',
      to: '2026-04-30',
    };

    test('includes a project whose span straddles the range start', async () => {
      const project = await seedProject({
        startDate: day('2026-01-15'),
        status: ProjectStatus.COMPLETED,
        actualEndDate: day('2026-03-10'),
      });
      expect(await ids(range)).toEqual([project.id]);
    });

    test('includes a long-running project that spans the entire range', async () => {
      const project = await seedProject({
        startDate: day('2025-06-01'),
        status: ProjectStatus.ACTIVE, // still running: span ends today (2026-06-15)
      });
      expect(await ids(range)).toEqual([project.id]);
    });

    test('excludes a project that ended before the range began', async () => {
      await seedProject({
        startDate: day('2025-10-01'),
        status: ProjectStatus.COMPLETED,
        actualEndDate: day('2026-02-28'),
      });
      expect(await ids(range)).toEqual([]);
    });

    test('excludes a project that starts after the range ends', async () => {
      await seedProject({ startDate: day('2026-05-01'), status: ProjectStatus.ACTIVE });
      expect(await ids(range)).toEqual([]);
    });

    test('treats both range bounds as inclusive', async () => {
      const endsOnFrom = await seedProject({
        name: 'Ends on from',
        startDate: day('2026-01-01'),
        status: ProjectStatus.COMPLETED,
        actualEndDate: day('2026-03-01'),
      });
      const startsOnTo = await seedProject({
        name: 'Starts on to',
        startDate: day('2026-04-30'),
        status: ProjectStatus.PLANNING,
      });
      expect(new Set(await ids(range))).toEqual(new Set([endsOnFrom.id, startsOnTo.id]));
    });

    test('uses today as the span end for a project that is not completed', async () => {
      const project = await seedProject({ startDate: day('2026-02-01'), status: ProjectStatus.ON_HOLD });
      // Today is 2026-06-15: a range that ended before today still overlaps via the start.
      expect(await ids({ ...range, from: '2026-06-10', to: '2026-06-20' })).toEqual([project.id]);
      // A range entirely after today does not.
      expect(await ids({ ...range, from: '2026-06-16', to: '2026-07-20' })).toEqual([]);
    });
  });

  describe('status filter (RR-2)', () => {
    test('excludes archived projects by default', async () => {
      const active = await seedProject({ name: 'Active', areaSqm: 60 });
      await seedProject({ name: 'Archived', areaSqm: 60, status: ProjectStatus.ARCHIVED });

      const report = await service.getPortfolioReport(owner.id, YEAR_2026);
      expect(report.projects.map((point) => point.projectId)).toEqual([active.id]);
      expect(report.statusSummary.map((row) => row.status)).not.toContain('archived');
    });

    test('includes archived projects when the status filter names them', async () => {
      const archived = await seedProject({ name: 'Archived', areaSqm: 60, status: ProjectStatus.ARCHIVED });

      const report = await service.getPortfolioReport(owner.id, {
        ...YEAR_2026,
        statuses: ['archived'],
      });
      expect(report.projects.map((point) => point.projectId)).toEqual([archived.id]);
    });

    test('returns nothing for an empty status list', async () => {
      await seedProject();
      const report = await service.getPortfolioReport(owner.id, { ...YEAR_2026, statuses: [] });
      expect(report.projects).toEqual([]);
      expect(report.projectsWithoutArea).toEqual([]);
      expect(report.statusSummary).toEqual([]);
    });
  });

  describe('status summary (RR-4)', () => {
    test('returns counts and total portfolio value per status', async () => {
      await seedProject({ status: ProjectStatus.ACTIVE }, { totalActual: 100.25 });
      await seedProject({ status: ProjectStatus.ACTIVE }, { totalActual: 200.5 });
      await seedProject({ status: ProjectStatus.PLANNING }, { totalActual: 50 });
      await seedProject({ status: ProjectStatus.ON_HOLD }, { noBudget: true });

      const { statusSummary } = await service.getPortfolioReport(owner.id, YEAR_2026);

      expect(statusSummary).toEqual([
        { status: 'planning', projectCount: 1, totalValue: 50 },
        { status: 'active', projectCount: 2, totalValue: 300.75 },
        { status: 'on_hold', projectCount: 1, totalValue: 0 },
        { status: 'completed', projectCount: 0, totalValue: 0 },
      ]);
    });

    test('lists only the selected statuses, in enum order', async () => {
      await seedProject({ status: ProjectStatus.ACTIVE });
      const { statusSummary } = await service.getPortfolioReport(owner.id, {
        ...YEAR_2026,
        statuses: ['completed', 'active'],
      });
      expect(statusSummary.map((row) => row.status)).toEqual(['active', 'completed']);
    });
  });

  describe('KPIs (RR-5)', () => {
    test('counts active projects and sums total actual cost, including unassigned cost (D5)', async () => {
      await seedProject({ status: ProjectStatus.ACTIVE }, { totalActual: 1000 });
      await seedProject({ status: ProjectStatus.PLANNING }, { totalActual: 250 });
      await seedProject({ status: ProjectStatus.ON_HOLD }, { noBudget: true });

      const { kpis } = await service.getPortfolioReport(owner.id, YEAR_2026);

      expect(kpis.activeProjectCount).toBe(1);
      expect(kpis.totalActualCost).toBe(1250);
    });

    test('excludes projects without an area from average cost per sq.m.', async () => {
      const completed = { status: ProjectStatus.COMPLETED, actualEndDate: day('2026-05-01') };
      await seedProject({ ...completed, areaSqm: 50 }, { totalActual: 5000 }); // 100 / sqm
      await seedProject({ ...completed, areaSqm: 100 }, { totalActual: 30000 }); // 300 / sqm
      await seedProject({ ...completed }, { totalActual: 999999 }); // no area
      await seedProject({ status: ProjectStatus.ACTIVE, areaSqm: 10 }, { totalActual: 999999 }); // not completed

      const { kpis } = await service.getPortfolioReport(owner.id, YEAR_2026);

      // Mean of ratios (T14 definition), not 35000 / 150.
      expect(kpis.averageCostPerSqm).toBe(200);
    });

    test('reports a null average cost per sq.m. when no completed project has an area', async () => {
      await seedProject({ status: ProjectStatus.ACTIVE, areaSqm: 50 }, { totalActual: 5000 });
      const { kpis } = await service.getPortfolioReport(owner.id, YEAR_2026);
      expect(kpis.averageCostPerSqm).toBeNull();
    });

    test('computes on-time completion as actual end on or before estimated end', async () => {
      const completed = { status: ProjectStatus.COMPLETED, estimatedEndDate: day('2026-04-01') };
      await seedProject({ ...completed, actualEndDate: day('2026-03-20') }); // early
      await seedProject({ ...completed, actualEndDate: day('2026-04-01') }); // on the day
      await seedProject({ ...completed, actualEndDate: day('2026-04-02') }); // one day late
      await seedProject({ status: ProjectStatus.ACTIVE, estimatedEndDate: day('2026-01-01') }); // ignored

      const { kpis } = await service.getPortfolioReport(owner.id, YEAR_2026);

      expect(kpis.onTimeCompletionRate).toBeCloseTo((2 / 3) * 100, 10);
    });

    test('reports a null on-time rate when no project is completed', async () => {
      await seedProject({ status: ProjectStatus.ACTIVE });
      const { kpis } = await service.getPortfolioReport(owner.id, YEAR_2026);
      expect(kpis.onTimeCompletionRate).toBeNull();
    });
  });

  describe('bubble points (RR-6)', () => {
    test('carries name, client, area, cost, duration and status', async () => {
      const completed = await seedProject(
        {
          name: 'Kitchen',
          clientName: 'Ann',
          areaSqm: 72.5,
          status: ProjectStatus.COMPLETED,
          startDate: day('2026-02-01'),
          actualEndDate: day('2026-03-03'),
        },
        { totalActual: 12345.67 }
      );
      const running = await seedProject(
        { name: 'Bath', clientName: 'Bob', areaSqm: 6, startDate: day('2026-06-01') },
        { totalActual: 100 }
      );

      const { projects } = await service.getPortfolioReport(owner.id, YEAR_2026);

      expect(projects).toEqual([
        expect.objectContaining({
          projectId: completed.id,
          name: 'Kitchen',
          clientName: 'Ann',
          status: 'completed',
          areaSqm: 72.5,
          totalActual: 12345.67,
          durationDays: 30, // actual end - start
          cohort: 'medium',
        }),
        expect.objectContaining({
          projectId: running.id,
          name: 'Bath',
          status: 'active',
          areaSqm: 6,
          durationDays: 14, // today (2026-06-15) - start
          cohort: 'small',
        }),
      ]);
    });

    test('returns area-less projects in a separate list rather than dropping them', async () => {
      const withArea = await seedProject({ name: 'Sized', areaSqm: 60 }, { totalActual: 10 });
      const noArea = await seedProject({ name: 'Unsized', status: ProjectStatus.PLANNING }, { totalActual: 20 });
      const zeroArea = await seedProject({ name: 'Zero area', areaSqm: 0 }, { totalActual: 5 });

      const report = await service.getPortfolioReport(owner.id, YEAR_2026);

      // `projects` holds only projects that can be plotted...
      expect(report.projects.map((point) => point.projectId)).toEqual([withArea.id]);
      expect(report.projects[0].cohort).toBe('medium');
      // ...and the rest are listed, not dropped (an unusable area counts as none).
      expect(report.projectsWithoutArea.map((point) => point.projectId).sort()).toEqual(
        [noArea.id, zeroArea.id].sort()
      );
      for (const point of report.projectsWithoutArea) {
        expect(point).toEqual(
          expect.objectContaining({ areaSqm: null, cohort: 'unknown', deviation: null })
        );
      }
      expect(report.projectsWithoutArea.find((p) => p.projectId === noArea.id)?.totalActual).toBe(20);
    });

    test('still counts area-less projects in totals, the status summary and the unknown cohort (D5)', async () => {
      await seedProject({ name: 'Sized', areaSqm: 60, status: ProjectStatus.ACTIVE }, { totalActual: 10 });
      await seedProject({ name: 'Unsized', status: ProjectStatus.ACTIVE }, { totalActual: 20 });
      await seedProject(
        { name: 'Done, unsized', status: ProjectStatus.COMPLETED, actualEndDate: day('2026-05-01') },
        { totalActual: 70 }
      );

      const report = await service.getPortfolioReport(owner.id, YEAR_2026);

      expect(report.kpis.totalActualCost).toBe(100);
      expect(report.kpis.activeProjectCount).toBe(2);
      expect(report.statusSummary.find((r) => r.status === 'active')).toEqual({
        status: 'active',
        projectCount: 2,
        totalValue: 30,
      });
      expect(report.statusSummary.find((r) => r.status === 'completed')?.totalValue).toBe(70);
      const unknown = report.cohorts.find((c) => c.cohort === 'unknown');
      expect(unknown?.projectCount).toBe(2);
      // ...but they feed no area-dependent figure.
      expect(report.kpis.averageCostPerSqm).toBeNull();
      expect(unknown?.averageCostPerSqm).toBeNull();
      expect(report.cohorts.find((c) => c.cohort === 'medium')?.projectCount).toBe(1);
    });

    test('gives a completed project with no actual end date a null duration', async () => {
      await seedProject({
        areaSqm: 60,
        status: ProjectStatus.COMPLETED,
        startDate: day('2026-02-01'),
        actualEndDate: undefined,
      });
      const { projects } = await service.getPortfolioReport(owner.id, YEAR_2026);
      expect(projects[0].durationDays).toBeNull();
    });

    test('orders projects by start date, then name', async () => {
      await seedProject({ name: 'B late', areaSqm: 60, startDate: day('2026-03-01') });
      await seedProject({ name: 'Z early', areaSqm: 60, startDate: day('2026-02-01') });
      await seedProject({ name: 'A late', areaSqm: 60, startDate: day('2026-03-01') });

      const { projects } = await service.getPortfolioReport(owner.id, YEAR_2026);
      expect(projects.map((point) => point.name)).toEqual(['Z early', 'A late', 'B late']);
    });
  });

  describe('excluded projects (DM-7, RR-10)', () => {
    test('excludes projects flagged excludeFromReporting from every panel', async () => {
      const completed = {
        status: ProjectStatus.COMPLETED,
        actualEndDate: day('2026-05-01'),
        excludeFromReporting: true,
      };
      const excludedSized = await seedProject({ ...completed, areaSqm: 60 }, { totalActual: 500 });
      const excludedUnsized = await seedProject({ ...completed }, { totalActual: 700 });
      const excludedActive = await seedProject(
        { status: ProjectStatus.ACTIVE, excludeFromReporting: true },
        { totalActual: 900 }
      );

      const report = await service.getPortfolioReport(owner.id, YEAR_2026);

      const reported = [...report.projects, ...report.projectsWithoutArea].map((p) => p.projectId);
      for (const excluded of [excludedSized, excludedUnsized, excludedActive]) {
        expect(reported).not.toContain(excluded.id);
      }
      expect(report.statusSummary.every((row) => row.projectCount === 0 && row.totalValue === 0)).toBe(true);
      expect(report.kpis).toEqual({
        activeProjectCount: 0,
        totalActualCost: 0,
        averageCostPerSqm: null,
        onTimeCompletionRate: null,
      });
      for (const cohort of report.cohorts) {
        expect(cohort.projectCount).toBe(0);
        expect(cohort.completedCount).toBe(0);
        expect(cohort.averageTotalCost).toBeNull();
      }
    });

    test('includes a project by default when excludeFromReporting is false', async () => {
      const project = await seedProject({ areaSqm: 60 });
      expect(project.excludeFromReporting).toBe(false);
      expect(await ids()).toEqual([project.id]);
    });

    test('does not let an excluded project skew a cohort average', async () => {
      const medium = {
        status: ProjectStatus.COMPLETED,
        actualEndDate: day('2026-05-01'),
        areaSqm: 60,
      };
      await seedProject({ ...medium, name: 'Normal 1' }, { totalActual: 6000 });
      await seedProject({ ...medium, name: 'Normal 2' }, { totalActual: 6000 });
      await seedProject(
        { ...medium, name: 'Extreme', excludeFromReporting: true },
        { totalActual: 6_000_000 }
      );

      const report = await service.getPortfolioReport(owner.id, YEAR_2026);
      const mediumCohort = report.cohorts.find((c) => c.cohort === 'medium');

      expect(mediumCohort?.projectCount).toBe(2);
      expect(mediumCohort?.completedCount).toBe(2);
      expect(mediumCohort?.averageTotalCost).toBe(6000);
      expect(mediumCohort?.medianTotalCost).toBe(6000);
      expect(mediumCohort?.averageCostPerSqm).toBe(100);
      expect(report.kpis.averageCostPerSqm).toBe(100);
      expect(report.kpis.totalActualCost).toBe(12000);
    });
  });

  describe('cohorts and deviations (RR-7, RR-8)', () => {
    test('delegates cohort stats and the KPI to the T14 functions over the filtered set', async () => {
      const completed = { status: ProjectStatus.COMPLETED, actualEndDate: day('2026-05-01') };
      await seedProject({ ...completed, areaSqm: 30, startDate: day('2026-04-01') }, { totalActual: 3000 });
      await seedProject({ ...completed, areaSqm: 70, startDate: day('2026-03-01') }, { totalActual: 9000 });
      await seedProject({ ...completed, areaSqm: 120, startDate: day('2026-01-10') }, { totalActual: 24000 });
      await seedProject({ areaSqm: 65, startDate: day('2026-06-01') }, { totalActual: 1 });

      const report = await service.getPortfolioReport(owner.id, YEAR_2026);

      const expected = [
        { status: 'completed' as const, areaSqm: 30, totalActual: 3000, durationDays: 30 },
        { status: 'completed' as const, areaSqm: 70, totalActual: 9000, durationDays: 61 },
        { status: 'completed' as const, areaSqm: 120, totalActual: 24000, durationDays: 111 },
        { status: 'active' as const, areaSqm: 65, totalActual: 1, durationDays: 14 },
      ];
      expect(report.cohorts).toEqual(computeCohortStats(expected));
      expect(report.kpis.averageCostPerSqm).toBe(averageCostPerSqm(expected));
    });

    test('attaches a suppressed deviation while a cohort has fewer than four completed projects', async () => {
      const completed = { status: ProjectStatus.COMPLETED, actualEndDate: day('2026-05-01'), areaSqm: 60 };
      await seedProject({ ...completed, name: 'Cheap' }, { totalActual: 1000 });
      await seedProject({ ...completed, name: 'Pricey' }, { totalActual: 100000 });

      const { projects } = await service.getPortfolioReport(owner.id, YEAR_2026);

      for (const point of projects) {
        expect(point.deviation).toEqual(
          expect.objectContaining({
            isOutlier: false,
            suppressed: true,
            suppressionReason: 'insufficient_sample',
          })
        );
      }
    });

    test('flags an outlier once the cohort has four completed projects', async () => {
      const completed = { status: ProjectStatus.COMPLETED, actualEndDate: day('2026-05-01'), areaSqm: 60 };
      // Mean = (7 * 6000 + 15000) / 8 = 7125: typical projects sit 16% under it,
      // the outlier 110% over it.
      for (let i = 0; i < 7; i += 1) {
        await seedProject({ ...completed, name: `Typical ${i}` }, { totalActual: 6000 });
      }
      await seedProject({ ...completed, name: 'Outlier' }, { totalActual: 15000 });

      const { projects } = await service.getPortfolioReport(owner.id, YEAR_2026);

      const flagged = projects.filter((point) => point.deviation?.isOutlier);
      expect(flagged.map((point) => point.name)).toEqual(['Outlier']);
      expect(flagged[0].deviation?.outlierMetrics).toContain('costPerSqm');
    });
  });

  describe('empty and baseline-less states (RR-9)', () => {
    test('returns empty structures rather than throwing when no projects match', async () => {
      const report = await service.getPortfolioReport(owner.id, YEAR_2026);

      expect(report.filters).toEqual(YEAR_2026);
      expect(report.projects).toEqual([]);
      expect(report.projectsWithoutArea).toEqual([]);
      expect(report.statusSummary.map((row) => row.projectCount)).toEqual([0, 0, 0, 0]);
      expect(report.kpis).toEqual({
        activeProjectCount: 0,
        totalActualCost: 0,
        averageCostPerSqm: null,
        onTimeCompletionRate: null,
      });
      expect(report.cohorts.map((c) => c.cohort)).toEqual(['small', 'medium', 'large', 'unknown']);
      expect(report.cohorts.every((c) => c.projectCount === 0)).toBe(true);
    });

    test('signals that no baseline exists when no project is completed', async () => {
      await seedProject({ areaSqm: 60, status: ProjectStatus.ACTIVE }, { totalActual: 500 });

      const report = await service.getPortfolioReport(owner.id, YEAR_2026);

      expect(report.projects).toHaveLength(1);
      expect(report.projects[0].deviation).toBeNull();
      for (const cohort of report.cohorts) {
        expect(cohort.completedCount).toBe(0);
        expect(cohort.averageTotalCost).toBeNull();
        expect(cohort.outlierFlaggingSuppressed).toBe(true);
      }
      expect(report.kpis.averageCostPerSqm).toBeNull();
      expect(report.kpis.onTimeCompletionRate).toBeNull();
    });
  });

  describe('filters', () => {
    test('echoes the filters it applied', async () => {
      const report = await service.getPortfolioReport(owner.id, {
        statuses: ['active'],
        from: '2026-02-01',
        to: '2026-03-01',
      });
      expect(report.filters).toEqual({
        statuses: ['active'],
        from: '2026-02-01',
        to: '2026-03-01',
      });
    });

    test('throws RangeError for a malformed or impossible date', async () => {
      await expect(
        service.getPortfolioReport(owner.id, { ...YEAR_2026, from: '2026-02-30' })
      ).rejects.toThrow(RangeError);
      await expect(
        service.getPortfolioReport(owner.id, { ...YEAR_2026, to: 'tomorrow' })
      ).rejects.toThrow(RangeError);
    });

    test('returns nothing for a reversed range', async () => {
      await seedProject();
      expect(await ids({ ...YEAR_2026, from: '2026-12-31', to: '2026-01-01' })).toEqual([]);
    });

    test('accepts every status in one call', async () => {
      const archived = await seedProject({ status: ProjectStatus.ARCHIVED });
      const active = await seedProject({ status: ProjectStatus.ACTIVE });
      expect(new Set(await ids({ ...YEAR_2026, statuses: ALL_STATUSES }))).toEqual(
        new Set([archived.id, active.id])
      );
    });
  });

  describe('read-only (X-7)', () => {
    test('performs no repository save or delete calls', async () => {
      await seedProject({ areaSqm: 60 }, { totalActual: 10 });

      const writes = [
        vi.spyOn(Repository.prototype, 'save'),
        vi.spyOn(Repository.prototype, 'insert'),
        vi.spyOn(Repository.prototype, 'update'),
        vi.spyOn(Repository.prototype, 'remove'),
        vi.spyOn(Repository.prototype, 'delete'),
        vi.spyOn(Repository.prototype, 'softDelete'),
      ];

      await service.getPortfolioReport(owner.id, YEAR_2026);

      for (const spy of writes) {
        expect(spy).not.toHaveBeenCalled();
      }
    });
  });
});
