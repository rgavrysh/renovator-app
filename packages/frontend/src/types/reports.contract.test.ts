import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
// The same extractor that generated the fixture from the backend contract.
// @ts-expect-error - plain ESM script outside `src/`, no type declarations.
import { BACKEND_CONTRACT_PATH, buildFixture, extractContract } from '../../../../scripts/report-contract-fixture.mjs';
import fixture from './reports.contract.fixture.json';
import reportsSource from './reports.ts?raw';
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
  SizeCohort,
  SpendSlice,
  StatusSummaryRow,
} from './reports';

/**
 * Contract-parity tests for the frontend report types (T21).
 *
 * `reports.ts` is a type-only mirror of the backend's
 * `services/reports/contracts.ts`. Types are erased at runtime, so parity is
 * checked against `reports.contract.fixture.json`: a checked-in description
 * (names + type text of every exported interface and union) generated from the
 * backend contract by `node scripts/report-contract-fixture.mjs` (TypeScript
 * compiler API, parse only - no database, no backend build).
 *
 * Three independent guards, so drift fails a test rather than surfacing as a
 * runtime `undefined`:
 *   1. `reports.ts` parsed with the same extractor must equal the fixture
 *      (catches a rename/add/remove/retype on the frontend).
 *   2. Typed sample objects (`satisfies` the frontend types) must have exactly
 *      the fixture's field-name set (catches the samples going stale).
 *   3. The fixture must equal a fresh extraction of the backend contract when
 *      the backend source is present (catches a backend change that nobody
 *      regenerated the fixture for).
 *
 * `tsconfig.json` excludes test files, so the `satisfies` clauses are checked
 * by editors and by compiling this file explicitly, not by `vitest --run`;
 * the runtime assertions below are what plain `vitest --run` enforces.
 */

interface InterfaceDescriptor {
  kind: 'interface';
  fields: Record<string, string>;
}
interface UnionDescriptor {
  kind: 'union';
  members: string[];
}
interface AliasDescriptor {
  kind: 'alias';
  type: string;
}
type Descriptor = InterfaceDescriptor | UnionDescriptor | AliasDescriptor;

const declared = fixture.types as Record<string, Descriptor>;

function fieldNames(typeName: string): string[] {
  const descriptor = declared[typeName];
  if (descriptor?.kind !== 'interface') {
    throw new Error(`${typeName} is not an interface in the fixture`);
  }
  return Object.keys(descriptor.fields).sort();
}

// --- Samples that satisfy the frontend types --------------------------------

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

const burndownPoint = { date: '2026-01-01', value: 900 } satisfies BurndownPoint;

