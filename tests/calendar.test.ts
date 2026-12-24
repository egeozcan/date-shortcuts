import { describe, expect, it } from 'vitest';
import {
  MAX_DAY, MIN_DAY, addMonths, addWorkdays, daysInMonth, endOf, fromEpochDay, isoDate, isoWeekStart, isoWeekYear,
  isoWeeksInYear, isValidDate, parseIsoDate, snapToWorkday, startOf, toEpochDay, weekdayOf, type WorkCalendar,
} from '../src/calendar';
import { random } from './helpers';

const DAY = 86_400_000;
const WEEKEND = new Set([6, 0]);
const plain: WorkCalendar = { weekend: WEEKEND, isHoliday: null };

/** Midnight UTC, also for the years 1 to 99, which Date.UTC moves to the 20th century. */
function utc(year: number, month: number, day: number): number {
  return new Date(0).setUTCFullYear(year, month - 1, day);
}

describe('epoch days', () => {
  it('agree with Date on every day of the supported years', () => {
    expect(isoDate(MIN_DAY)).toBe('0001-01-01');
    expect(isoDate(MAX_DAY)).toBe('9999-12-31');
    let mismatches = 0;
    for (let day = MIN_DAY; day <= MAX_DAY; day++) {
      const date = new Date(day * DAY);
      const { year, month, day: ofMonth } = fromEpochDay(day);
      if (
        year !== date.getUTCFullYear() || month !== date.getUTCMonth() + 1 || ofMonth !== date.getUTCDate() ||
        weekdayOf(day) !== date.getUTCDay() || toEpochDay(year, month, ofMonth) !== day
      ) mismatches++;
    }
    expect(mismatches).toBe(0);
  });

  it('are written and read as ISO dates', () => {
    expect(isoDate(toEpochDay(33, 4, 3))).toBe('0033-04-03');
    expect(parseIsoDate('0033-04-03')).toBe(toEpochDay(33, 4, 3));
    for (const wrong of ['2024-02-30', '2024-13-01', '2024-1-1', '24-01-01', '0000-01-01', '', '2024-01-01T00:00']) {
      expect(parseIsoDate(wrong)).toBeNull();
    }
  });
});

describe('months', () => {
  it('have the right number of days', () => {
    for (const year of [1900, 2000, 2023, 2024]) {
      for (let month = 1; month <= 12; month++) {
        expect(daysInMonth(year, month)).toBe(new Date(Date.UTC(year, month, 0)).getUTCDate());
      }
    }
    expect(isValidDate(2024, 2, 29)).toBe(true);
    expect(isValidDate(2023, 2, 29)).toBe(false);
    expect(isValidDate(2024, 0, 1)).toBe(false);
  });

  it('are added without leaving the target month', () => {
    const { integer } = random(1);
    for (let i = 0; i < 2000; i++) {
      const [year, month, day] = [integer(1000, 3000), integer(1, 12), integer(1, 28)];
      const amount = integer(-500, 500);
      expect(addMonths(toEpochDay(year, month, day), amount)).toBe(utc(year, month + amount, day) / DAY);
    }
    expect(isoDate(addMonths(toEpochDay(2024, 1, 31), 1))).toBe('2024-02-29');
    expect(isoDate(addMonths(toEpochDay(2024, 1, 31), -2))).toBe('2023-11-30');
  });
});

describe('periods', () => {
  it('contain the day they were asked for and start where the one before ended', () => {
    const { integer, pick } = random(2);
    for (let i = 0; i < 2000; i++) {
      const day = integer(-200_000, 200_000);
      const unit = pick(['week', 'month', 'quarter', 'year'] as const);
      const weekStart = integer(0, 6);
      const start = startOf(unit, day, weekStart, WEEKEND);
      const end = endOf(unit, day, weekStart, WEEKEND);
      expect(start).toBeLessThanOrEqual(day);
      expect(end).toBeGreaterThanOrEqual(day);
      expect(endOf(unit, start - 1, weekStart, WEEKEND)).toBe(start - 1);
      if (unit === 'week') expect([weekdayOf(start), end - start]).toEqual([weekStart, 6]);
    }
  });
});

describe('ISO weeks', () => {
  it.each([
    [2020, 53, '2020-12-28'], [2021, 1, '2021-01-04'], [2024, 1, '2024-01-01'], [2025, 1, '2024-12-30'],
    [2026, 53, '2026-12-28'], [2027, 1, '2027-01-04'],
  ])('%i-W%i starts on %s', (year, week, expected) => {
    expect(isoDate(isoWeekStart(year, week))).toBe(expected);
    expect(isoWeekYear(isoWeekStart(year, week))).toBe(year);
  });

  it('number 53 in long years only', () => {
    const long = [];
    for (let year = 2000; year <= 2040; year++) if (isoWeeksInYear(year) === 53) long.push(year);
    expect(long).toEqual([2004, 2009, 2015, 2020, 2026, 2032, 2037]);
  });
});

describe('workdays', () => {
  const friday = toEpochDay(2024, 5, 17);

  it('are counted one by one', () => {
    const { integer } = random(3);
    const holidays = new Set(Array.from({ length: 200 }, () => friday + integer(-600, 600)));
    const calendar: WorkCalendar = { weekend: WEEKEND, isHoliday: (day) => holidays.has(day) };
    for (let i = 0; i < 300; i++) {
      const start = friday + integer(-300, 300);
      const amount = integer(-100, 100);
      let expected = start;
      for (let left = Math.abs(amount); left > 0; ) {
        expected += Math.sign(amount);
        if (!WEEKEND.has(weekdayOf(expected)) && !holidays.has(expected)) left--;
      }
      expect(addWorkdays(start, amount, calendar)).toBe(expected);
      expect(addWorkdays(start, amount, { weekend: new Set(), isHoliday: null })).toBe(start + amount);
    }
  });

  it('give up instead of searching forever', () => {
    const never: WorkCalendar = { weekend: WEEKEND, isHoliday: () => true };
    expect(addWorkdays(friday, 1, never)).toBeNull();
    expect(snapToWorkday(friday, 'next', never)).toBeNull();
  });

  it('attract dates in the direction that was asked for', () => {
    const [saturday, sunday] = [friday + 1, friday + 2];
    expect(snapToWorkday(friday, 'nearest', plain)).toBe(friday);
    expect(snapToWorkday(saturday, 'nearest', plain)).toBe(friday);
    expect(snapToWorkday(sunday, 'nearest', plain)).toBe(friday + 3);
    expect(snapToWorkday(saturday, 'next', plain)).toBe(friday + 3);
    expect(snapToWorkday(sunday, 'previous', plain)).toBe(friday);
  });
});
