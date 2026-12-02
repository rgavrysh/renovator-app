import { describe, expect, test } from 'vitest';
import {
  classifyBudgetHealth,
  computeVariance,
  splitRealizedVsCommitted,
} from './money';

describe('computeVariance', () => {
  test('returns absolute and percent variance for an overspend', () => {
    expect(computeVariance(1150, 1000)).toEqual({
      varianceAbsolute: 150,
      variancePercent: 15,
    });
  });

  test('returns negative variance for an underspend', () => {
    expect(computeVariance(800, 1000)).toEqual({
      varianceAbsolute: -200,
      variancePercent: -20,
    });
  });

  test('returns zero variance when actual equals the estimate', () => {
    expect(computeVariance(1000, 1000)).toEqual({
      varianceAbsolute: 0,
      variancePercent: 0,
    });
  });

  test('returns null variance percent for a zero estimate', () => {
    const result = computeVariance(500, 0);
    expect(result.varianceAbsolute).toBe(500);
    expect(result.variancePercent).toBeNull();
  });

  test('returns null variance percent for a zero estimate and zero actual', () => {
    const result = computeVariance(0, 0);
    expect(result.varianceAbsolute).toBe(0);
    expect(result.variancePercent).toBeNull();
  });

  test('never produces Infinity or NaN', () => {
    for (const [actual, estimated] of [
      [500, 0],
      [0, 0],
      [-5, 0],
      [100, -50],
    ]) {
      const { variancePercent } = computeVariance(actual, estimated);
      expect(variancePercent).toBeNull();
    }
  });
});

describe('classifyBudgetHealth', () => {
  test('classifies 20.0% overspend as warning, not critical', () => {
    expect(classifyBudgetHealth(1200, 1000)).toBe('warning');
  });

  test('classifies anything strictly above 20% overspend as critical', () => {
    expect(classifyBudgetHealth(1200.01, 1000)).toBe('critical');
    expect(classifyBudgetHealth(2000, 1000)).toBe('critical');
  });

  test('classifies 10.0% overspend as ok, not warning', () => {
    expect(classifyBudgetHealth(1100, 1000)).toBe('ok');
  });

  test('classifies anything strictly above 10% overspend as warning', () => {
    expect(classifyBudgetHealth(1100.01, 1000)).toBe('warning');
    expect(classifyBudgetHealth(1150, 1000)).toBe('warning');
  });

  test('classifies spend at or under the estimate as ok', () => {
    expect(classifyBudgetHealth(1000, 1000)).toBe('ok');
    expect(classifyBudgetHealth(0, 1000)).toBe('ok');
  });

  test('does not flag underspend', () => {
    expect(classifyBudgetHealth(100, 1000)).toBe('ok');
    expect(classifyBudgetHealth(1, 1000000)).toBe('ok');
  });

  test('classifies as ok when there is no positive estimate', () => {
    expect(classifyBudgetHealth(500, 0)).toBe('ok');
    expect(classifyBudgetHealth(0, 0)).toBe('ok');
    expect(classifyBudgetHealth(500, -100)).toBe('ok');
  });

  test('agrees with the BudgetService.checkBudgetAlerts rule across a sweep', () => {
    // Reference implementation: a verbatim copy of the rule at
    // BudgetService.checkBudgetAlerts (:298-311), expressed as a health level.
    const reference = (actual: number, estimated: number) => {
      if (estimated > 0) {
        const variancePercentage = ((actual - estimated) / estimated) * 100;
        if (variancePercentage > 10) {
          return variancePercentage > 20 ? 'critical' : 'warning';
        }
      }
      return 'ok';
    };

    for (const estimated of [0, 1, 3, 100, 333.33, 1000, 12345.67]) {
      for (let percent = -50; percent <= 60; percent += 0.5) {
        const actual = estimated * (1 + percent / 100);
        expect(classifyBudgetHealth(actual, estimated)).toBe(reference(actual, estimated));
      }
    }
  });
});