const burndown = {
  planned: [burndownPoint],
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

/** One sample per exported interface; the completeness test below enforces it. */
const samples: Record<string, object> = {
  BurndownPoint: burndownPoint,
  BurndownSeries: burndown,
  CohortStats: unknownCohort,
  MilestoneReportRow: unassignedRow,
  PortfolioFilters: filters,
  PortfolioKpis: kpis,
  PortfolioReport: portfolioReport,
  ProjectBubblePoint: bubble,
  ProjectDeviation: deviation,
  ProjectProgress: progress,
  ProjectReport: projectReport,
  ProjectReportHeader: header,
  SpendSlice: milestoneSlice,
  StatusSummaryRow: statusRow,
};

const interfaceNames = Object.entries(declared)
  .filter(([, descriptor]) => descriptor.kind === 'interface')
  .map(([name]) => name)
  .sort();

describe('report contract parity (T21)', () => {
  describe('frontend mirror vs checked-in backend fixture', () => {
    it('declares exactly the same exported types as the backend contract', () => {
      const frontend = extractContract(reportsSource) as Record<string, Descriptor>;
      expect(Object.keys(frontend).sort()).toEqual(Object.keys(declared).sort());
    });

    it('matches the fixture field-for-field and type-for-type', () => {
      // Per-declaration comparison so a failure names the drifting type.
      const frontend = extractContract(reportsSource) as Record<string, Descriptor>;
      for (const [name, descriptor] of Object.entries(declared)) {
        expect(frontend[name], `${name} drifted from the backend contract`).toEqual(descriptor);
      }
    });

    it('is a fixture that actually contains the contract (guards against an empty fixture)', () => {
      expect(interfaceNames.length).toBeGreaterThanOrEqual(14);
      expect(declared).toHaveProperty('ProjectReport');
      expect(declared).toHaveProperty('PortfolioReport');
    });
  });

  describe('typed samples', () => {
    it('has a sample for every interface in the fixture', () => {
      expect(Object.keys(samples).sort()).toEqual(interfaceNames);
    });

    it.each(Object.keys(samples))('%s sample has exactly the fixture field-name set', (name) => {
      expect(Object.keys(samples[name]).sort()).toEqual(fieldNames(name));
    });
  });

  describe('DM-3: realized vs committed', () => {
    it('keeps realizedToDate and committedTotal as separate fields', () => {
      const fields = fieldNames('ProjectReportHeader');
      expect(fields).toContain('realizedToDate');
      expect(fields).toContain('committedTotal');
      expect(header.realizedToDate).not.toBe(header.committedTotal);

      // Independently assignable: changing one must not require the other.
      const onlyRealizedChanged: ProjectReportHeader = { ...header, realizedToDate: 1 };
      const onlyCommittedChanged: ProjectReportHeader = { ...header, committedTotal: 2 };
      expect(onlyRealizedChanged.committedTotal).toBe(header.committedTotal);
      expect(onlyCommittedChanged.realizedToDate).toBe(header.realizedToDate);
    });

    it('types both fields as plain numbers', () => {
      expectTypeOf<ProjectReportHeader['realizedToDate']>().toEqualTypeOf<number>();
      expectTypeOf<ProjectReportHeader['committedTotal']>().toEqualTypeOf<number>();
      const header_ = declared.ProjectReportHeader as InterfaceDescriptor;
      expect(header_.fields.realizedToDate).toBe('number');
      expect(header_.fields.committedTotal).toBe('number');
    });
  });

  describe('DM-1: size cohorts', () => {
    it("includes 'unknown' in SizeCohort in both the fixture and the frontend type", () => {
      expect((declared.SizeCohort as UnionDescriptor).members).toContain("'unknown'");
      expectTypeOf<SizeCohort>().toEqualTypeOf<'small' | 'medium' | 'large' | 'unknown'>();
      expect(bubble.cohort).toBe('unknown');
    });

    it('keeps area nullable so area-less projects are listed, not dropped', () => {
      expect((declared.ProjectBubblePoint as InterfaceDescriptor).fields.areaSqm).toBe(
        'number | null'
      );
      expectTypeOf<ProjectBubblePoint['areaSqm']>().toEqualTypeOf<number | null>();
    });
  });

  describe('other contract guarantees the UI relies on', () => {
    it('carries both burndown count and value series (D4) and the today marker', () => {
      const fields = fieldNames('BurndownSeries');
      expect(fields).toEqual(
        expect.arrayContaining(['remainingTaskCount', 'remainingTaskValue', 'todayMarker'])
      );
    });

    it('keeps milestone-count and cost-weighted progress distinct (PR-4)', () => {
      expect(fieldNames('ProjectProgress')).toEqual(
        expect.arrayContaining(['milestoneCountPercent', 'costWeightedPercent'])
      );
      expectTypeOf<ProjectProgress['costWeightedPercent']>().toEqualTypeOf<number | null>();
    });

    it('marks the Unassigned bucket with isUnassigned and category slices as items-only', () => {
      expect(fieldNames('MilestoneReportRow')).toContain('isUnassigned');
      expect(fieldNames('SpendSlice')).toEqual(expect.arrayContaining(['isUnassigned', 'itemsOnly']));
      expectTypeOf<SpendSlice['itemsOnly']>().toEqualTypeOf<boolean>();
    });

    it('declares the budget health literals', () => {
      expectTypeOf<BudgetHealth>().toEqualTypeOf<'ok' | 'warning' | 'critical'>();
      expect((declared.BudgetHealth as UnionDescriptor).members).toEqual([
        "'critical'",
        "'ok'",
        "'warning'",
      ]);
    });
  });

  // Skipped (not failed) when the backend source is absent, e.g. in a
  // frontend-only checkout; in this monorepo it always runs.
  describe.skipIf(!existsSync(BACKEND_CONTRACT_PATH))('fixture freshness', () => {
    it('equals a fresh extraction of the backend contract (regenerate with scripts/report-contract-fixture.mjs)', () => {
      const live = buildFixture(readFileSync(resolve(BACKEND_CONTRACT_PATH), 'utf8'));
      expect(fixture).toEqual(live);
    });
  });
});
