import { describe, it, expect } from 'vitest';
import { formatDate, formatDateShort } from './date';

describe('formatDate', () => {
  it('formats a date-only string in English', () => {
    expect(formatDate('2024-01-15', 'en')).toBe('Jan 15, 2024');
  });

  it('formats a date-only string in Ukrainian', () => {
    const result = formatDate('2024-01-15', 'uk');
    expect(result).toContain('15');
    expect(result).toContain('січ');
    expect(result).toContain('2024');
  });

  it('treats any uk-prefixed language as Ukrainian and everything else as English', () => {
    expect(formatDate('2024-01-15', 'uk-UA')).toBe(formatDate('2024-01-15', 'uk'));
    expect(formatDate('2024-01-15', 'en-GB')).toBe('Jan 15, 2024');
    expect(formatDate('2024-01-15', 'fr')).toBe('Jan 15, 2024');
  });

  it('does not shift a date-only string to the previous day (timezone-independent)', () => {
    // A bare YYYY-MM-DD parses as UTC midnight; formatting it in a zone west of
    // UTC without pinning would render Jan 14. Run with TZ=America/Los_Angeles
    // to exercise this on a machine in a positive-offset zone.
    expect(formatDate('2024-01-01', 'en')).toBe('Jan 1, 2024');
    expect(formatDate('2024-12-31', 'en')).toBe('Dec 31, 2024');
  });

  it('formats a full timestamp in local time', () => {
    // No `Z`/offset, so this is parsed as local time and is the same calendar
    // day in every timezone. (A `Z` timestamp is deliberately rendered in the
    // viewer's local zone, like the helpers this replaces, so its day depends
    // on the machine's zone and is not asserted here.)
    expect(formatDate('2024-01-15T12:00:00', 'en')).toBe('Jan 15, 2024');
  });

  it('formats a Date object', () => {
    expect(formatDate(new Date(2024, 0, 15, 12), 'en')).toBe('Jan 15, 2024');
  });

  it('ignores surrounding whitespace', () => {
    expect(formatDate('  2024-01-15  ', 'en')).toBe('Jan 15, 2024');
  });

  describe('empty and invalid input', () => {
    it.each([
      ['null', null],
      ['undefined', undefined],
      ['empty string', ''],
      ['whitespace-only string', '   '],
      ['unparseable string', 'not-a-date'],
      ['Invalid Date object', new Date('not-a-date')],
    ] as const)('returns an empty string for %s', (_label, input) => {
      expect(formatDate(input, 'en')).toBe('');
      expect(formatDate(input, 'uk')).toBe('');
    });

    it('never returns "Invalid Date"', () => {
      expect(formatDate('garbage', 'en')).not.toContain('Invalid');
    });
  });
});

describe('formatDateShort', () => {
  it('formats month and day in English', () => {
    expect(formatDateShort('2024-01-15', 'en')).toBe('Jan 15');
  });

  it('formats month and day in Ukrainian', () => {
    const result = formatDateShort('2024-01-15', 'uk');
    expect(result).toContain('15');
    expect(result).toContain('січ');
    expect(result).not.toContain('2024');
  });

  it('omits the year', () => {
    expect(formatDateShort('2024-07-04', 'en')).not.toContain('2024');
  });

  it('does not shift a date-only string to the previous day', () => {
    expect(formatDateShort('2024-01-01', 'en')).toBe('Jan 1');
  });

  it('accepts a Date object and a full local-time timestamp', () => {
    expect(formatDateShort(new Date(2024, 0, 15, 12), 'en')).toBe('Jan 15');
    expect(formatDateShort('2024-01-15T12:00:00', 'en')).toBe('Jan 15');
  });

  describe('empty and invalid input', () => {
    it.each([
      ['null', null],
      ['undefined', undefined],
      ['empty string', ''],
      ['whitespace-only string', '   '],
      ['unparseable string', 'not-a-date'],
      ['Invalid Date object', new Date('not-a-date')],
    ] as const)('returns an empty string for %s', (_label, input) => {
      expect(formatDateShort(input, 'en')).toBe('');
      expect(formatDateShort(input, 'uk')).toBe('');
    });
  });
});
