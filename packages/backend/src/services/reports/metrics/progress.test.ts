import { describe, expect, test } from 'vitest';
import type { ReportMilestoneStatus } from '../contracts';
import {
  computeProgress,
  costWeightedProgress,
  milestoneCountProgress,
  type MilestoneProgressInput,
} from './progress';

const milestone = (
  status: ReportMilestoneStatus,
  actualCost: MilestoneProgressInput['actualCost'] = 0
): MilestoneProgressInput => ({ status, actualCost });

describe('milestoneCountProgress', () => {
  test('reports 100% milestone progress for a single completed milestone', () => {
    // The known-misleading dashboard behavior PR-4 calls out; the report must
    // agree with it rather than silently diverging.
    expect(milestoneCountProgress([milestone('completed', 5)])).toBe(100);
  });

  test('returns 0 for an empty list', () => {
    expect(milestoneCountProgress([])).toBe(0);
  });

  test('returns 0 when nothing is completed', () => {
    expect(
      milestoneCountProgress([milestone('not_started'), milestone('in_progress')])
    ).toBe(0);
  });

  test('rounds to a whole percent like MilestoneService.calculateProgress', () => {
    expect(
      milestoneCountProgress([
        milestone('completed'),
        milestone('not_started'),
        milestone('not_started'),
      ])
    ).toBe(33);
    expect(
      milestoneCountProgress([
        milestone('completed'),
        milestone('completed'),
        milestone('not_started'),
      ])
    ).toBe(67);
    // 1/8 = 12.5 rounds half up, as Math.round does in the original.
    expect(
      milestoneCountProgress([
        milestone('completed'),
        ...Array.from({ length: 7 }, () => milestone('not_started')),
      ])
    ).toBe(13);
  });

  test('counts only status completed, not overdue or in progress', () => {
    expect(
      milestoneCountProgress([
        milestone('completed'),
        milestone('overdue'),
        milestone('in_progress'),
        milestone('not_started'),
      ])
    ).toBe(25);
  });

  test('matches the MilestoneService.calculateProgress formula across a sweep', () => {
    // Verbatim copy of MilestoneService.ts:157-165, on the same inputs.
    const reference = (statuses: ReportMilestoneStatus[]): number => {
      if (statuses.length === 0) {
        return 0;
      }
      const completedCount = statuses.filter((s) => s === 'completed').length;
      return Math.round((completedCount / statuses.length) * 100);
    };

    for (let total = 0; total <= 12; total++) {
      for (let done = 0; done <= total; done++) {
        const statuses: ReportMilestoneStatus[] = [
          ...Array.from({ length: done }, () => 'completed' as const),
          ...Array.from({ length: total - done }, () => 'in_progress' as const),
        ];
        expect(milestoneCountProgress(statuses.map((s) => milestone(s)))).toBe(
          reference(statuses)
        );
      }
    }
  });
});

describe('costWeightedProgress', () => {
  test('reports cost-weighted progress below milestone progress when the completed milestone is cheap', () => {
    // One cheap completed milestone out of two: 50% by count, but only 5% of
    // the budget. The divergence is the whole point of PR-4.
    const milestones = [milestone('completed', 100), milestone('in_progress', 1500)];

    expect(milestoneCountProgress(milestones)).toBe(50);
    expect(costWeightedProgress(milestones, 2000)).toBe(5);
  });

  test('returns above 100 percent when completed milestones exceed the estimate', () => {
    const milestones = [milestone('completed', 1500), milestone('completed', 500)];

    expect(costWeightedProgress(milestones, 1000)).toBe(200);
  });

  test('does not clamp a value just over 100 percent', () => {
    expect(costWeightedProgress([milestone('completed', 1001)], 1000)).toBeCloseTo(100.1, 10);
  });

  test('returns null cost-weighted progress when total_estimated is zero', () => {
    expect(costWeightedProgress([milestone('completed', 500)], 0)).toBeNull();
    expect(costWeightedProgress([], 0)).toBeNull();
  });

  test('returns null rather than Infinity or NaN for a non-positive estimate', () => {
    expect(costWeightedProgress([milestone('completed', 500)], -100)).toBeNull();
    expect(costWeightedProgress([milestone('completed', 500)], Number.NaN)).toBeNull();
  });

  test('excludes incomplete milestones from the numerator', () => {
    const milestones = [
      milestone('completed', 200),
      milestone('in_progress', 5000),
      milestone('not_started', 3000),
      milestone('overdue', 700),
    ];

    expect(costWeightedProgress(milestones, 1000)).toBe(20);
  });

  test('returns 0 when no milestone is completed', () => {
    expect(costWeightedProgress([milestone('in_progress', 900)], 1000)).toBe(0);
  });

  test('returns 0 for an empty milestone list with a positive estimate', () => {
    expect(costWeightedProgress([], 1000)).toBe(0);
  });

  test('is a percent of the estimate, not of actual cost', () => {
    // Everything spent is on completed work, yet only 50% of the estimate is
    // accounted for: a denominator of actual cost would read 100%.
    expect(costWeightedProgress([milestone('completed', 500)], 1000)).toBe(50);
  });

  test('accepts decimal costs as strings, as pg returns them', () => {
    expect(
      costWeightedProgress([milestone('completed', '250.50'), milestone('completed', '249.50')], 1000)
    ).toBe(50);
  });

  test('treats missing or non-numeric costs as zero', () => {
    expect(
      costWeightedProgress(
        [
          milestone('completed', null),
          milestone('completed', undefined),
          milestone('completed', 'abc'),
          milestone('completed', 100),
        ],
        1000
      )
    ).toBe(10);
  });
});

describe('computeProgress', () => {
  test('returns both measures as distinct named fields with their counts', () => {
    const result = computeProgress(
      [milestone('completed', 100), milestone('in_progress', 1500)],
      2000
    );

    expect(result).toEqual({
      milestoneCountPercent: 50,
      costWeightedPercent: 5,
      milestoneCount: 2,
      completedMilestoneCount: 1,
    });
  });

  test('shows the live-dashboard case: 100% by count, small by cost', () => {
    const result = computeProgress([milestone('completed', 100)], 10000);

    expect(result.milestoneCountPercent).toBe(100);
    expect(result.costWeightedPercent).toBe(1);
  });

  test('returns zeros and a null cost-weighted figure for a project with no milestones or budget', () => {
    expect(computeProgress([], 0)).toEqual({
      milestoneCountPercent: 0,
      costWeightedPercent: null,
      milestoneCount: 0,
      completedMilestoneCount: 0,
    });
  });

  test('does not mutate its input', () => {
    const milestones = [milestone('completed', 1), milestone('in_progress', 2)];
    const copy = JSON.parse(JSON.stringify(milestones));

    computeProgress(milestones, 10);

    expect(milestones).toEqual(copy);
  });
});
