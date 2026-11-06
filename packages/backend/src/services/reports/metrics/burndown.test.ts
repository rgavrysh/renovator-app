import { describe, expect, test } from 'vitest';
import {
  buildActualRemainingLine,
  buildBurndown,
  buildPlannedLine,
  buildRemainingTaskLines,
} from './burndown';
import { splitRealizedVsCommitted } from './money';

const START = '2026-03-01';
const END = '2026-03-31';

describe('buildPlannedLine', () => {
  test('draws a straight line from the estimate at start to zero at the estimated end', () => {
    expect(buildPlannedLine(1000, START, END)).toEqual([
      { date: '2026-03-01', value: 1000 },
      { date: '2026-03-31', value: 0 },
    ]);
  });

  test('clamps the planned line at zero when today is past the estimated end date', () => {
    const line = buildPlannedLine(1000, START, END, '2026-04-15');

    expect(line).toEqual([
      { date: '2026-03-01', value: 1000 },
      { date: '2026-03-31', value: 0 },
      { date: '2026-04-15', value: 0 },
    ]);
    expect(line.every((point) => point.value >= 0)).toBe(true);
  });

  test('adds nothing when today is on or before the estimated end date', () => {
    expect(buildPlannedLine(1000, START, END, '2026-03-15')).toHaveLength(2);
    expect(buildPlannedLine(1000, START, END, END)).toHaveLength(2);
    expect(buildPlannedLine(1000, START, END, '2026-01-01')).toHaveLength(2);
  });

  test('ignores an invalid today rather than throwing', () => {
    expect(buildPlannedLine(1000, START, END, 'garbage')).toHaveLength(2);
  });

  test('returns an empty line when there is no baseline to draw', () => {
    expect(buildPlannedLine(1000, null, END)).toEqual([]);
    expect(buildPlannedLine(1000, START, null)).toEqual([]);
    expect(buildPlannedLine(1000, 'garbage', END)).toEqual([]);
    expect(buildPlannedLine(0, START, END)).toEqual([]);
    expect(buildPlannedLine(-5, START, END)).toEqual([]);
    expect(buildPlannedLine(Number.NaN, START, END)).toEqual([]);
  });

  test('returns an empty line when the end is not after the start', () => {
    expect(buildPlannedLine(1000, END, START)).toEqual([]);
    expect(buildPlannedLine(1000, START, START)).toEqual([]);
  });
});

