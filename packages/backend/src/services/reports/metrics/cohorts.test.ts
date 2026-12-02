import { describe, expect, test } from 'vitest';
import type { CohortStats, SizeCohort } from '../contracts';
import {
  averageCostPerSqm,
  classifyCohort,
  COHORT_ORDER,
  computeCohortStats,
  computeDeviations,
  MIN_COMPLETED_FOR_OUTLIERS,
  OUTLIER_THRESHOLD_PERCENT,
  type CohortProjectInput,
} from './cohorts';

const project = (overrides: Partial<CohortProjectInput> = {}): CohortProjectInput => ({
  status: 'completed',
  areaSqm: 70,
  totalActual: 7000,
  durationDays: 70,
  ...overrides,
});

const statsFor = (projects: CohortProjectInput[], cohort: SizeCohort): CohortStats =>
  computeCohortStats(projects).find((stats) => stats.cohort === cohort) as CohortStats;

/** Four completed 50 sq.m. projects at the given costs (cost per sq.m. = cost / 50). */
const mediumProjects = (costs: number[], durationDays: number | null = 50) =>
  costs.map((totalActual) => project({ areaSqm: 50, totalActual, durationDays }));

describe('classifyCohort', () => {
  test('classifies areas under 50 as small', () => {
    expect(classifyCohort(10)).toBe('small');
    expect(classifyCohort(49.99)).toBe('small');
  });

  test('treats exactly 50 as medium (inclusive lower bound)', () => {
    expect(classifyCohort(50)).toBe('medium');
  });

  test('treats exactly 90 as medium (inclusive upper bound)', () => {
    expect(classifyCohort(90)).toBe('medium');
  });

  test('classifies areas over 90 as large', () => {
    expect(classifyCohort(90.01)).toBe('large');
    expect(classifyCohort(250)).toBe('large');
  });

  test('accepts numeric strings, as pg returns decimals', () => {
    expect(classifyCohort('85.50')).toBe('medium');
    expect(classifyCohort('49.99')).toBe('small');
    expect(classifyCohort('120.00')).toBe('large');
  });

  test('classifies a missing or unusable area as unknown', () => {
    for (const area of [null, undefined, '', 0, -5, '0', '-1', 'abc', Number.NaN, Infinity]) {
      expect(classifyCohort(area)).toBe('unknown');
    }
  });
});

