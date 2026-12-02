import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ProjectStatus } from '../../entities/Project';
import type { MilestoneStatus } from '../../entities/Milestone';
import type { BudgetCategory } from '../../entities/BudgetItem';
import type {
  BudgetHealth,
  BurndownPoint,
  BurndownSeries,
  CohortStats,
  MilestoneReportRow,
  PortfolioFilters,
  PortfolioKpis,
  PortfolioReport,
  ProjectBubblePoint,
  ProjectDeviation,
  ProjectProgress,
  ProjectReport,
  ProjectReportHeader,
  ReportBudgetCategory,
  ReportMilestoneStatus,
  ReportProjectStatus,
  SizeCohort,
  SpendSlice,
  StatusSummaryRow,
} from './contracts';

/**
 * Contract tests for the report DTOs (T9).
 *
 * The module under test is type-only, so most guarantees here are enforced by
 * the compiler: `satisfies` and `expectTypeOf` fail `tsc`, not the vitest run.
 * `tsconfig.json` excludes `*.test.ts`, so these are checked by compiling the
 * test files explicitly (see the task notes), and the runtime assertions below
 * keep the examples honest under plain `vitest --run`.
 *
 * These tests import nothing from TypeORM at runtime (entity imports above are
 * `import type`, erased on compile), so they run without a database.
 */

const unassignedRow = {
  milestoneId: null,
  isUnassigned: true,
  name: 'unassigned',
  orderIndex: null,
  targetDate: null,
  completedDate: null,
  status: null,
  scheduleVarianceDays: null,
  isOverdue: false,
  taskCount: 1,
  completedTaskCount: 0,
  actualCost: 400,
} satisfies MilestoneReportRow;

const header = {
  projectId: '11111111-1111-4111-8111-111111111111',
  name: 'Kitchen',
  clientName: null,
  status: 'active',
  startDate: '2026-01-01',
  estimatedEndDate: '2026-06-01',
  actualEndDate: null,
  totalActual: 1000,
  totalEstimated: 900,
  varianceAbsolute: 100,
  variancePercent: 11.1,
  budgetHealth: 'warning',
  // DM-3: deliberately different values - committed includes incomplete tasks.
  realizedToDate: 600,
  committedTotal: 1000,
} satisfies ProjectReportHeader;

const progress = {
  milestoneCountPercent: 100,
  costWeightedPercent: 12.5,
  milestoneCount: 1,
  completedMilestoneCount: 1,
} satisfies ProjectProgress;

const burndown = {
  planned: [{ date: '2026-01-01', value: 900 }],
  actualRemaining: [],
  remainingTaskCount: [],
  remainingTaskValue: [],
  todayMarker: '2026-03-01',
} satisfies BurndownSeries;

const milestoneSlice = {
  key: 'unassigned',
  label: 'Unassigned',
  amount: 400,
  isUnassigned: true,
  itemsOnly: false,
  category: null,
} satisfies SpendSlice;

const categorySlice = {
  key: 'other',
  label: 'Scaffolding',
  amount: 50,
  isUnassigned: false,
  itemsOnly: true,
  category: 'other',
} satisfies SpendSlice;

const projectReport = {
  header,
  progress,
  milestones: [unassignedRow],
  burndown,
  spendByMilestone: [milestoneSlice],
  spendByCategory: [categorySlice],
} satisfies ProjectReport;

const filters = {
  statuses: ['active', 'completed'],
  from: '2025-11-06',
  to: '2026-11-06',
} satisfies PortfolioFilters;

const kpis = {
  activeProjectCount: 1,
  totalActualCost: 1000,
  averageCostPerSqm: null,
  onTimeCompletionRate: null,
} satisfies PortfolioKpis;

const statusRow = {
  status: 'active',
  projectCount: 1,
  totalValue: 1000,
} satisfies StatusSummaryRow;

const deviation = {
  costAbsolute: null,
  costPercent: null,
  costPerSqmAbsolute: null,
  costPerSqmPercent: null,
  durationAbsolute: null,
  durationPercent: null,
  daysPerSqmAbsolute: null,
  daysPerSqmPercent: null,
  isOutlier: false,
  outlierMetrics: [],
  suppressed: true,
  suppressionReason: 'insufficient_sample',
} satisfies ProjectDeviation;

const bubble = {
  projectId: header.projectId,
  name: 'Kitchen',
  clientName: null,
  status: 'active',
  areaSqm: null,
  totalActual: 1000,
  durationDays: 59,
  cohort: 'unknown',
  deviation,
} satisfies ProjectBubblePoint;

const unknownCohort = {
  cohort: 'unknown',
  projectCount: 1,
  completedCount: 0,
  durationSampleCount: 0,
  averageTotalCost: null,
  medianTotalCost: null,
  averageCostPerSqm: null,
  averageDurationDays: null,
  averageDaysPerSqm: null,
  outlierFlaggingSuppressed: true,
  suppressionReason: 'insufficient_sample',
} satisfies CohortStats;

const portfolioReport = {
  filters,
  kpis,
  statusSummary: [statusRow],
  projects: [bubble],
  projectsWithoutArea: [],
  cohorts: [unknownCohort],
} satisfies PortfolioReport;