describe('splitRealizedVsCommitted', () => {
  test('committedTotal includes incomplete tasks while realizedToDate excludes them', () => {
    const result = splitRealizedVsCommitted(
      [
        { actualPrice: 300, completedDate: '2026-02-01' },
        { actualPrice: 500, completedDate: null },
        { actualPrice: 200 },
      ],
      []
    );

    expect(result.committedTotal).toBe(1000);
    expect(result.realizedToDate).toBe(300);
    expect(result.committedTotal).toBeGreaterThan(result.realizedToDate);
  });

  test('matches the TaskService.calculateTotalTaskCosts sum for tasks regardless of status', () => {
    const tasks = [
      { actualPrice: '150.50', completedDate: '2026-03-01' },
      { actualPrice: '49.50', completedDate: null },
      { actualPrice: null, completedDate: null },
      { actualPrice: undefined },
    ];
    // Reference: the reduce at TaskService.ts:269-271.
    const expected = tasks.reduce(
      (sum, task) => sum + (task.actualPrice ? Number(task.actualPrice) : 0),
      0
    );

    expect(splitRealizedVsCommitted(tasks, []).committedTotal).toBe(expected);
    expect(expected).toBe(200);
  });

  test('counts every budget item in committedTotal and realizedToDate', () => {
    const result = splitRealizedVsCommitted(
      [],
      [
        { actualCost: 100, expenseDate: '2026-01-10', createdAt: '2026-01-20T10:00:00Z' },
        { actualCost: '250.25', expenseDate: null, createdAt: '2026-01-21T10:00:00Z' },
      ]
    );

    expect(result.committedTotal).toBe(350.25);
    expect(result.realizedToDate).toBe(350.25);
  });

  test('falls back to created_at for a budget item with no expense date', () => {
    const withFallback = splitRealizedVsCommitted(
      [],
      [{ actualCost: 80, expenseDate: null, createdAt: new Date('2026-01-21T10:00:00Z') }]
    );
    expect(withFallback.realizedToDate).toBe(80);

    // An item with neither date has no place on the time axis: committed, not realized.
    const noDates = splitRealizedVsCommitted([], [{ actualCost: 80 }]);
    expect(noDates.committedTotal).toBe(80);
    expect(noDates.realizedToDate).toBe(0);
  });

  test('combines tasks and budget items into the two figures', () => {
    const result = splitRealizedVsCommitted(
      [
        { actualPrice: 1000, completedDate: '2026-02-01' },
        { actualPrice: 400, completedDate: null },
      ],
      [{ actualCost: 600, expenseDate: '2026-02-05', createdAt: '2026-02-05T00:00:00Z' }]
    );

    expect(result).toEqual({ realizedToDate: 1600, committedTotal: 2000 });
  });

  test('returns zeros for no tasks and no budget items', () => {
    expect(splitRealizedVsCommitted([], [])).toEqual({ realizedToDate: 0, committedTotal: 0 });
  });

  test('treats an invalid or empty completed date as not completed', () => {
    const result = splitRealizedVsCommitted(
      [
        { actualPrice: 10, completedDate: '' },
        { actualPrice: 20, completedDate: 'not-a-date' },
        { actualPrice: 40, completedDate: new Date('nope') },
        { actualPrice: 80, completedDate: new Date('2026-04-01') },
      ],
      []
    );

    expect(result.committedTotal).toBe(150);
    expect(result.realizedToDate).toBe(80);
  });

  test('ignores non-numeric amounts rather than propagating NaN', () => {
    const result = splitRealizedVsCommitted(
      [{ actualPrice: 'abc', completedDate: '2026-01-01' }, { actualPrice: 5, completedDate: '2026-01-01' }],
      [{ actualCost: undefined, createdAt: '2026-01-01' }]
    );

    expect(result).toEqual({ realizedToDate: 5, committedTotal: 5 });
  });

  test('does not mutate its inputs', () => {
    const tasks = [{ actualPrice: 1, completedDate: '2026-01-01' }];
    const items = [{ actualCost: 2, createdAt: '2026-01-01' }];
    const tasksCopy = JSON.parse(JSON.stringify(tasks));
    const itemsCopy = JSON.parse(JSON.stringify(items));

    splitRealizedVsCommitted(tasks, items);

    expect(tasks).toEqual(tasksCopy);
    expect(items).toEqual(itemsCopy);
  });
});