describe('buildActualRemainingLine', () => {
  test('subtracts cumulative dated spend from the estimate and anchors at the start date', () => {
    const line = buildActualRemainingLine(
      1000,
      [{ actualPrice: 200, completedDate: '2026-03-10' }],
      [{ actualCost: 100, expenseDate: '2026-03-05' }],
      START,
      '2026-03-10'
    );

    expect(line).toEqual([
      { date: '2026-03-01', value: 1000 },
      { date: '2026-03-05', value: 900 },
      { date: '2026-03-10', value: 700 },
    ]);
  });

  test('falls back to created_at for budget items with no expense date', () => {
    const line = buildActualRemainingLine(
      1000,
      [],
      [{ actualCost: 100, expenseDate: null, createdAt: new Date(2026, 2, 7, 15, 30) }],
      START,
      '2026-03-07'
    );

    expect(line).toEqual([
      { date: '2026-03-01', value: 1000 },
      { date: '2026-03-07', value: 900 },
    ]);
  });

  test('prefers the expense date over created_at when both are set', () => {
    const line = buildActualRemainingLine(
      1000,
      [],
      [{ actualCost: 100, expenseDate: '2026-03-05', createdAt: '2026-03-20T10:00:00Z' }],
      START,
      '2026-03-05'
    );

    expect(line.map((p) => p.date)).toEqual(['2026-03-01', '2026-03-05']);
  });

  test('excludes incomplete tasks from the actual line so it does not reach the committed total', () => {
    const tasks = [
      { actualPrice: 100, completedDate: '2026-03-05' },
      { actualPrice: 50, completedDate: null },
    ];
    const line = buildActualRemainingLine(1000, tasks, [], START, '2026-03-10');
    const { realizedToDate, committedTotal } = splitRealizedVsCommitted(tasks, []);

    expect(line[line.length - 1].value).toBe(900);
    // Ends at estimate - realizedToDate, NOT at estimate - committedTotal.
    expect(line[line.length - 1].value).toBeCloseTo(1000 - realizedToDate, 10);
    expect(line[line.length - 1].value).not.toBeCloseTo(1000 - committedTotal, 10);
  });

  test('returns an empty series rather than throwing when there is no dated spend', () => {
    expect(buildActualRemainingLine(1000, [], [], START, '2026-03-10')).toEqual([]);
    // Only incomplete tasks: nothing has a date.
    expect(
      buildActualRemainingLine(
        1000,
        [{ actualPrice: 50, completedDate: null }],
        [],
        START,
        '2026-03-10'
      )
    ).toEqual([]);
  });

  test('returns an empty series for zero-cost spend, so it cannot draw a flat line', () => {
    expect(
      buildActualRemainingLine(
        1000,
        [{ actualPrice: 0, completedDate: '2026-03-05' }],
        [{ actualCost: 0, expenseDate: '2026-03-05' }, { actualCost: null, expenseDate: '2026-03-06' }],
        START,
        '2026-03-10'
      )
    ).toEqual([]);
  });

  test('returns an empty series when there is no positive estimate', () => {
    const spend = [{ actualCost: 100, expenseDate: '2026-03-05' }];
    expect(buildActualRemainingLine(0, [], spend, START, '2026-03-10')).toEqual([]);
    expect(buildActualRemainingLine(-1, [], spend, START, '2026-03-10')).toEqual([]);
  });

  test('aggregates spend on the same calendar date into one point', () => {
    const line = buildActualRemainingLine(
      1000,
      [{ actualPrice: 30, completedDate: '2026-03-05' }],
      [
        { actualCost: 100, expenseDate: '2026-03-05' },
        { actualCost: 20, expenseDate: null, createdAt: '2026-03-05T22:00:00' },
      ],
      START,
      '2026-03-05'
    );

    expect(line).toEqual([
      { date: '2026-03-01', value: 1000 },
      { date: '2026-03-05', value: 850 },
    ]);
  });

  test('sorts points ascending by date regardless of input order', () => {
    const line = buildActualRemainingLine(
      1000,
      [],
      [
        { actualCost: 10, expenseDate: '2026-03-20' },
        { actualCost: 10, expenseDate: '2026-03-03' },
        { actualCost: 10, expenseDate: '2026-03-12' },
      ],
      START,
      '2026-03-20'
    );

    expect(line.map((p) => p.date)).toEqual([
      '2026-03-01',
      '2026-03-03',
      '2026-03-12',
      '2026-03-20',
    ]);
    expect(line.map((p) => p.value)).toEqual([1000, 990, 980, 970]);
  });

  test('carries the last value forward to today', () => {
    const line = buildActualRemainingLine(
      1000,
      [],
      [{ actualCost: 100, expenseDate: '2026-03-05' }],
      START,
      '2026-03-20'
    );

    expect(line[line.length - 1]).toEqual({ date: '2026-03-20', value: 900 });
  });

  test('does not carry forward when today is on or before the last spend', () => {
    const line = buildActualRemainingLine(
      1000,
      [],
      [{ actualCost: 100, expenseDate: '2026-03-05' }],
      START,
      '2026-03-05'
    );

    expect(line).toHaveLength(2);
  });

  test('keeps future-dated spend instead of cutting off at today', () => {
    const line = buildActualRemainingLine(
      1000,
      [],
      [{ actualCost: 100, expenseDate: '2026-03-25' }],
      START,
      '2026-03-10'
    );

    expect(line[line.length - 1]).toEqual({ date: '2026-03-25', value: 900 });
  });

  test('goes negative on overspend rather than clamping', () => {
    const line = buildActualRemainingLine(
      100,
      [],
      [{ actualCost: 150, expenseDate: '2026-03-05' }],
      START,
      '2026-03-05'
    );

    expect(line[line.length - 1].value).toBe(-50);
  });

  test('raises the line for a negative cost such as a refund', () => {
    const line = buildActualRemainingLine(
      1000,
      [],
      [
        { actualCost: 100, expenseDate: '2026-03-05' },
        { actualCost: -40, expenseDate: '2026-03-06' },
      ],
      START,
      '2026-03-06'
    );

    expect(line[line.length - 1].value).toBe(940);
  });

  test('begins at the first spend, with no anchor, when spend precedes the start date', () => {
    const line = buildActualRemainingLine(
      1000,
      [],
      [{ actualCost: 200, expenseDate: '2026-03-02' }],
      '2026-03-10',
      '2026-03-20'
    );

    expect(line).toEqual([
      { date: '2026-03-02', value: 800 },
      { date: '2026-03-20', value: 800 },
    ]);
  });

  test('adds no anchor without a valid start date', () => {
    const line = buildActualRemainingLine(
      1000,
      [],
      [{ actualCost: 100, expenseDate: '2026-03-05' }],
      null,
      '2026-03-05'
    );

    expect(line).toEqual([{ date: '2026-03-05', value: 900 }]);
  });

  test('adds no anchor when the first spend is on the start date itself', () => {
    const line = buildActualRemainingLine(
      1000,
      [],
      [{ actualCost: 100, expenseDate: START }],
      START,
      START
    );

    expect(line).toEqual([{ date: '2026-03-01', value: 900 }]);
  });

  test('accepts decimal costs as strings, as pg returns them', () => {
    const line = buildActualRemainingLine(
      1000,
      [{ actualPrice: '150.50', completedDate: '2026-03-05' }],
      [{ actualCost: '49.50', expenseDate: '2026-03-05' }],
      START,
      '2026-03-05'
    );

    expect(line[line.length - 1].value).toBe(800);
  });

  test('does not mutate its inputs', () => {
    const tasks = [{ actualPrice: 1, completedDate: '2026-03-05' }];
    const items = [{ actualCost: 2, expenseDate: '2026-03-05' }];
    const snapshot = JSON.parse(JSON.stringify({ tasks, items }));

    buildActualRemainingLine(100, tasks, items, START, '2026-03-10');

    expect({ tasks, items }).toEqual(snapshot);
  });
});

