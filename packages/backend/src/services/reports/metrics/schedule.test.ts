import { describe, expect, test } from 'vitest';
import {
  isOverdue,
  plannedDurationDays,
  projectDurationDays,
  scheduleVarianceDays,
} from './schedule';

describe('scheduleVarianceDays', () => {
  test('reports a milestone completed before its target date as negative variance', () => {
    expect(scheduleVarianceDays('2026-03-10', '2026-03-07')).toBe(-3);
  });

  test('reports a late milestone as positive variance', () => {
    expect(scheduleVarianceDays('2026-03-10', '2026-03-15')).toBe(5);
  });

  test('reports an on-time milestone as zero', () => {
    expect(scheduleVarianceDays('2026-03-10', '2026-03-10')).toBe(0);
  });

  test('returns null when the milestone is not completed', () => {
    expect(scheduleVarianceDays('2026-03-10', null)).toBeNull();
    expect(scheduleVarianceDays('2026-03-10', undefined)).toBeNull();
    expect(scheduleVarianceDays('2026-03-10', '')).toBeNull();
  });

  test('returns null rather than NaN for unparseable or impossible dates', () => {
    expect(scheduleVarianceDays('2026-03-10', 'not-a-date')).toBeNull();
    expect(scheduleVarianceDays('not-a-date', '2026-03-10')).toBeNull();
    expect(scheduleVarianceDays('2026-02-30', '2026-03-10')).toBeNull();
    expect(scheduleVarianceDays(new Date('nope'), '2026-03-10')).toBeNull();
  });

  test('never returns negative zero', () => {
    expect(Object.is(scheduleVarianceDays('2026-03-10', '2026-03-10'), 0)).toBe(true);
  });

  test('matches MilestoneList.getForecastVarianceDays for date columns', () => {
    // Verbatim copy of MilestoneList.tsx:91-97.
    const reference = (targetDate: string, completedDate: string): number => {
      const target = new Date(targetDate);
      const completed = new Date(completedDate);
      const msPerDay = 1000 * 60 * 60 * 24;
      return Math.round((completed.getTime() - target.getTime()) / msPerDay);
    };

    const pairs: Array<[string, string]> = [
      ['2026-01-01', '2026-01-01'],
      ['2026-01-31', '2026-02-03'],
      ['2026-12-31', '2027-01-02'],
      ['2026-03-01', '2026-02-20'],
      ['2024-02-28', '2024-03-01'], // leap year
      ['2026-03-27', '2026-04-01'], // spans the EU DST change
      ['2026-03-06', '2026-03-10'], // spans the US DST change
    ];

    for (const [target, completed] of pairs) {
      expect(scheduleVarianceDays(target, completed)).toBe(reference(target, completed));
    }
  });

  describe('DST boundaries', () => {
    // Spring-forward and fall-back dates for the EU (Europe/Kyiv) and the US.
    // The suite is also run under several TZ values; see the task notes.
    const spans: Array<[string, string, number]> = [
      ['2026-03-27', '2026-03-31', 4], // EU spring forward 2026-03-29
      ['2026-10-23', '2026-10-27', 4], // EU fall back 2026-10-25
      ['2026-03-06', '2026-03-10', 4], // US spring forward 2026-03-08
      ['2026-10-30', '2026-11-03', 4], // US fall back 2026-11-01
      ['2026-03-29', '2026-03-30', 1], // across the change itself
      ['2026-03-01', '2026-11-01', 245], // spans both changes
    ];

    test.each(spans)('counts whole days from %s to %s as %i (date strings)', (a, b, days) => {
      expect(scheduleVarianceDays(a, b)).toBe(days);
    });

    test.each(spans)('counts whole days from %s to %s as %i (local Date objects)', (a, b, days) => {
      const toLocal = (s: string) => {
        const [y, m, d] = s.split('-').map(Number);
        return new Date(y, m - 1, d);
      };
      expect(scheduleVarianceDays(toLocal(a), toLocal(b))).toBe(days);
    });

    test('does not drift by one day for a local-midnight span containing a DST change', () => {
      // 23h or 25h in the local zone on the change day, yet exactly 1 calendar day.
      const before = new Date(2026, 2, 28); // day before the EU change
      const after = new Date(2026, 2, 30); // day after
      expect(scheduleVarianceDays(before, after)).toBe(2);
      expect(projectDurationDays(before, after, '2030-01-01')).toBe(2);
      expect(plannedDurationDays(before, after)).toBe(2);
    });
  });
});