describe('computeCohortStats', () => {
  test('always returns one entry per cohort in a fixed order, even for no projects', () => {
    const stats = computeCohortStats([]);

    expect(stats.map((s) => s.cohort)).toEqual([...COHORT_ORDER]);
    expect(COHORT_ORDER).toEqual(['small', 'medium', 'large', 'unknown']);
    for (const entry of stats) {
      expect(entry.projectCount).toBe(0);
      expect(entry.completedCount).toBe(0);
      expect(entry.durationSampleCount).toBe(0);
      expect(entry.averageTotalCost).toBeNull();
      expect(entry.medianTotalCost).toBeNull();
      expect(entry.averageCostPerSqm).toBeNull();
      expect(entry.averageDurationDays).toBeNull();
      expect(entry.averageDaysPerSqm).toBeNull();
      expect(entry.outlierFlaggingSuppressed).toBe(true);
      expect(entry.suppressionReason).toBe('insufficient_sample');
    }
  });

  test('includes unassigned cost in a project total used for cohort averages', () => {
    // totalActual is budgets.total_actual: 1000 on milestones + 200 unassigned.
    // The caller passes the budget total, so the unassigned 200 is in the average.
    const medium = statsFor(
      [
        project({ areaSqm: 60, totalActual: 1200 }),
        project({ areaSqm: 60, totalActual: 800 }),
      ],
      'medium'
    );

    expect(medium.averageTotalCost).toBe(1000);
    expect(medium.medianTotalCost).toBe(1000);
  });

  test('excludes in-progress projects from cohort averages', () => {
    const medium = statsFor(
      [
        project({ totalActual: 100 }),
        project({ totalActual: 200 }),
        project({ status: 'active', totalActual: 10 }),
      ],
      'medium'
    );

    expect(medium.projectCount).toBe(3);
    expect(medium.completedCount).toBe(2);
    expect(medium.averageTotalCost).toBe(150);
  });

  test('excludes planning, on-hold and archived projects from the baseline', () => {
    const medium = statsFor(
      [
        project({ totalActual: 100 }),
        project({ status: 'planning', totalActual: 9000 }),
        project({ status: 'on_hold', totalActual: 9000 }),
        project({ status: 'archived', totalActual: 9000 }),
      ],
      'medium'
    );

    expect(medium.projectCount).toBe(4);
    expect(medium.completedCount).toBe(1);
    expect(medium.averageTotalCost).toBe(100);
  });

  test('computes the median exactly for odd and even counts', () => {
    const odd = statsFor(
      [1, 3, 2].map((totalActual) => project({ totalActual })),
      'medium'
    );
    const even = statsFor(
      [1, 2, 3, 10].map((totalActual) => project({ totalActual })),
      'medium'
    );

    expect(odd.medianTotalCost).toBe(2);
    expect(even.medianTotalCost).toBe(2.5);
    expect(even.averageTotalCost).toBe(4);
  });

  test('computes average cost per sq.m. as the mean of per-project ratios', () => {
    // 100 / 50 = 2 and 900 / 90 = 10 -> mean 6. A ratio of sums would give 1000 / 140 = 7.14.
    const medium = statsFor(
      [project({ areaSqm: 50, totalActual: 100 }), project({ areaSqm: 90, totalActual: 900 })],
      'medium'
    );

    expect(medium.averageCostPerSqm).toBe(6);
  });

  test('computes average duration and the mean of days per sq.m.', () => {
    // 50 days / 50 sqm = 1, 180 days / 90 sqm = 2.
    const medium = statsFor(
      [
        project({ areaSqm: 50, durationDays: 50 }),
        project({ areaSqm: 90, durationDays: 180 }),
      ],
      'medium'
    );

    expect(medium.averageDurationDays).toBe(115);
    expect(medium.averageDaysPerSqm).toBe(1.5);
    expect(medium.durationSampleCount).toBe(2);
  });

  test('groups projects into the right cohorts and counts each', () => {
    const projects = [
      project({ areaSqm: 30 }),
      project({ areaSqm: 49.99 }),
      project({ areaSqm: 50 }),
      project({ areaSqm: 90 }),
      project({ areaSqm: 91 }),
    ];

    expect(statsFor(projects, 'small').projectCount).toBe(2);
    expect(statsFor(projects, 'medium').projectCount).toBe(2);
    expect(statsFor(projects, 'large').projectCount).toBe(1);
    expect(statsFor(projects, 'unknown').projectCount).toBe(0);
  });

  test('counts a project with no area in the unknown cohort instead of dropping it', () => {
    const unknown = statsFor(
      [
        project({ areaSqm: null, totalActual: 500 }),
        project({ areaSqm: 0, totalActual: 700 }),
        project({ areaSqm: 'abc', status: 'active' }),
      ],
      'unknown'
    );

    expect(unknown.projectCount).toBe(3);
    expect(unknown.completedCount).toBe(2);
  });

  test('gives the unknown cohort no averages and always suppresses it', () => {
    const unknown = statsFor(
      Array.from({ length: 6 }, () => project({ areaSqm: null })),
      'unknown'
    );

    expect(unknown.completedCount).toBe(6);
    expect(unknown.averageTotalCost).toBeNull();
    expect(unknown.medianTotalCost).toBeNull();
    expect(unknown.averageCostPerSqm).toBeNull();
    expect(unknown.averageDurationDays).toBeNull();
    expect(unknown.averageDaysPerSqm).toBeNull();
    expect(unknown.durationSampleCount).toBe(0);
    expect(unknown.outlierFlaggingSuppressed).toBe(true);
    expect(unknown.suppressionReason).toBe('insufficient_sample');
  });

  test('never lets an area-less project into per-sq.m. math of a sized cohort', () => {
    const projects = [
      project({ areaSqm: 50, totalActual: 100 }),
      project({ areaSqm: null, totalActual: 99999 }),
    ];

    expect(statsFor(projects, 'medium').averageCostPerSqm).toBe(2);
    expect(statsFor(projects, 'medium').averageTotalCost).toBe(100);
  });

  test('suppresses outlier flagging below four completed projects and unsuppresses at four', () => {
    expect(MIN_COMPLETED_FOR_OUTLIERS).toBe(4);

    const three = statsFor(mediumProjects([1, 2, 3]), 'medium');
    const four = statsFor(mediumProjects([1, 2, 3, 4]), 'medium');

    expect(three.outlierFlaggingSuppressed).toBe(true);
    expect(three.suppressionReason).toBe('insufficient_sample');
    expect(four.outlierFlaggingSuppressed).toBe(false);
    expect(four.suppressionReason).toBeNull();
  });

  test('counts only completed projects toward the suppression threshold', () => {
    const stats = statsFor(
      [...mediumProjects([1, 2, 3]), project({ areaSqm: 50, status: 'active' })],
      'medium'
    );

    expect(stats.projectCount).toBe(4);
    expect(stats.outlierFlaggingSuppressed).toBe(true);
  });

  test('keeps a completed project with no duration in the cost figures but out of the duration figures', () => {
    const medium = statsFor(
      [
        project({ areaSqm: 50, totalActual: 100, durationDays: 40 }),
        project({ areaSqm: 50, totalActual: 300, durationDays: null }),
        project({ areaSqm: 50, totalActual: 200, durationDays: -3 }),
      ],
      'medium'
    );

    expect(medium.completedCount).toBe(3);
    expect(medium.averageTotalCost).toBe(200);
    expect(medium.durationSampleCount).toBe(1);
    expect(medium.averageDurationDays).toBe(40);
    expect(medium.averageDaysPerSqm).toBe(0.8);
  });

  test('treats a missing budget as zero cost rather than excluding the project', () => {
    const medium = statsFor(
      [project({ totalActual: null }), project({ totalActual: 200 })],
      'medium'
    );

    expect(medium.averageTotalCost).toBe(100);
  });

  test('accepts string costs and areas as pg returns them', () => {
    const medium = statsFor(
      [project({ areaSqm: '50.00', totalActual: '100.50' }), project({ areaSqm: '50', totalActual: '99.50' })],
      'medium'
    );

    expect(medium.averageTotalCost).toBe(100);
  });

  test('does not mutate its input', () => {
    const projects = [project(), project({ areaSqm: null })];
    const copy = JSON.parse(JSON.stringify(projects));

    computeCohortStats(projects);

    expect(projects).toEqual(copy);
  });
});