describe('report contracts (T9)', () => {
  describe('DM-3: realized vs committed', () => {
    it('keeps realizedToDate and committedTotal as separate, independently assignable fields', () => {
      expect(header).toHaveProperty('realizedToDate');
      expect(header).toHaveProperty('committedTotal');
      expect(header.realizedToDate).not.toBe(header.committedTotal);

      // Independently assignable: changing one must not require the other.
      const onlyRealizedChanged: ProjectReportHeader = { ...header, realizedToDate: 1 };
      const onlyCommittedChanged: ProjectReportHeader = { ...header, committedTotal: 2 };
      expect(onlyRealizedChanged.committedTotal).toBe(header.committedTotal);
      expect(onlyCommittedChanged.realizedToDate).toBe(header.realizedToDate);
    });

    it('declares both fields as numbers on the header type', () => {
      expectTypeOf<ProjectReportHeader['realizedToDate']>().toEqualTypeOf<number>();
      expectTypeOf<ProjectReportHeader['committedTotal']>().toEqualTypeOf<number>();
      expectTypeOf<'realizedToDate'>().toMatchTypeOf<keyof ProjectReportHeader>();
      expectTypeOf<'committedTotal'>().toMatchTypeOf<keyof ProjectReportHeader>();
    });
  });

  describe('§3 money fields', () => {
    it('exposes totals and variance with an explicit nullable percent', () => {
      expectTypeOf<ProjectReportHeader['totalActual']>().toEqualTypeOf<number>();
      expectTypeOf<ProjectReportHeader['totalEstimated']>().toEqualTypeOf<number>();
      expectTypeOf<ProjectReportHeader['varianceAbsolute']>().toEqualTypeOf<number>();
      // null (not Infinity/NaN) for a zero estimate.
      expectTypeOf<ProjectReportHeader['variancePercent']>().toEqualTypeOf<number | null>();
      expectTypeOf<ProjectReportHeader['budgetHealth']>().toEqualTypeOf<'ok' | 'warning' | 'critical'>();
      expectTypeOf<BudgetHealth>().toEqualTypeOf<'ok' | 'warning' | 'critical'>();
    });

    it('keeps milestone-count and cost-weighted progress as distinct fields (PR-4)', () => {
      expect(Object.keys(progress)).toEqual(
        expect.arrayContaining(['milestoneCountPercent', 'costWeightedPercent'])
      );
      expectTypeOf<ProjectProgress['milestoneCountPercent']>().toEqualTypeOf<number>();
      // null when total_estimated is zero (D3); never clamped.
      expectTypeOf<ProjectProgress['costWeightedPercent']>().toEqualTypeOf<number | null>();
    });
  });

  describe('Unassigned bucket (§3)', () => {
    it('is a first-class row via isUnassigned rather than a magic null id', () => {
      expectTypeOf<MilestoneReportRow['isUnassigned']>().toEqualTypeOf<boolean>();
      expect(unassignedRow.isUnassigned).toBe(true);
      expect(projectReport.milestones.some((row) => row.isUnassigned)).toBe(true);
    });

    it('marks the Unassigned spend slice and category slices explicitly', () => {
      expect(milestoneSlice.isUnassigned).toBe(true);
      expect(milestoneSlice.itemsOnly).toBe(false);
      // PR-9: category slices are items-only so the UI cannot mislabel them.
      expect(categorySlice.itemsOnly).toBe(true);
      expectTypeOf<SpendSlice['itemsOnly']>().toEqualTypeOf<boolean>();
    });
  });

  describe('size cohorts (DM-1)', () => {
    it('includes an "unknown" bucket for projects with no recorded area', () => {
      expectTypeOf<SizeCohort>().toEqualTypeOf<'small' | 'medium' | 'large' | 'unknown'>();
      expect(bubble.cohort).toBe('unknown');
      expectTypeOf<ProjectBubblePoint['areaSqm']>().toEqualTypeOf<number | null>();
    });

    it('carries a machine-readable outlier suppression reason (RR-8)', () => {
      expect(unknownCohort.suppressionReason).toBe('insufficient_sample');
      expectTypeOf<CohortStats['suppressionReason']>().toEqualTypeOf<'insufficient_sample' | null>();
      expectTypeOf<ProjectDeviation['suppressionReason']>().toEqualTypeOf<'insufficient_sample' | null>();
    });
  });

  describe('burndown (D4)', () => {
    it('carries both remaining-count and remaining-value series in one payload', () => {
      expect(burndown).toHaveProperty('remainingTaskCount');
      expect(burndown).toHaveProperty('remainingTaskValue');
      expectTypeOf<BurndownSeries['remainingTaskCount']>().toEqualTypeOf<BurndownPoint[]>();
      expectTypeOf<BurndownSeries['remainingTaskValue']>().toEqualTypeOf<BurndownPoint[]>();
    });

    it('returns the today marker as data', () => {
      expectTypeOf<BurndownSeries['todayMarker']>().toEqualTypeOf<string>();
    });
  });

  describe('portfolio report', () => {
    it('is assembled from the declared panels', () => {
      expect(Object.keys(portfolioReport).sort()).toEqual(
        ['cohorts', 'filters', 'kpis', 'projects', 'projectsWithoutArea', 'statusSummary']
      );
    });
  });

  describe('enum parity with entities', () => {
    // These fail the compile if an entity enum gains, loses or renames a
    // value without the contract following. Contracts declare literals so the
    // module stays free of TypeORM.
    it('keeps ReportProjectStatus identical to ProjectStatus', () => {
      expectTypeOf<ReportProjectStatus>().toEqualTypeOf<`${ProjectStatus}`>();
    });

    it('keeps ReportMilestoneStatus identical to MilestoneStatus', () => {
      expectTypeOf<ReportMilestoneStatus>().toEqualTypeOf<`${MilestoneStatus}`>();
    });

    it('keeps ReportBudgetCategory identical to BudgetCategory', () => {
      expectTypeOf<ReportBudgetCategory>().toEqualTypeOf<`${BudgetCategory}`>();
    });
  });
});