describe('isOverdue', () => {
  test('computes overdue from dates even when status is not overdue', () => {
    // The function has no status parameter at all: an unfinished milestone whose
    // target date has passed is overdue regardless of what MilestoneStatus says,
    // and MilestoneStatus.OVERDUE is never written by any code path.
    expect(isOverdue('2026-03-01', null, '2026-03-10')).toBe(true);
  });

  test('is not overdue on the target date itself', () => {
    expect(isOverdue('2026-03-10', null, '2026-03-10')).toBe(false);
  });

  test('is overdue the day after the target date', () => {
    expect(isOverdue('2026-03-10', null, '2026-03-11')).toBe(true);
  });

  test('is not overdue before the target date', () => {
    expect(isOverdue('2026-03-10', null, '2026-03-09')).toBe(false);
  });

  test('is not overdue once completed, even when completed late', () => {
    expect(isOverdue('2026-03-01', '2026-03-20', '2026-04-01')).toBe(false);
    expect(isOverdue('2026-03-01', '2026-02-20', '2026-04-01')).toBe(false);
  });

  test('is deterministic: depends only on the supplied today', () => {
    expect(isOverdue('2026-03-10', null, '2000-01-01')).toBe(false);
    expect(isOverdue('2026-03-10', null, '2999-01-01')).toBe(true);
  });

  test('uses the local calendar day of a Date for today, ignoring time of day', () => {
    expect(isOverdue('2026-03-10', null, new Date(2026, 2, 10, 23, 59))).toBe(false);
    expect(isOverdue('2026-03-10', null, new Date(2026, 2, 11, 0, 1))).toBe(true);
  });

  test('is not overdue when the target or today is missing or invalid', () => {
    expect(isOverdue(null, null, '2026-03-10')).toBe(false);
    expect(isOverdue(undefined, null, '2026-03-10')).toBe(false);
    expect(isOverdue('garbage', null, '2026-03-10')).toBe(false);
    expect(isOverdue('2026-03-01', null, null)).toBe(false);
    expect(isOverdue('2026-03-01', null, 'garbage')).toBe(false);
  });

  test('is correct across a DST change', () => {
    expect(isOverdue('2026-03-28', null, '2026-03-30')).toBe(true);
    expect(isOverdue('2026-03-29', null, '2026-03-29')).toBe(false);
    expect(isOverdue('2026-10-25', null, '2026-10-26')).toBe(true);
  });
});

describe('projectDurationDays', () => {
  test('uses the actual end date when the project is completed', () => {
    expect(projectDurationDays('2026-01-01', '2026-02-01', '2026-06-01')).toBe(31);
  });

  test('uses today when there is no actual end date', () => {
    expect(projectDurationDays('2026-01-01', null, '2026-01-11')).toBe(10);
    expect(projectDurationDays('2026-01-01', undefined, '2026-01-11')).toBe(10);
    expect(projectDurationDays('2026-01-01', '', '2026-01-11')).toBe(10);
  });

  test('returns zero for a project started today', () => {
    expect(projectDurationDays('2026-01-11', null, '2026-01-11')).toBe(0);
  });

  test('returns the plain (negative) difference for a project that starts in the future', () => {
    expect(projectDurationDays('2026-02-01', null, '2026-01-25')).toBe(-7);
  });

  test('ignores today entirely once an actual end date is present', () => {
    expect(projectDurationDays('2026-01-01', '2026-01-31', '2026-01-02')).toBe(30);
    expect(projectDurationDays('2026-01-01', '2026-01-31', '2099-01-02')).toBe(30);
  });

  test('returns null without a valid start date', () => {
    expect(projectDurationDays(null, '2026-02-01', '2026-06-01')).toBeNull();
    expect(projectDurationDays('garbage', null, '2026-06-01')).toBeNull();
  });

  test('returns null when there is no actual end and today is invalid', () => {
    expect(projectDurationDays('2026-01-01', null, null)).toBeNull();
  });

  test('handles a leap year', () => {
    expect(projectDurationDays('2024-02-01', '2024-03-01', '2030-01-01')).toBe(29);
    expect(projectDurationDays('2026-02-01', '2026-03-01', '2030-01-01')).toBe(28);
  });
});

describe('plannedDurationDays', () => {
  test('returns estimated end minus start', () => {
    expect(plannedDurationDays('2026-01-01', '2026-04-01')).toBe(90);
  });

  test('returns null when either date is missing or invalid', () => {
    expect(plannedDurationDays(null, '2026-04-01')).toBeNull();
    expect(plannedDurationDays('2026-01-01', null)).toBeNull();
    expect(plannedDurationDays('2026-01-01', 'garbage')).toBeNull();
  });

  test('returns a negative value when the estimated end precedes the start', () => {
    expect(plannedDurationDays('2026-04-01', '2026-01-01')).toBe(-90);
  });
});