describe('averageCostPerSqm', () => {
  test('averages cost per sq.m. over completed projects that have an area, across cohorts', () => {
    const value = averageCostPerSqm([
      project({ areaSqm: 50, totalActual: 100 }), // 2
      project({ areaSqm: 100, totalActual: 1000 }), // 10
      project({ areaSqm: null, totalActual: 99999 }),
      project({ areaSqm: 70, status: 'active', totalActual: 99999 }),
    ]);

    expect(value).toBe(6);
  });

  test('returns null when no completed project has an area', () => {
    expect(averageCostPerSqm([])).toBeNull();
    expect(averageCostPerSqm([project({ areaSqm: null })])).toBeNull();
    expect(averageCostPerSqm([project({ status: 'active' })])).toBeNull();
  });

  test('agrees with the cohort figure when there is a single cohort', () => {
    const projects = [
      project({ areaSqm: 50, totalActual: 100 }),
      project({ areaSqm: 90, totalActual: 900 }),
    ];

    expect(averageCostPerSqm(projects)).toBe(statsFor(projects, 'medium').averageCostPerSqm);
  });
});

describe('computeDeviations', () => {
  test('returns raw and per-sq.m. deviations from the cohort average', () => {
    const projects = [
      project({ areaSqm: 50, totalActual: 6000, durationDays: 60 }),
      project({ areaSqm: 50, totalActual: 4000, durationDays: 40 }),
    ];
    const cohorts = computeCohortStats(projects);

    // Average cost 5000 -> 6000 is +1000 (+20%); average duration 50 -> 60 is +10 (+20%).
    // Cost per sq.m.: 120 vs average 100 -> +20 (+20%). Days per sq.m.: 1.2 vs 1 -> +0.2 (+20%).
    const deviation = computeDeviations(projects[0], cohorts)!;

    expect(deviation.costAbsolute).toBe(1000);
    expect(deviation.costPercent).toBeCloseTo(20, 10);
    expect(deviation.costPerSqmAbsolute).toBeCloseTo(20, 10);
    expect(deviation.costPerSqmPercent).toBeCloseTo(20, 10);
    expect(deviation.durationAbsolute).toBe(10);
    expect(deviation.durationPercent).toBeCloseTo(20, 10);
    expect(deviation.daysPerSqmAbsolute).toBeCloseTo(0.2, 10);
    expect(deviation.daysPerSqmPercent).toBeCloseTo(20, 10);
  });

  test('suppresses outlier flags for a cohort with three completed projects', () => {
    const projects = mediumProjects([5000, 5000, 20000]);
    const cohorts = computeCohortStats(projects);
    const deviation = computeDeviations(projects[2], cohorts)!;

    // Hugely off the average (+100%), but the sample is too small to say so.
    expect(deviation.costPerSqmPercent).toBeGreaterThan(OUTLIER_THRESHOLD_PERCENT);
    expect(deviation.isOutlier).toBe(false);
    expect(deviation.outlierMetrics).toEqual([]);
    expect(deviation.suppressed).toBe(true);
    expect(deviation.suppressionReason).toBe('insufficient_sample');
  });

  test('does not flag a deviation of exactly 25 percent (strictly greater than)', () => {
    // Cost per sq.m. 125, 100, 100, 75 -> average 100, deviations +25 / 0 / 0 / -25.
    const projects = mediumProjects([6250, 5000, 5000, 3750]);
    const cohorts = computeCohortStats(projects);

    expect(OUTLIER_THRESHOLD_PERCENT).toBe(25);
    for (const p of projects) {
      expect(computeDeviations(p, cohorts)!.isOutlier).toBe(false);
    }
    expect(computeDeviations(projects[0], cohorts)!.costPerSqmPercent).toBe(25);
  });

  test('flags a completed project just over 25 percent above the cohort average on cost per sq.m.', () => {
    const projects = mediumProjects([6300, 5000, 5000, 3750]);
    const cohorts = computeCohortStats(projects);
    const high = computeDeviations(projects[0], cohorts)!;

    expect(high.isOutlier).toBe(true);
    expect(high.outlierMetrics).toEqual(['costPerSqm']);
    expect(high.suppressed).toBe(false);
    expect(high.suppressionReason).toBeNull();
  });

  test('flags a project well below the cohort average too (both directions)', () => {
    const projects = mediumProjects([5000, 5000, 5000, 1000]);
    const cohorts = computeCohortStats(projects);
    const low = computeDeviations(projects[3], cohorts)!;

    expect(low.costPerSqmPercent!).toBeLessThan(-OUTLIER_THRESHOLD_PERCENT);
    expect(low.isOutlier).toBe(true);
    expect(low.outlierMetrics).toEqual(['costPerSqm']);
  });

  test('flags on days per sq.m. and reports both triggering metrics in a fixed order', () => {
    const projects = [
      project({ areaSqm: 50, totalActual: 5000, durationDays: 50 }),
      project({ areaSqm: 50, totalActual: 5000, durationDays: 50 }),
      project({ areaSqm: 50, totalActual: 5000, durationDays: 50 }),
      project({ areaSqm: 50, totalActual: 12000, durationDays: 150 }),
    ];
    const cohorts = computeCohortStats(projects);

    expect(computeDeviations(projects[3], cohorts)!.outlierMetrics).toEqual([
      'costPerSqm',
      'daysPerSqm',
    ]);

    const durationOnly = [
      ...projects.slice(0, 3),
      project({ areaSqm: 50, totalActual: 5000, durationDays: 150 }),
    ];
    expect(
      computeDeviations(durationOnly[3], computeCohortStats(durationOnly))!.outlierMetrics
    ).toEqual(['daysPerSqm']);
  });

  test('does not flag on raw cost alone, only on per-sq.m. metrics', () => {
    // Identical cost per sq.m. (100) and days per sq.m. (1) across very
    // different sizes: raw cost and duration differ from the average, but
    // nothing is flagged.
    const projects = [
      project({ areaSqm: 50, totalActual: 5000, durationDays: 50 }),
      project({ areaSqm: 90, totalActual: 9000, durationDays: 90 }),
      project({ areaSqm: 50, totalActual: 5000, durationDays: 50 }),
      project({ areaSqm: 90, totalActual: 9000, durationDays: 90 }),
    ];
    const cohorts = computeCohortStats(projects);

    for (const p of projects) {
      const deviation = computeDeviations(p, cohorts)!;
      expect(Math.abs(deviation.costPercent!)).toBeGreaterThan(0);
      expect(deviation.costPerSqmPercent).toBeCloseTo(0, 10);
      expect(deviation.isOutlier).toBe(false);
    }
  });

  test('reports zero deviation and no flags for four identical completed projects', () => {
    const projects = mediumProjects([5000, 5000, 5000, 5000]);
    const cohorts = computeCohortStats(projects);

    for (const p of projects) {
      const deviation = computeDeviations(p, cohorts)!;
      expect(deviation.costAbsolute).toBe(0);
      expect(deviation.costPercent).toBe(0);
      expect(deviation.costPerSqmPercent).toBe(0);
      expect(deviation.durationPercent).toBe(0);
      expect(deviation.daysPerSqmPercent).toBe(0);
      expect(deviation.isOutlier).toBe(false);
    }
  });

  test('cannot flag on duration when fewer than four completed projects have a duration', () => {
    const projects = [
      project({ areaSqm: 50, totalActual: 5000, durationDays: 50 }),
      project({ areaSqm: 50, totalActual: 5000, durationDays: 500 }),
      project({ areaSqm: 50, totalActual: 5000, durationDays: null }),
      project({ areaSqm: 50, totalActual: 5000, durationDays: null }),
    ];
    const cohorts = computeCohortStats(projects);
    const stats = cohorts.find((c) => c.cohort === 'medium')!;

    expect(stats.completedCount).toBe(4);
    expect(stats.durationSampleCount).toBe(2);
    expect(stats.outlierFlaggingSuppressed).toBe(false);

    const deviation = computeDeviations(projects[1], cohorts)!;
    expect(deviation.daysPerSqmPercent!).toBeGreaterThan(OUTLIER_THRESHOLD_PERCENT);
    expect(deviation.isOutlier).toBe(false);
  });

  test('computes deviations for an in-progress project but never flags it', () => {
    const completed = mediumProjects([5000, 5000, 5000, 5000]);
    const inProgress = project({ areaSqm: 50, status: 'active', totalActual: 9000, durationDays: 20 });
    const cohorts = computeCohortStats([...completed, inProgress]);
    const deviation = computeDeviations(inProgress, cohorts)!;

    expect(deviation.costPerSqmPercent).toBeCloseTo(80, 10);
    expect(deviation.costPercent).toBeCloseTo(80, 10);
    expect(deviation.isOutlier).toBe(false);
    expect(deviation.outlierMetrics).toEqual([]);
    expect(deviation.suppressed).toBe(false);
  });

  test('returns null for a project with no area (unknown cohort)', () => {
    const projects = [project({ areaSqm: null }), ...mediumProjects([1, 2, 3, 4])];
    const cohorts = computeCohortStats(projects);

    expect(computeDeviations(projects[0], cohorts)).toBeNull();
    expect(computeDeviations(project({ areaSqm: 0 }), cohorts)).toBeNull();
  });

  test('returns null when the project cohort has no completed project to compare against', () => {
    const inProgress = project({ areaSqm: 50, status: 'active' });
    const cohorts = computeCohortStats([inProgress]);

    expect(computeDeviations(inProgress, cohorts)).toBeNull();
  });

  test('returns null deviations for figures the project lacks', () => {
    const projects = [
      project({ areaSqm: 50, durationDays: 50 }),
      project({ areaSqm: 50, durationDays: 50 }),
    ];
    const cohorts = computeCohortStats(projects);
    const noDuration = computeDeviations(project({ areaSqm: 50, durationDays: null }), cohorts)!;

    expect(noDuration.durationAbsolute).toBeNull();
    expect(noDuration.durationPercent).toBeNull();
    expect(noDuration.daysPerSqmAbsolute).toBeNull();
    expect(noDuration.daysPerSqmPercent).toBeNull();
    expect(noDuration.costAbsolute).not.toBeNull();
  });

  test('returns null percent, never Infinity, when the cohort average is zero', () => {
    const projects = mediumProjects([0, 0, 0, 0], 0);
    const cohorts = computeCohortStats(projects);
    const deviation = computeDeviations(project({ areaSqm: 50, totalActual: 100, durationDays: 5 }), cohorts)!;

    expect(deviation.costAbsolute).toBe(100);
    expect(deviation.costPercent).toBeNull();
    expect(deviation.costPerSqmPercent).toBeNull();
    expect(deviation.durationPercent).toBeNull();
    expect(deviation.isOutlier).toBe(false);
  });

  test('looks the cohort up from the project area, not from caller input', () => {
    const projects = [
      ...mediumProjects([5000, 5000, 5000, 5000]),
      ...[100, 100, 100, 100].map((totalActual) => project({ areaSqm: 20, totalActual })),
    ];
    const cohorts = computeCohortStats(projects);

    // Same cost, different area: compared against the matching cohort only.
    const small = computeDeviations(project({ areaSqm: 20, totalActual: 100 }), cohorts)!;
    const medium = computeDeviations(project({ areaSqm: 50, totalActual: 5000 }), cohorts)!;

    expect(small.costAbsolute).toBe(0);
    expect(medium.costAbsolute).toBe(0);
  });
});
