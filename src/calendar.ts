/**
 * Calendar arithmetic on plain day numbers (days since 1970-01-01, proleptic Gregorian).
 * Nothing in here knows about time zones, so nothing in here can be off by one because of them.
 */

/** Days since 1970-01-01. */
export type EpochDay = number;

export interface PlainDate {
  year: number;
  /** 1 to 12. */
  month: number;
  /** 1 to 31. */
  day: number;
}

/** Units that name a stretch of the calendar, such as "this month". */
export type PeriodUnit = 'week' | 'weekend' | 'month' | 'quarter' | 'year';

export interface WorkCalendar {
  /** Days of the week that are not workdays, 0 = Sunday. */
  weekend: ReadonlySet<number>;
  isHoliday: ((day: EpochDay) => boolean) | null;
}

export function mod(a: number, b: number): number {
  return ((a % b) + b) % b;
}

export function toEpochDay(year: number, month: number, day: number): EpochDay {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

export function fromEpochDay(epochDay: EpochDay): PlainDate {
  const z = epochDay + 719468;
  const era = Math.floor(z / 146097);
  const dayOfEra = z - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365,
  );
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const mp = Math.floor((5 * dayOfYear + 2) / 153);
  const month = mp < 10 ? mp + 3 : mp - 9;
  return {
    year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0),
    month,
    day: dayOfYear - Math.floor((153 * mp + 2) / 5) + 1,
  };
}

/** Results outside of the years 1 to 9999 are refused: they have no four-digit ISO form. */
export const MIN_DAY = toEpochDay(1, 1, 1);
export const MAX_DAY = toEpochDay(9999, 12, 31);

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

export function isValidDate(year: number, month: number, day: number): boolean {
  return year >= 1 && year <= 9999 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

/** 0 = Sunday. */
export function weekdayOf(day: EpochDay): number {
  return mod(day + 4, 7);
}

/** Adds months and keeps the day of the month, clamped to the length of the target month. */
export function addMonths(day: EpochDay, amount: number): EpochDay {
  const date = fromEpochDay(day);
  const months = date.year * 12 + date.month - 1 + amount;
  const year = Math.floor(months / 12);
  const month = mod(months, 12) + 1;
  return toEpochDay(year, month, Math.min(date.day, daysInMonth(year, month)));
}

/** First weekend day and length of the weekend, for calendars whose weekend is one block. */
function weekendBlock(weekend: ReadonlySet<number>): { first: number; length: number } {
  const first = [6, 5, 4, 0, 1, 2, 3].find((d) => weekend.has(d) && !weekend.has(mod(d - 1, 7))) ?? 6;
  let length = 0;
  while (length < 7 && weekend.has(mod(first + length, 7))) length++;
  return { first, length: Math.max(length, 1) };
}

export function startOf(unit: PeriodUnit, day: EpochDay, weekStart: number, weekend: ReadonlySet<number>): EpochDay {
  const { year, month } = fromEpochDay(day);
  switch (unit) {
    case 'week':
      return day - mod(weekdayOf(day) - weekStart, 7);
    case 'weekend': {
      // The weekend belongs to the workdays before it, whatever day the locale starts its weeks on.
      const { first, length } = weekendBlock(weekend);
      const firstWorkday = day - mod(weekdayOf(day) - (first + length), 7);
      return firstWorkday + 7 - length;
    }
    case 'month':
      return toEpochDay(year, month, 1);
    case 'quarter':
      return toEpochDay(year, month - ((month - 1) % 3), 1);
    case 'year':
      return toEpochDay(year, 1, 1);
  }
}

/** Last day of the period that contains `day`. */
export function endOf(unit: PeriodUnit, day: EpochDay, weekStart: number, weekend: ReadonlySet<number>): EpochDay {
  const start = startOf(unit, day, weekStart, weekend);
  switch (unit) {
    case 'week':
      return start + 6;
    case 'weekend':
      return start + weekendBlock(weekend).length - 1;
    case 'month':
      return addMonths(start, 1) - 1;
    case 'quarter':
      return addMonths(start, 3) - 1;
    case 'year':
      return addMonths(start, 12) - 1;
  }
}

export function shiftPeriod(unit: PeriodUnit, day: EpochDay, amount: number): EpochDay {
  switch (unit) {
    case 'week':
    case 'weekend':
      return day + amount * 7;
    case 'month':
      return addMonths(day, amount);
    case 'quarter':
      return addMonths(day, amount * 3);
    case 'year':
      return addMonths(day, amount * 12);
  }
}

/** Monday of an ISO 8601 week. */
export function isoWeekStart(year: number, week: number): EpochDay {
  const january4 = toEpochDay(year, 1, 4);
  return january4 - mod(weekdayOf(january4) - 1, 7) + (week - 1) * 7;
}

export function isoWeeksInYear(year: number): number {
  return (isoWeekStart(year + 1, 1) - isoWeekStart(year, 1)) / 7;
}

/** The ISO 8601 week-numbering year, which differs from the calendar year around January 1. */
export function isoWeekYear(day: EpochDay): number {
  return fromEpochDay(day - mod(weekdayOf(day) - 1, 7) + 3).year;
}

export function isWorkday(day: EpochDay, calendar: WorkCalendar): boolean {
  return !calendar.weekend.has(weekdayOf(day)) && !calendar.isHoliday?.(day);
}

/** Longest stretch of holidays that is searched for a workday. */
const MAX_HOLIDAY_RUN = 400;

function nextWorkday(day: EpochDay, step: 1 | -1, calendar: WorkCalendar): EpochDay | null {
  for (let i = 1; i <= MAX_HOLIDAY_RUN; i++) {
    if (isWorkday(day + step * i, calendar)) return day + step * i;
  }
  return null;
}

/** Counts workdays forwards or backwards. Returns null when there are none to be found. */
export function addWorkdays(day: EpochDay, amount: number, calendar: WorkCalendar): EpochDay | null {
  const step = amount < 0 ? -1 : 1;
  let current = day;
  for (let left = Math.abs(amount); left > 0; left--) {
    const next = nextWorkday(current, step, calendar);
    if (next === null) return null;
    current = next;
  }
  return current;
}

export type SnapDirection = 'nearest' | 'next' | 'previous';

/**
 * Moves a day that is not a workday to one that is. "nearest" prefers the shorter way, so Saturday becomes
 * Friday and Sunday becomes Monday; a tie goes to the later day.
 */
export function snapToWorkday(day: EpochDay, direction: SnapDirection, calendar: WorkCalendar): EpochDay | null {
  if (isWorkday(day, calendar)) return day;
  const next = direction === 'previous' ? null : nextWorkday(day, 1, calendar);
  const previous = direction === 'next' ? null : nextWorkday(day, -1, calendar);
  if (next === null || previous === null) return next ?? previous;
  return day - previous < next - day ? previous : next;
}

export function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

export function isoDate(day: EpochDay): string {
  const date = fromEpochDay(day);
  return `${pad(date.year, 4)}-${pad(date.month)}-${pad(date.day)}`;
}

/** Reads "2024-05-17"; returns null when the text is not an existing date in that form. */
export function parseIsoDate(text: string): EpochDay | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return isValidDate(year, month, day) ? toEpochDay(year, month, day) : null;
}