describe('buildRemainingTaskLines', () => {
  const tasks = [
    { actualPrice: 100, completedDate: '2026-03-05' },
    { actualPrice: 200, completedDate: '2026-03-10' },
    { actualPrice: 50, completedDate: null },
  ];

  test('returns both remaining count and remaining value series', () => {
    const { remainingTaskCount, remainingTaskValue } = buildRemainingTaskLines(
      tasks,
      START,
      '2026-03-20'
    );

    expect(remainingTaskCount).toEqual([
      { date: '2026-03-01', value: 3 },
      { date: '2026-03-05', value: 2 },
      { date: '2026-03-10', value: 1 },
      { date: '2026-03-20', value: 1 },
    ]);
    expect(remainingTaskValue).toEqual([
      { date: '2026-03-01', value: 350 },
      { date: '2026-03-05', value: 250 },
      { date: '2026-03-10', value: 50 },
      { date: '2026-03-20', value: 50 },
    ]);
  });

  test('gives both series identical dates so the toggle is a pure render switch', () => {
    const { remainingTaskCount, remainingTaskValue } = buildRemainingTaskLines(
      [
        { actualPrice: 0, completedDate: '2026-03-04' },
        { actualPrice: null, completedDate: '2026-03-06' },
        { actualPrice: 80, completedDate: '2026-03-06' },
        { actualPrice: 10, completedDate: null },
      ],
      START,
      '2026-03-08'
    );

    expect(remainingTaskCount.map((p) => p.date)).toEqual(remainingTaskValue.map((p) => p.date));
  });

  test('ends at the incomplete tasks, the time-chart view of the committed-vs-realized gap', () => {
    const { remainingTaskCount, remainingTaskValue } = buildRemainingTaskLines(
      tasks,
      START,
      '2026-03-20'
    );

    expect(remainingTaskCount[remainingTaskCount.length - 1].value).toBe(1);
    expect(remainingTaskValue[remainingTaskValue.length - 1].value).toBe(50);
  });

  test('lowers the count but leaves the value flat for a free task', () => {
    const { remainingTaskCount, remainingTaskValue } = buildRemainingTaskLines(
      [
        { actualPrice: 0, completedDate: '2026-03-05' },
        { actualPrice: null, completedDate: null },
      ],
      START,
      '2026-03-05'
    );

    expect(remainingTaskCount.map((p) => p.value)).toEqual([2, 1]);
    expect(remainingTaskValue.map((p) => p.value)).toEqual([0, 0]);
  });

  test('aggregates tasks completed on the same day into one point', () => {
    const { remainingTaskCount, remainingTaskValue } = buildRemainingTaskLines(
      [
        { actualPrice: 10, completedDate: '2026-03-05' },
        { actualPrice: 20, completedDate: new Date(2026, 2, 5, 18, 0) },
        { actualPrice: 5, completedDate: null },
      ],
      START,
      '2026-03-05'
    );

    expect(remainingTaskCount).toEqual([
      { date: '2026-03-01', value: 3 },
      { date: '2026-03-05', value: 1 },
    ]);
    expect(remainingTaskValue).toEqual([
      { date: '2026-03-01', value: 35 },
      { date: '2026-03-05', value: 5 },
    ]);
  });

  test('returns both series empty when no task has a completed date', () => {
    expect(
      buildRemainingTaskLines([{ actualPrice: 10, completedDate: null }, { actualPrice: 5 }], START, '2026-03-10')
    ).toEqual({ remainingTaskCount: [], remainingTaskValue: [] });
    expect(buildRemainingTaskLines([], START, '2026-03-10')).toEqual({
      remainingTaskCount: [],
      remainingTaskValue: [],
    });
  });

  test('reaches zero when every task is completed', () => {
    const { remainingTaskCount, remainingTaskValue } = buildRemainingTaskLines(
      [
        { actualPrice: 10, completedDate: '2026-03-05' },
        { actualPrice: 20, completedDate: '2026-03-06' },
      ],
      START,
      '2026-03-06'
    );

    expect(remainingTaskCount[remainingTaskCount.length - 1].value).toBe(0);
    expect(remainingTaskValue[remainingTaskValue.length - 1].value).toBe(0);
  });

  test('begins at the first completion, with no anchor, when it precedes the start date', () => {
    const { remainingTaskCount } = buildRemainingTaskLines(
      [{ actualPrice: 10, completedDate: '2026-03-02' }, { actualPrice: 10, completedDate: null }],
      '2026-03-10',
      '2026-03-10'
    );

    expect(remainingTaskCount).toEqual([
      { date: '2026-03-02', value: 1 },
      { date: '2026-03-10', value: 1 },
    ]);
  });
});

