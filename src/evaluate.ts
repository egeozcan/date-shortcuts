/** Resolves an expression against "now" and a calendar. */

import {
  MAX_DAY, MIN_DAY, addMonths, addWorkdays, daysInMonth, endOf, fromEpochDay, isValidDate, isWorkday, isoDate,
  isoWeekStart, isoWeekYear, isoWeeksInYear, mod, shiftPeriod, snapToWorkday, startOf, toEpochDay, weekdayOf,
  type EpochDay, type SnapDirection, type WorkCalendar,
} from './calendar';
import type { DateShortcutErrorCode } from './errors';
import type { Container, Expression, Operation } from './grammar';
import { toInstant, toWallClock } from './zone';

/** Which date is meant when the input leaves it open, such as "Friday", "3/15" or "15". */
export type Prefer = 'future' | 'past' | 'nearest' | 'current';

export type Precision = 'minute' | 'day' | Container;

export interface Context {
  /** Now, rounded down to the minute. */
  now: number;
  today: EpochDay;
  nowSeconds: number;
  timeZone: string;
  weekStart: number;
  calendar: WorkCalendar;
  snap: SnapDirection;
  prefer: Prefer;
  /** Seconds since midnight, or null. */
  defaultTime: number | null;
  endOfDay: number;
  /** The other half of a range: open dates are looked for from there instead of from today. */
  anchor?: Point;
}

export interface Point {
  day: EpochDay;
  /** Seconds since midnight, or null when only a date is known. */
  seconds: number | null;
  instant: number;
}

export interface Evaluation {
  start: Point;
  /** Last day (or moment) of the period. The same as `start` for a single date. */
  end: Point;
  precision: Precision;
  /** The input can only be read as a range: "last 7 days". */
  isSpan: boolean;
}

/** Thrown for a reading that names something that does not exist. The engine turns it into an error with a position. */
export class EvaluationError extends Error {
  constructor(
    readonly code: DateShortcutErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const MAX_WORKDAYS = 20_000;
const MAX_AMOUNT = 10_000_000;

interface Base {
  day: EpochDay;
  /** Unit of the base if it names a period. */
  unit: Container | null;
  /** Last day, for spans. */
  end?: EpochDay;
  /** Exact bounds, for spans of hours and minutes. */
  exact?: { start: number; end: number };
}

const SIGNATURE: readonly [keyof Expression, string][] = [
  ['weekday', 'w'], ['day', 'd'], ['month', 'm'], ['week', 'k'], ['quarter', 'q'], ['year', 'y'], ['period', 'p'],
  ['relativeDay', 'o'], ['now', 'n'], ['instant', 'i'], ['span', 's'], ['toDate', 't'],
];

/** Returns null when the fields do not add up to a date, so the next reading gets its chance. */
export function evaluate(e: Expression, context: Context): Evaluation | null {
  const { today, anchor } = context;
  // Numbered weeks are ISO weeks, which start on Monday everywhere.
  if (e.week !== undefined) context = { ...context, weekStart: 1 };
  const signature = SIGNATURE.filter(([key]) => e[key] !== undefined).map(([, letter]) => letter).join('');

  if (e.period?.bare && e.day === undefined && !e.operations.some(refersToPeriod)) return null;

  if (e.instant !== undefined) return evaluateInstant(e, context);

  const base = signature === '' ? { day: anchor?.day ?? today, unit: null } : resolveBase(e, signature, context);
  if (!base) return null;
  if (e.count === (base.unit === null ? 'required' : 'forbidden')) return null;
  checkRange(base.day);
  if (base.end !== undefined) checkRange(base.end);

  if (base.exact) {
    if (e.operations.length > 0 || e.deferred.length > 0 || e.time || e.endOfDay) return null;
    const start = pointAt(base.exact.start, context);
    return { start, end: pointAt(base.exact.end, context), precision: 'minute', isSpan: true };
  }

  const explicitTime = timeOf(e, context);
  if (e.now && explicitTime !== null) return null;
  const operations = [...e.operations, ...e.deferred];
  if (operations.length === 0 && explicitTime === null && base.unit === null && base.end !== undefined) {
    return {
      start: pointOn(base.day, null, context),
      end: pointOn(base.end, null, context),
      precision: 'day',
      isSpan: true,
    };
  }
  if (base.end !== undefined) return null;

  let day = base.day;
  let unit = base.unit;
  let elapsed = 0;
  let snapped = false;
  for (const operation of operations) {
    const result = operate(operation, day, unit, context);
    if (result === null) return null;
    if (typeof result === 'object') {
      elapsed += result.elapsed;
    } else {
      day = result;
      checkRange(day);
    }
    if (operation.type === 'snap') snapped = true;
    unit = null;
  }

  if (elapsed !== 0) {
    // Hours count from the current time, unless the input says from when: "tomorrow +2h" is at 2:00.
    const relative = signature === '' || signature === 'n' || e.relativeDay === 0;
    const fromNow = relative && explicitTime === null && operations.every(({ type }) => type === 'shift' || type === 'snap');
    const origin = anchor ?? { day: today, seconds: context.nowSeconds, instant: context.now };
    const from =
      fromNow && day === origin.day
        ? origin.instant
        : toInstant({ day, seconds: explicitTime ?? (fromNow ? (origin.seconds ?? 0) : 0) }, context.timeZone);
    let point = pointAt(from + elapsed * 1000, context);
    if (snapped) point = pointOn(snap(point.day, context), point.seconds, context);
    return { start: point, end: point, precision: 'minute', isSpan: false };
  }

  if (e.now) {
    const point = day === today ? pointAt(context.now, context) : pointOn(day, context.nowSeconds, context);
    return { start: point, end: point, precision: 'minute', isSpan: false };
  }

  const seconds = explicitTime ?? context.defaultTime;
  const start = pointOn(day, seconds, context);
  if (unit !== null && explicitTime === null) {
    const last = endOf(unit, day, context.weekStart, context.calendar.weekend);
    checkRange(last);
    return { start, end: pointOn(last, seconds, context), precision: unit, isSpan: false };
  }
  return { start, end: start, precision: explicitTime === null ? 'day' : 'minute', isSpan: false };
}

function refersToPeriod(operation: Operation): boolean {
  return operation.type === 'nth' || (operation.type === 'edge' && operation.unit === undefined);
}

function evaluateInstant(e: Expression, context: Context): Evaluation | null {
  if (Number.isNaN(e.instant!)) throw new EvaluationError('invalid_time', 'This time does not exist.');
  if (e.operations.length > 0 || e.deferred.length > 0) return null;
  const point = pointAt(e.instant!, context);
  return { start: point, end: point, precision: 'minute', isSpan: false };
}

function pointAt(instant: number, context: Context): Point {
  if (!Number.isFinite(instant) || Math.abs(instant) > 8.64e15) throw outOfRange();
  const { day, seconds } = toWallClock(instant, context.timeZone);
  checkRange(day);
  return { day, seconds, instant };
}

/** A point given by the wall clock. A time that daylight saving skips comes back as the time clocks really show. */
export function pointOn(day: EpochDay, seconds: number | null, context: Context): Point {
  const instant = toInstant({ day, seconds: seconds ?? 0 }, context.timeZone);
  if (seconds === null) return { day, seconds, instant };
  return { ...toWallClock(instant, context.timeZone), instant };
}

function timeOf(e: Expression, context: Context): number | null {
  if (e.endOfDay) return context.endOfDay;
  if (!e.time) return null;
  const { hour, minute, second } = e.time;
  if (!(hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59)) {
    throw new EvaluationError('invalid_time', 'This time does not exist.');
  }
  // Without am or pm, "at 5" is in the afternoon and "at 9" in the morning.
  const isAfternoon = e.time.style === 'open' && hour <= 6;
  return (isAfternoon ? hour + 12 : hour) * 3600 + minute * 60 + second;
}

function outOfRange(): EvaluationError {
  return new EvaluationError('out_of_range', 'This is too far away: only the years 1 to 9999 are supported.');
}

function checkRange(day: EpochDay): void {
  if (!(day >= MIN_DAY && day <= MAX_DAY)) throw outOfRange();
}

/** Returns the new day, the seconds to add to the clock, or null if the operation makes no sense here. */
function operate(
  operation: Operation,
  day: EpochDay,
  unit: Container | null,
  context: Context,
): EpochDay | { elapsed: number } | null {
  const { weekStart, calendar } = context;
  switch (operation.type) {
    case 'snap':
      return snap(day, context);
    case 'edge': {
      const period = operation.unit ?? unit;
      if (period === null) return null;
      return operation.edge === 'start'
        ? startOf(period, day, weekStart, calendar.weekend)
        : endOf(period, day, weekStart, calendar.weekend);
    }
    case 'nth':
      return nth(operation.n, operation.of, day, unit ?? 'month', context);
    case 'shift':
      return shift(operation.unit, operation.amount, day, context);
  }
}

function snap(day: EpochDay, context: Context): EpochDay {
  const result = snapToWorkday(day, context.snap, context.calendar);
  if (result === null) throw new EvaluationError('out_of_range', 'There is no workday near this date.');
  return result;
}

function shift(
  unit: Extract<Operation, { type: 'shift' }>['unit'],
  amount: number,
  day: EpochDay,
  context: Context,
): EpochDay | { elapsed: number } | null {
  if (!(Math.abs(amount) <= MAX_AMOUNT)) throw outOfRange();
  switch (unit) {
    case 'minute':
      return { elapsed: Math.round(amount * 60) };
    case 'hour':
      return { elapsed: Math.round(amount * 3600) };
    case 'year':
      // Half a year is six months, but a third of one is nothing to count with.
      return Number.isInteger(amount * 12) ? addMonths(day, amount * 12) : null;
  }
  if (!Number.isInteger(amount)) return null;
  if (unit === 'day') return day + amount;
  if (unit === 'workday') {
    if (Math.abs(amount) > MAX_WORKDAYS) throw outOfRange();
    const result = addWorkdays(day, amount, context.calendar);
    if (result === null) throw new EvaluationError('out_of_range', 'There are not that many workdays.');
    return result;
  }
  return shiftPeriod(unit, day, amount);
}

function nth(n: number, of: number | 'workday' | 'day', day: EpochDay, unit: Container, context: Context): EpochDay {
  const { weekStart, calendar } = context;
  const first = startOf(unit, day, weekStart, calendar.weekend);
  const last = endOf(unit, day, weekStart, calendar.weekend);
  const step = n < 0 ? -1 : 1;
  let left = Math.abs(n);
  for (let current = n < 0 ? last : first; left > 0 && current >= first && current <= last; current += step) {
    const counts = of === 'day' || (of === 'workday' ? isWorkday(current, calendar) : weekdayOf(current) === of);
    if (counts && --left === 0) return current;
  }
  throw new EvaluationError('invalid_date', `There are not that many from ${isoDate(first)} to ${isoDate(last)}.`);
}

/**
 * Picks one of several candidates, which are sorted. `reference` itself counts as future and as past.
 */
function pick(candidates: readonly EpochDay[], reference: EpochDay, prefer: Prefer): EpochDay | undefined {
  if (prefer === 'future') return candidates.find((day) => day >= reference) ?? candidates.at(-1);
  if (prefer === 'past') return candidates.filter((day) => day <= reference).at(-1) ?? candidates[0];
  let best: EpochDay | undefined;
  for (const day of candidates) {
    if (best === undefined || Math.abs(day - reference) <= Math.abs(best - reference)) best = day;
  }
  return best;
}

/** Two-digit years are the closest ones: 50 years back to 49 ahead, or never ahead if the past is preferred. */
function expandYear(year: number, context: Context): number {
  const first = fromEpochDay(context.today).year - (context.prefer === 'past' ? 99 : 50);
  return first + mod(year - first, 100);
}

function existing(year: number, month: number, day: number): EpochDay {
  if (!isValidDate(year, month, day)) {
    const reason = month < 1 || month > 12 ? `There is no month ${month}.` : 'This date does not exist.';
    throw new EvaluationError('invalid_date', reason);
  }
  return toEpochDay(year, month, day);
}

function resolveBase(e: Expression, signature: string, context: Context): Base | null {
  const { today, weekStart, calendar, anchor } = context;
  const reference = anchor?.day ?? today;
  const { prefer } = context;
  const { weekend } = calendar;
  const thisYear = fromEpochDay(today).year;
  const ofYear = e.period?.unit === 'year' ? thisYear + e.period.offset : undefined;
  const year = e.year === undefined ? ofYear : e.twoDigitYear ? expandYear(e.year, context) : e.year;

  switch (signature) {
    case 'o':
      return { day: today + e.relativeDay!, unit: null };
    case 'n':
      return { day: today, unit: null };

    case 'w': {
      const weekday = e.weekday!;
      const relative = e.weekdayRelative;
      if (relative === -1) return { day: today - 1 - mod(weekdayOf(today - 1) - weekday, 7), unit: null };
      if (relative !== undefined || prefer === 'current') {
        const start = startOf('week', relative === undefined ? reference : today, weekStart, weekend);
        return { day: start + mod(weekday - weekStart, 7) + 7 * (relative ?? 0), unit: null };
      }
      const next = reference + mod(weekday - weekdayOf(reference), 7);
      return { day: pick([next - 7, next], reference, prefer)!, unit: null };
    }
    case 'wp': {
      if (e.period!.unit !== 'week' || e.period!.bare) return null;
      const start = startOf('week', today, weekStart, weekend) + 7 * e.period!.offset;
      return { day: start + mod(e.weekday! - weekStart, 7), unit: null };
    }

    case 'k':
    case 'ky':
    case 'kp':
    case 'wk':
    case 'wky':
    case 'wkp': {
      if (e.period && ofYear === undefined) return null;
      const inYear = year ?? isoWeekYear(reference);
      if (e.week! < 1 || e.week! > isoWeeksInYear(inYear)) {
        throw new EvaluationError('invalid_date', `${inYear} has no week ${e.week}.`);
      }
      const monday = isoWeekStart(inYear, e.week!);
      return e.weekday === undefined
        ? { day: monday, unit: 'week' }
        : { day: monday + mod(e.weekday - 1, 7), unit: null };
    }

    case 'q':
    case 'qy':
    case 'qp': {
      if (e.period && ofYear === undefined) return null;
      if (e.quarter! < 1 || e.quarter! > 4) {
        throw new EvaluationError('invalid_date', `There is no quarter ${e.quarter}.`);
      }
      return { day: toEpochDay(year ?? fromEpochDay(reference).year, e.quarter! * 3 - 2, 1), unit: 'quarter' };
    }

    case 'y':
      return { day: toEpochDay(year!, 1, 1), unit: 'year' };

    case 'm':
    case 'my':
    case 'mp': {
      if (e.period && ofYear === undefined) return null;
      const month = e.month!;
      if (year !== undefined) return { day: existing(year, month, 1), unit: 'month' };
      existing(2000, month, 1);
      const thisMonth = startOf('month', e.monthRelative === undefined ? reference : today, weekStart, weekend);
      const inYear = fromEpochDay(thisMonth).year;
      const candidates = [-1, 0, 1].map((offset) => toEpochDay(inYear + offset, month, 1));
      if (e.monthRelative === 0) return { day: candidates[1]!, unit: 'month' };
      if (e.monthRelative === 1) return { day: candidates.find((day) => day > thisMonth)!, unit: 'month' };
      if (e.monthRelative === -1) return { day: candidates.filter((day) => day < thisMonth).at(-1)!, unit: 'month' };
      return { day: prefer === 'current' ? candidates[1]! : pick(candidates, thisMonth, prefer)!, unit: 'month' };
    }

    case 'd':
    case 'wd':
    case 'dy':
    case 'dp': {
      const { year: refYear, month: refMonth } = fromEpochDay(e.period ? today : reference);
      const dayOfMonth = e.day!;
      if (dayOfMonth < 1 || dayOfMonth > 31) throw new EvaluationError('invalid_date', 'This date does not exist.');
      if (e.period) {
        if (e.period.unit !== 'month') return null;
        const first = addMonths(toEpochDay(refYear, refMonth, 1), e.period.offset);
        const month = fromEpochDay(first);
        return { day: existing(month.year, month.month, dayOfMonth), unit: null };
      }
      if (e.year !== undefined) {
        // The end of "May 13 - 17, 2024".
        return anchor ? { day: existing(year!, refMonth, dayOfMonth), unit: null } : null;
      }
      if (prefer === 'current' && e.weekday === undefined) {
        return { day: existing(refYear, refMonth, dayOfMonth), unit: null };
      }
      // "31" is the next month that has one, and "Fri 13" the next Friday the 13th.
      const reach = e.weekday === undefined ? 2 : 48;
      const candidates: EpochDay[] = [];
      for (let offset = -reach; offset <= reach; offset++) {
        const first = addMonths(toEpochDay(refYear, refMonth, 1), offset);
        const month = fromEpochDay(first);
        const day = first + dayOfMonth - 1;
        if (dayOfMonth > daysInMonth(month.year, month.month)) continue;
        if (e.weekday === undefined || weekdayOf(day) === e.weekday) candidates.push(day);
      }
      const day = pick(candidates, reference, prefer);
      return day === undefined ? null : { day, unit: null };
    }

    case 'dm':
    case 'dmy':
    case 'dmp':
    case 'wdm':
    case 'wdmy':
    case 'wdmp': {
      if (e.period && ofYear === undefined) return null;
      const { day: dayOfMonth, month, weekday } = e as Required<Expression>;
      const refYear = fromEpochDay(reference).year;
      if (year !== undefined || (prefer === 'current' && weekday === undefined)) {
        const day = existing(year ?? refYear, month, dayOfMonth);
        if (weekday !== undefined && weekdayOf(day) !== weekday) {
          throw new EvaluationError('weekday_mismatch', `${isoDate(day)} falls on another day of the week.`);
        }
        return { day, unit: null };
      }
      existing(2000, month, dayOfMonth);
      const candidates: EpochDay[] = [];
      // February 29 can be eight years away. A weekday picks the year, but only one close by: further away, it
      // is more likely to be a mistake.
      const reach = weekday === undefined ? 8 : 1;
      for (let y = refYear - reach; y <= refYear + reach; y++) {
        if (!isValidDate(y, month, dayOfMonth)) continue;
        const day = toEpochDay(y, month, dayOfMonth);
        if (weekday === undefined || weekdayOf(day) === weekday) candidates.push(day);
      }
      const day = pick(candidates, reference, weekday === undefined ? prefer : 'nearest');
      if (day === undefined) throw new EvaluationError('weekday_mismatch', 'This date falls on another day of the week.');
      return { day, unit: null };
    }

    case 'p': {
      const { unit, offset } = e.period!;
      return { day: shiftPeriod(unit, startOf(unit, today, weekStart, weekend), offset), unit };
    }

    case 't':
      return { day: startOf(e.toDate!, today, weekStart, weekend), unit: null, end: today };

    case 's':
      return resolveSpan(e.span!, context);

    default:
      return null;
  }
}

/** "last 7 days" are seven days with today as the last one, "next 7 days" start today. */
function resolveSpan({ unit, amount }: NonNullable<Expression['span']>, context: Context): Base | null {
  const { today, now, calendar } = context;
  if (amount === 0) return null;
  if (!(Math.abs(amount) <= MAX_AMOUNT)) throw outOfRange();
  const past = amount < 0;
  if (unit === 'minute' || unit === 'hour') {
    const other = now + amount * (unit === 'hour' ? 3_600_000 : 60_000);
    return { day: today, unit: null, exact: { start: Math.min(now, other), end: Math.max(now, other) } };
  }
  if (unit === 'workday') {
    // Counts today only if it is a workday.
    const from = isWorkday(today, calendar) ? amount - Math.sign(amount) : amount;
    const other = shift('workday', from, today, context) as EpochDay;
    return past ? { day: other, unit: null, end: today } : { day: today, unit: null, end: other };
  }
  const other = (shift(unit, amount, today, context) as EpochDay) + (past ? 1 : -1);
  return past ? { day: other, unit: null, end: today } : { day: today, unit: null, end: other };
}