describe('buildBurndown', () => {
  const input = {
    totalEstimated: 1000,
    startDate: START,
    estimatedEndDate: END,
    today: '2026-03-20',
    tasks: [
      { actualPrice: 100, completedDate: '2026-03-05' },
      { actualPrice: 50, completedDate: null },
    ],
    budgetItems: [{ actualCost: 200, expenseDate: '2026-03-07' }],
  };

  test('assembles every line of the BurndownSeries contract', () => {
    const series = buildBurndown(input);

    expect(Object.keys(series).sort()).toEqual([
      'actualRemaining',
      'planned',
      'remainingTaskCount',
      'remainingTaskValue',
      'todayMarker',
    ]);
    expect(series.planned).toEqual(buildPlannedLine(1000, START, END, '2026-03-20'));
    expect(series.actualRemaining.map((p) => p.value)).toEqual([1000, 900, 700, 700]);
    expect(series.remainingTaskCount.map((p) => p.value)).toEqual([2, 1, 1]);
    expect(series.remainingTaskValue.map((p) => p.value)).toEqual([150, 50, 50]);
  });

  test('returns the today marker as normalized data', () => {
    expect(buildBurndown(input).todayMarker).toBe('2026-03-20');
    expect(buildBurndown({ ...input, today: new Date(2026, 2, 20, 23, 59) }).todayMarker).toBe(
      '2026-03-20'
    );
  });

  test('throws a RangeError when today is missing or invalid', () => {
    expect(() => buildBurndown({ ...input, today: null })).toThrow(RangeError);
    expect(() => buildBurndown({ ...input, today: 'garbage' })).toThrow(RangeError);
  });

  test('degrades to empty lines for a minimal project without throwing', () => {
    const series = buildBurndown({
      totalEstimated: 0,
      startDate: null,
      estimatedEndDate: null,
      today: '2026-03-20',
      tasks: [],
      budgetItems: [],
    });

    expect(series).toEqual({
      planned: [],
      actualRemaining: [],
      remainingTaskCount: [],
      remainingTaskValue: [],
      todayMarker: '2026-03-20',
    });
  });

  test('still builds data-driven lines when the start and end dates are missing', () => {
    const series = buildBurndown({ ...input, startDate: null, estimatedEndDate: null });

    expect(series.planned).toEqual([]);
    expect(series.actualRemaining.length).toBeGreaterThan(0);
    expect(series.remainingTaskCount.length).toBeGreaterThan(0);
  });

  test('is deterministic: the same input always gives the same output', () => {
    expect(buildBurndown(input)).toEqual(buildBurndown(input));
  });
});

describe('DST boundaries', () => {
  test('keeps one point per calendar day across a DST change', () => {
    const line = buildActualRemainingLine(
      1000,
      [],
      [
        { actualCost: 10, expenseDate: '2026-03-28' },
        { actualCost: 10, expenseDate: new Date(2026, 2, 29, 12, 0) },
        { actualCost: 10, expenseDate: new Date(2026, 2, 30, 0, 30) },
      ],
      '2026-03-27',
      '2026-03-30'
    );

    expect(line.map((p) => p.date)).toEqual([
      '2026-03-27',
      '2026-03-28',
      '2026-03-29',
      '2026-03-30',
    ]);
  });

  test('formats day-number dates without drifting in any timezone', () => {
    expect(buildPlannedLine(100, '2026-10-24', '2026-10-26')).toEqual([
      { date: '2026-10-24', value: 100 },
      { date: '2026-10-26', value: 0 },
    ]);
  });
});
