/** Resolves an expression against "now" and a calendar. */

import {
  MAX_DAY, MIN_DAY, addMonths, addWorkdays, daysInMonth, endOf, fromEpochDay, isValidDate, isWorkday, isoDate,
  isoWeekStart, isoWeekYear, isoWeeksInYear, mod, shiftPeriod, snapToWorkday, startOf, toEpochDay, weekdayOf,
  type EpochDay, type SnapDirection, type WorkCalendar,
} from './calendar';
import type { DateShortcutErrorCode } from './errors';
import type { Container, Expression, Operation } from './grammar';
import type { Unit } from './locale';
import type { Relative } from './vocabulary';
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
  /** Accepts "Fri, May 25" where that is another day of the week. */
  ignoresWeekday?: boolean;
  /** What began before today is out of reach: on May 15, "10th - 20th" is about June. */
  isAhead?: boolean;
  /** Amounts still count from today: "-7d .. +7d". */
  countsFromToday?: boolean;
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
  /** "2 weeks from Monday on" are two weeks as a range, and as a date the day on which they are over. */
  after?: Point;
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
const DAY_SECONDS = 86_400;
/** How far away the day in "Fri 17" may be if the 17 can be an hour as well. */
export const NEAR_DAYS = 35;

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
  const result = evaluateFrom(e, context);
  if (!result || !canHaveBegun(e) || (context.prefer !== 'future' && !(context.prefer === 'past' && e.weekOf))) return result;
  // On May 15, "week of May 13" and "30 days starting May 1" are not over yet, although May 13 and May 1 are. "3 weeks
  // after May 1" is even still to come.
  const reference = context.anchor?.day ?? context.today;
  const isFuture = context.prefer === 'future';
  try {
    const other = evaluateFrom(e, { ...context, prefer: isFuture ? 'past' : 'future' });
    if (other && (isFuture ? result.start.day > reference && other.end.day >= reference && (e.weekOf || hasJustBeen(e, context)) : other.start.day <= reference)) return other;
  } catch (error) {
    if (!(error instanceof EvaluationError)) throw error;
  }
  return result;
}

/**
 * True on May 15 for the May 1 in "30 days starting May 1" and the January 1 in "6 months from January 1", but not for the
 * July 1 in "a year from July 1", although the year after last July 1 is not over yet.
 */
function hasJustBeen(e: Expression, context: Context): boolean {
  const { time, lasting, ...date } = e;
  const reference = context.anchor?.day ?? context.today;
  const [last, next] = (['past', 'future'] as const).map((prefer) => evaluateFrom({ ...date, operations: [], deferred: [] }, { ...context, prefer }));
  if (!last || !next) return false;
  const days = reference - last.start.day;
  const isSameYear = fromEpochDay(last.start.day).year === fromEpochDay(reference).year;
  return days <= next.start.day - reference && (isSameYear || days <= 90);
}

/** True for a date that comes every year or month, with something that reaches into the time after it. */
function canHaveBegun(e: Expression): boolean {
  if (e.year !== undefined || e.period || e.yearly !== undefined || e.weekday !== undefined) return false;
  if (e.day === undefined && e.month === undefined && e.quarter === undefined && e.week === undefined) return false;
  const isLater = [...e.operations, ...e.deferred].some((operation) => operation.type === 'shift' && operation.amount > 0);
  return e.weekOf === true || e.lasting !== undefined || isLater;
}

/**
 * "Monday 2 weeks ago", "Friday in 3 months" and "March 2 years ago" are about that time, and not that long before or
 * after the next Monday, Friday or March. Only "Monday in 2 weeks" counts from the next one.
 */
function fromToday(e: Expression, { today }: Context): Expression {
  const [first, ...others] = e.operations;
  if (!e.isFromToday || first?.type !== 'shift' || others.length + e.deferred.length > 0 || !Number.isInteger(first.amount)) return e;
  if (e.year !== undefined || e.period || e.yearly !== undefined || e.week !== undefined || e.relativeDay !== undefined || e.now) return e;
  const { unit, amount } = first;
  const plain: Expression = { ...e, operations: [] };
  const { year, month } = fromEpochDay(today);
  if (isUnitOf(unit)) checkRange(shiftPeriod(unit, today, amount));
  if (e.weekday !== undefined && e.day === undefined && e.month === undefined) {
    // "Friday in 10 days" is a Friday, too.
    const isAbout = unit === 'month' || unit === 'year' || (unit === 'week' && amount < 0) || (unit === 'day' && amount % 7 !== 0);
    if (e.weekdayRelative !== undefined || !isAbout) return e;
    const target = unit === 'day' ? today + amount : shiftPeriod(unit, today, amount);
    const { weekday, ...rest } = plain;
    // The closest one, which is at most three days away, but never on the wrong side of today.
    const days = target + mod(weekday! - weekdayOf(target) + 3, 7) - 3 - today;
    return { ...rest, relativeDay: days * Math.sign(amount) > 0 ? days : days + 7 * Math.sign(amount) };
  }
  if (e.month !== undefined || e.quarter !== undefined) return unit === 'year' ? { ...plain, year: year + amount } : e;
  if (e.day !== undefined && e.weekday === undefined && (unit === 'month' || unit === 'year')) {
    const target = fromEpochDay(shiftPeriod(unit, toEpochDay(year, month, 1), amount));
    return { ...plain, year: target.year, month: target.month };
  }
  return e;
}

function evaluateFrom(e: Expression, context: Context): Evaluation | null {
  const { today } = context;
  e = fromToday(e, context);
  if (e.now || (e.time && !e.time.part)) {
    // "30m before 5pm" and "9am for 30m" are half an hour.
    const inMinutes = (operation: Operation): Operation =>
      operation.type === 'shift' && operation.isShort ? { type: 'shift', unit: 'minute', amount: operation.amount } : operation;
    e = { ...e, deferred: e.deferred.map(inMinutes), ...(e.lasting && { lasting: e.lasting.map(inMinutes) }) };
  }
  if (context.ignoresWeekday && ((e.day !== undefined && e.month !== undefined) || e.relativeDay !== undefined)) {
    const { weekday, weekdayRelative, ...date } = e;
    e = date;
  }
  // Numbered weeks are ISO weeks, which start on Monday everywhere.
  if (e.week !== undefined) context = { ...context, weekStart: 1 };
  const signature = SIGNATURE.filter(([key]) => e[key] !== undefined).map(([, letter]) => letter).join('');

  // "month" alone says nothing, but "15th of the month" and "first of the year" do.
  // "first week of the year" is week 1, like "first week of 2025".
  const isNamed = (e.day !== undefined && e.month === undefined) || (e.period?.unit === 'year' && (e.week !== undefined || e.quarter !== undefined));
  if (e.period?.bare && !isNamed && !e.slice && !e.half && !e.operations.some(refersToPeriod)) return null;

  if (e.isElapsed && (e.time?.part || (!e.time && signature !== '' && signature !== 'n'))) return null;
  if (!e.time && signature !== '' && signature !== 'n') {
    if (e.isFromToday && e.operations.some((operation) => operation.type === 'shift' && (operation.unit === 'hour' || operation.unit === 'minute'))) {
      // "today in 2 hours" counts from now, and "tomorrow in 2 hours" says nothing.
      const { relativeDay, ...others } = e;
      return signature === 'o' && relativeDay === 0 ? evaluateFrom(others, context) : null;
    }
  }
  if (e.instant !== undefined) return evaluateInstant(e, context);

  // "June 1 - +2w" counts from June 1, but "June 1 - 2 days ago" from today.
  const isFromToday =
    e.isFromToday || context.countsFromToday || [...e.operations, ...e.deferred].some((operation) => operation.type === 'shift' && operation.amount < 0);
  const anchor = signature === '' && isFromToday ? undefined : context.anchor;
  const base = signature === '' ? { day: anchor?.day ?? today, unit: null } : resolveBase(e, signature, context);
  if (!base) return null;
  if (e.count === (base.unit === null ? 'required' : 'forbidden')) return null;
  checkRange(base.day);
  if (base.end !== undefined) checkRange(base.end);

  // "first Monday of June 5" leaves something over, and "first Monday of next Friday" says nothing.
  const isDay = (e.day !== undefined && e.month !== undefined) || e.weekday !== undefined || e.now;
  if (isDay && e.operations.some(({ type }) => type === 'nth')) return null;

  if (e.half) {
    const isWhole = e.operations.length + e.deferred.length === 0 && !e.time && !e.endOfDay && !e.slice && !e.weekOf && !e.lasting;
    if (e.half.relative !== undefined && signature === '') return isWhole ? evaluateNearHalf(e.half.unit, e.half.relative, base.day, context) : null;
    if (e.half.relative !== undefined && e.half.relative !== -1) return null;
    const unit = signature === '' ? e.half.unit : base.unit;
    if (!isWhole || !unit || unit === 'weekend' || base.exact || (e.half.unit && e.half.unit !== unit)) return null;
    const half = evaluateHalf(e.half.isFirst, unit, base.day, context);
    // In May, "H2" is that of last year where the past is preferred, just like "Q3".
    if (signature !== '' || e.period || context.prefer === 'current') return half;
    const isPassed = context.prefer === 'future' && half.end.day < base.day;
    const isAhead = context.prefer === 'past' && half.start.day > base.day;
    const other = shiftPeriod(unit, base.day, isPassed ? 1 : isAhead ? -1 : 0);
    return isPassed || isAhead ? evaluateHalf(e.half.isFirst, unit, other, context) : half;
  }
  if (e.slice || e.weekOf || e.lasting) {
    if ((signature === '' && !(e.lasting && e.time)) || e.operations.length + e.deferred.length > 0 || base.end !== undefined || base.exact) return null;
    if (e.lasting && (e.time || e.now) && !e.slice) return evaluateLastingFrom(e, base, context);
    if (e.time || e.endOfDay) return null;
    if (e.lasting) return e.slice ? null : evaluateLasting(e.lasting, e.isPeriod === true, base, context);
    return e.slice ? evaluateSlice(e.slice, base, context) : evaluateWeekOf(base, context);
  }

  if (base.exact) {
    if (e.operations.length > 0 || e.deferred.length > 0 || e.time || e.endOfDay) return null;
    const start = pointAt(base.exact.start, context);
    return { start, end: pointAt(base.exact.end, context), precision: 'minute', isSpan: true };
  }

  let explicitTime = timeOf(e, context);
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
  for (const [i, operation] of operations.entries()) {
    if (operation.type === 'shift' && operation.unit === 'weekend') {
      // "in 2 weekends" is the second one from now.
      const { amount } = operation;
      if (operations.length > 1 || !Number.isInteger(amount) || amount === 0 || explicitTime !== null) return null;
      day = nextWeekend(amount < 0 ? -1 : 1, day, unit, context) + 7 * (amount - Math.sign(amount));
      checkRange(day);
      unit = 'weekend';
      break;
    }
    if (operation.type === 'weekend' || (operation.type === 'nth' && operation.of === 'weekend')) {
      if (operations.length > 1) return null;
      day = operation.type === 'nth' ? nthWeekend(operation.n, day, unit ?? 'month', context) : nextWeekend(operation.direction, day, unit, context);
      unit = 'weekend';
      break;
    }
    if (operation.type === 'nth' && typeof operation.of === 'number' && operation.n > 0 && signature === '' && operations.length === 1 && context.prefer === 'future') {
      // On May 15, "first Friday" is that of June.
      const own = operate(operation, day, unit, context) as EpochDay;
      if (own < day) day = addMonths(startOf('month', day, context.weekStart, context.calendar.weekend), 1);
    }
    const isLonger = operation.type === 'shift' && unit !== null && isUnitOf(operation.unit) && LENGTHS[operation.unit] >= LENGTHS[unit];
    if (e.isAfter && i === e.operations.length && unit !== null && !isLonger) day = endOf(unit, day, context.weekStart, context.calendar.weekend);
    const result = operate(operation, day, unit, context);
    if (result === null) return null;
    if (typeof result === 'object') {
      elapsed += result.elapsed;
    } else {
      day = result;
      checkRange(day);
    }
    if (operation.type === 'snap') snapped = true;
    // "weekend in 2 weeks" is still a weekend.
    if (!(unit === 'weekend' && operation.type === 'shift' && operation.unit === 'week')) unit = null;
  }
  if (e.time?.isNextDay) checkRange(++day);
  // "2 hours before midnight" is this evening.
  if (signature === '' && e.time?.twelve && e.time.hour === 0 && e.deferred.some((operation) => operation.type === 'shift' && operation.amount < 0)) checkRange(++day);
  if (explicitTime === DAY_SECONDS) {
    // "24:00" is the end of the day, which is the start of the next one.
    checkRange(++day);
    explicitTime = 0;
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
  const [only] = operations;
  if (e.isPeriod && explicitTime === null && base.unit !== null && operations.length === 1 && only!.type === 'shift' && isUnitOf(only!.unit)) {
    // "the month before June" is May, and "the week after June" the first one of July.
    const next = endOf(base.unit, base.day, context.weekStart, context.calendar.weekend) + 1;
    const [first, last] = only!.amount < 0 ? [day, base.day - 1] : [next, (shift(only!.unit, only!.amount, next, context) as EpochDay) - 1];
    checkRange(first);
    checkRange(last);
    return { start: pointOn(first, seconds, context), end: pointOn(last, seconds, context), precision: only!.unit, isSpan: false };
  }
  if (e.isPeriod && explicitTime === null && base.unit === null) {
    // "the week before June 2 in a month" goes back and forth.
    if (new Set(operations.map((operation) => (operation.type === 'shift' ? Math.sign(operation.amount) : 0))).size > 1) return null;
    // "the week before June 5" ends the day before.
    const [first, last] = day < base.day ? [day, base.day - 1] : [base.day + 1, day];
    const bounds = [first, last].map((point) => pointOn(point, seconds, context)) as [Point, Point];
    return { start: bounds[0], end: bounds[1], after: start, precision: 'day', isSpan: false };
  }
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

/** "first 3 days of June" and "last quarter of 2023". A week of a month is any seven days here. */
function evaluateSlice(
  { unit, skip, count, fromEnd }: NonNullable<Expression['slice']>, base: Base, context: Context,
): Evaluation | null {
  if (base.unit === null || (isUnitOf(unit) && LENGTHS[unit] >= LENGTHS[base.unit])) return null;
  const { weekStart, calendar } = context;
  const first = startOf(base.unit, base.day, weekStart, calendar.weekend);
  const last = endOf(base.unit, base.day, weekStart, calendar.weekend);
  let start: EpochDay;
  let end: EpochDay;
  if (unit === 'workday') {
    [start, end] = [skip + 1, skip + count].map((n) => nth(fromEnd ? -n : n, unit, base.day, base.unit!, context)) as [number, number];
    if (fromEnd) [start, end] = [end, start];
  } else {
    // Whole months and quarters have to be counted from the first of one.
    const from = fromEnd ? last + 1 : first;
    const [near, far] = [skip, skip + count].map((n) => shift(unit, fromEnd ? -n : n, from, context) as EpochDay) as [number, number];
    [start, end] = fromEnd ? [far, near - 1] : [near, far - 1];
  }
  if (start < first || end > last) {
    throw new EvaluationError('invalid_date', `There is not that much from ${isoDate(first)} to ${isoDate(last)}.`);
  }
  return { start: pointOn(start, null, context), end: pointOn(end, null, context), precision: 'day', isSpan: true };
}

/** "first half of June": 15 days, and "second half of the year": six months. */
function evaluateHalf(isFirst: boolean, unit: Container, day: EpochDay, context: Context): Evaluation {
  const { weekStart, calendar } = context;
  const first = startOf(unit, day, weekStart, calendar.weekend);
  const last = endOf(unit, day, weekStart, calendar.weekend);
  const second = unit === 'year' ? addMonths(first, 6) : unit === 'month' ? first + 15 : Math.ceil((first + last) / 2);
  const [start, end] = (isFirst ? [first, second - 1] : [second, last]).map((point) => pointOn(point, null, context)) as [Point, Point];
  return { start, end, precision: unit, isSpan: true };
}

/** "last semester" and "this half-year": like "last quarter", they count from today. */
function evaluateNearHalf(unit: 'month' | 'year' | undefined, offset: Relative, today: EpochDay, context: Context): Evaluation | null {
  if (!unit) return null;
  const { month, day } = fromEpochDay(today);
  const half = (unit === 'year' ? month > 6 : day > 15) ? 1 + offset : offset;
  return evaluateHalf(mod(half, 2) === 0, unit, shiftPeriod(unit, today, Math.floor(half / 2)), context);
}

/** "week of May 20". */
function evaluateWeekOf(base: Base, context: Context): Evaluation | null {
  if (base.unit !== null) return null;
  const { weekStart, calendar, defaultTime } = context;
  const [start, end] = [startOf, endOf].map((edge) => edge('week', base.day, weekStart, calendar.weekend)) as [number, number];
  checkRange(start);
  checkRange(end);
  return { start: pointOn(start, defaultTime, context), end: pointOn(end, defaultTime, context), precision: 'week', isSpan: false };
}

/** "2 weeks starting Monday" and "week beginning May 20". */
function evaluateLasting(operations: Operation[], isPeriod: boolean, base: Base, context: Context): Evaluation | null {
  let day = base.day;
  for (const operation of operations) {
    const result = operate(operation, day, null, context);
    if (typeof result !== 'number') return null;
    checkRange(result);
    day = result;
  }
  const { defaultTime } = context;
  const [start, end] = [base.day, day - 1].map((point) => pointOn(point, defaultTime, context)) as [Point, Point];
  const isWeek = isPeriod && day === base.day + 7;
  const after = isPeriod ? {} : { after: pointOn(day, defaultTime, context) };
  return { start, end, precision: isWeek ? 'week' : 'day', isSpan: false, ...after };
}

/** "1 hour starting tomorrow 3pm". */
function evaluateLastingFrom(e: Expression, base: Base, context: Context): Evaluation | null {
  // "quarter start 17:00" is a time on that day, and not a quarter that begins at five.
  if (e.isPeriod) return null;
  const seconds = timeOf(e, context);
  if (seconds === null ? !e.now || base.day !== context.today : base.unit !== null) return null;
  const start = seconds === null ? pointAt(context.now, context) : pointOn(base.day + (e.time?.isNextDay ? 1 : 0), seconds % DAY_SECONDS, context);
  let day = start.day;
  let elapsed = 0;
  for (const operation of e.lasting!) {
    const result = operate(operation, day, null, context);
    if (result === null) return null;
    if (typeof result === 'object') elapsed += result.elapsed;
    else day = result;
    checkRange(day);
  }
  // At the end of summer time, the clock shows some times twice.
  const from = day === start.day ? start.instant : pointOn(day, start.seconds, context).instant;
  const end = pointAt(from + elapsed * 1000, context);
  return { start, end, precision: 'minute', isSpan: true };
}

function isUnitOf(unit: Unit): unit is Container {
  return unit in LENGTHS;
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
  const { hour, minute, second, bare } = e.time;
  if (hour === 24 && minute === 0 && second === 0 && bare !== 'alone') return DAY_SECONDS;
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

const LENGTHS: Record<Container, number> = { weekend: 0, week: 1, month: 2, quarter: 3, year: 4 };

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
      // "end of month 2024" does not say which month.
      if (unit !== null && LENGTHS[unit] > LENGTHS[period]) return null;
      const first = startOf(period, day, weekStart, calendar.weekend);
      if (operation.edge === 'start') return first;
      const last = endOf(period, day, weekStart, calendar.weekend);
      if (operation.edge === 'end') return last;
      // The middle of a month is the 15th, however long it is, and that of a week is the middle of its workdays.
      if (period === 'month') return first + 14;
      if (period !== 'week') return Math.floor((first + last) / 2);
      const days = Array.from({ length: 7 }, (_, i) => first + i).filter((date) => !calendar.weekend.has(weekdayOf(date)));
      return days[(days.length - 1) >> 1] ?? first + 3;
    }
    case 'nth':
      return operation.of === 'weekend' ? null : nth(operation.n, operation.of, day, unit ?? 'month', context);
    case 'weekend':
      return null;
    case 'weekday': {
      const { weekday, direction } = operation;
      const last = unit !== null && direction === 1 ? endOf(unit, day, weekStart, calendar.weekend) : day;
      return last + direction * (mod(direction * (weekday - weekdayOf(last)) - 1, 7) + 1);
    }
    case 'shift':
      return shift(operation.unit, operation.amount, day, context);
  }
}

/** The first day of the weekend before or after a date or a period, or of the one that is closest to a date. */
function nextWeekend(direction: -1 | 0 | 1, day: EpochDay, unit: Container | null, context: Context): EpochDay {
  const { weekStart, calendar } = context;
  const { weekend } = calendar;
  const [first, last] = unit === null ? [day, day] : [startOf(unit, day, weekStart, weekend), endOf(unit, day, weekStart, weekend)];
  // Weeks end with their weekend, whatever day they start on.
  if (unit === 'week') return startOf('weekend', first + 3, weekStart, weekend) + 7 * Math.min(direction, 0);
  const closest = startOf('weekend', first, weekStart, weekend);
  // "weekend of December 25" is the one before it if that is a Monday.
  if (direction === 0 && unit === null && first - endOf('weekend', closest - 7, weekStart, weekend) < closest - first) return closest - 7;
  if (direction <= 0) return closest + 7 * direction;
  const next = startOf('weekend', last, weekStart, weekend);
  return next > last ? next : next + 7;
}

/** "first weekend of June" is the first one that begins in June. */
function nthWeekend(n: number, day: EpochDay, unit: Container, context: Context): EpochDay {
  const { weekStart, calendar } = context;
  const begins = weekdayOf(startOf('weekend', day, weekStart, calendar.weekend));
  return nth(n, begins, day, unit, context);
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
  // Half a month is 15 days, as in "a month and a half".
  if (unit === 'month' && Number.isInteger(amount * 2) && amount % 1 !== 0) return shiftPeriod(unit, day, Math.trunc(amount)) + Math.sign(amount) * 15;
  // Half a week more is four days, as nobody means noon.
  if (unit === 'week' && Number.isInteger(amount * 2)) return day + Math.sign(amount) * Math.round(Math.abs(amount) * 7);
  if (!Number.isInteger(amount)) {
    throw new EvaluationError('invalid_date', 'This unit cannot have a fraction like that.');
  }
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

/** The same date in the years around another one, except where it does not exist. */
function aroundYear(day: EpochDay, month: number, dayOfMonth = 1, reach = 1): EpochDay[] {
  const { year } = fromEpochDay(day);
  return Array.from({ length: 2 * reach + 1 }, (_, i) => year - reach + i)
    .filter((candidate) => isValidDate(candidate, month, dayOfMonth))
    .map((candidate) => toEpochDay(candidate, month, dayOfMonth));
}

/** Picks one of several years: "last March", "this Q3", or whatever is preferred. */
function pickYearly(
  candidates: readonly EpochDay[],
  current: EpochDay,
  yearly: Expression['yearly'],
  prefer: Prefer,
  yearOf = (day: EpochDay) => fromEpochDay(day).year,
): EpochDay | undefined {
  if (yearly === 1) return candidates.find((day) => day > current);
  if (yearly === -1) return candidates.filter((day) => day < current).at(-1);
  if (yearly === 0 || prefer === 'current') return candidates.find((day) => yearOf(day) === yearOf(current));
  return pick(candidates, current, prefer);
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

  if (e.relativeDay !== undefined && e.weekday !== undefined) {
    // "tomorrow, Thursday" and "tomorrow, Thursday May 16".
    const { weekday, ...others } = e;
    const base = resolveBase(others, signature.replace('w', ''), context);
    if (base && weekdayOf(base.day) !== weekday) throw new EvaluationError('weekday_mismatch', `This is another day than ${isoDate(base.day)}.`);
    return base;
  }
  if ((e.day !== undefined || e.month !== undefined) && (e.relativeDay !== undefined || e.weekdayRelative !== undefined)) {
    // "tomorrow, May 16" and "next Friday, May 24" say the same thing twice, which has to match.
    const isRelative = e.relativeDay !== undefined;
    if (e.day === undefined) return null;
    const { day } = resolveBase({ ...e, day: undefined, month: undefined }, isRelative ? 'o' : 'w', context)!;
    const date = fromEpochDay(day);
    const matches =
      date.day === e.day && (e.month ?? date.month) === date.month &&
      (e.year === undefined || (e.twoDigitYear ? expandYear(e.year, context) : e.year) === date.year);
    if (!matches || e.period || e.yearly !== undefined) {
      throw new EvaluationError('weekday_mismatch', `This is another date than ${isoDate(day)}.`);
    }
    return { day, unit: null };
  }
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
      if (relative === 'coming') return { day: today + 1 + mod(weekday - weekdayOf(today + 1), 7), unit: null };
      if (relative === -1 || relative === -2) {
        return { day: today - 1 - mod(weekdayOf(today - 1) - weekday, 7) + 7 * (relative + 1), unit: null };
      }
      if (relative !== undefined || prefer === 'current') {
        const start = startOf('week', relative === undefined ? reference : today, weekStart, weekend);
        const day = start + mod(weekday - weekStart, 7) + 7 * (relative ?? 0);
        // On a Saturday, "this Sunday" is not the one six days ago, even if the week began with it.
        return { day: relative === 0 && prefer === 'future' && day < today ? day + 7 : day, unit: null };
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
      const from = year ?? isoWeekYear(e.yearly === undefined ? reference : today);
      const years = year === undefined ? [from - 1, from, from + 1] : [from];
      const mondays = years.filter((y) => e.week! >= 1 && e.week! <= isoWeeksInYear(y)).map((y) => isoWeekStart(y, e.week!));
      if (mondays.length === 0) throw new EvaluationError('invalid_date', `${from} has no week ${e.week}.`);
      const monday = year === undefined
        ? pickYearly(mondays, startOf('week', e.yearly === undefined ? reference : today, 1, weekend), e.yearly, prefer, isoWeekYear)
        : mondays[0]!;
      if (monday === undefined) return null;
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
      const month = e.quarter! * 3 - 2;
      if (year !== undefined) return { day: toEpochDay(year, month, 1), unit: 'quarter' };
      const current = startOf('quarter', e.yearly === undefined ? reference : today, weekStart, weekend);
      return { day: pickYearly(aroundYear(current, month), current, e.yearly, prefer)!, unit: 'quarter' };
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
      const current = startOf('month', e.yearly === undefined ? reference : today, weekStart, weekend);
      return { day: pickYearly(aroundYear(current, month), current, e.yearly, prefer)!, unit: 'month' };
    }

    case 'd':
    case 'wd':
    case 'dy':
    case 'dp': {
      const { year: refYear, month: refMonth } = fromEpochDay(e.period ? today : reference);
      const dayOfMonth = e.day!;
      if (dayOfMonth < 1 || dayOfMonth > 31) throw new EvaluationError('invalid_date', 'This date does not exist.');
      if (e.period) {
        // "first of the year".
        if (e.period.unit === 'year' && dayOfMonth === 1) return { day: toEpochDay(ofYear!, 1, 1), unit: null };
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
      // "el próximo día 20" is not today, and "el pasado día 10" is behind us.
      const day = e.yearly === 1 ? candidates.find((candidate) => candidate > today)
        : e.yearly === -1 ? candidates.filter((candidate) => candidate < today).at(-1)
        : pick(candidates, reference, prefer);
      if (day === undefined || (e.isNear && Math.abs(day - reference) > NEAR_DAYS)) return null;
      return { day, unit: null };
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
      if (e.yearly !== undefined) {
        if (weekday !== undefined) return null;
        const days = aroundYear(today, month, dayOfMonth, 8);
        existing(2000, month, dayOfMonth);
        if (e.yearly === 0) return { day: existing(thisYear, month, dayOfMonth), unit: null };
        return { day: pickYearly(days, today, e.yearly, prefer)!, unit: null };
      }
      if (year !== undefined || (prefer === 'current' && weekday === undefined)) {
        const day = existing(year ?? refYear, month, dayOfMonth);
        if (weekday !== undefined && weekdayOf(day) !== weekday) {
          throw new EvaluationError('weekday_mismatch', `${isoDate(day)} falls on another day of the week.`);
        }
        return { day, unit: null };
      }
      existing(2000, month, dayOfMonth);
      // February 29 can be eight years away. A weekday picks the year, but only one close by and on the preferred
      // side: further away, it is more likely to be a mistake.
      const candidates = aroundYear(reference, month, dayOfMonth, weekday === undefined ? 8 : 1).filter(
        (day) =>
          weekday === undefined ||
          (weekdayOf(day) === weekday &&
            !(prefer === 'future' && fromEpochDay(day).year < refYear) &&
            !(prefer === 'past' && fromEpochDay(day).year > refYear)),
      );
      const day = pick(candidates, reference, weekday === undefined ? prefer : 'nearest');
      if (day === undefined) throw new EvaluationError('weekday_mismatch', 'This date falls on another day of the week.');
      if (e.isNear && Math.abs(day - reference) > NEAR_DAYS) return null;
      return { day, unit: null };
    }

    case 'p': {
      const { unit, coming, isOpen } = e.period!;
      let { offset } = e.period!;
      // The coming weekend is this one until it begins.
      if (coming && unit === 'weekend' && startOf(unit, today, weekStart, weekend) > today) offset = 0;
      const start = shiftPeriod(unit, startOf(unit, today, weekStart, weekend), offset);
      if (isOpen && prefer === 'past' && start > today) return { day: shiftPeriod(unit, start, -1), unit };
      return { day: start, unit };
    }

    case 't':
      return { day: startOf(e.toDate!, today, weekStart, weekend), unit: null, end: today };

    case 's':
      return resolveSpan(e.span!, context);

    default:
      return null;
  }
}

const MILLISECONDS = { minute: 60_000, hour: 3_600_000, day: 86_400_000, week: 604_800_000 };

/** "last 7 days" are seven days with today as the last one, "next 7 days" start today. */
function resolveSpan({ unit, amount, isWhole, others = [] }: NonNullable<Expression['span']>, context: Context): Base | null {
  const { today, now, calendar } = context;
  if (amount === 0) return null;
  if (!(Math.abs(amount) <= MAX_AMOUNT)) throw outOfRange();
  const past = amount < 0;
  if (isWhole) {
    // "last 3 full months" ends before this one, which is not over, and "next 3 full months" begins after it.
    const first = unit === 'day' ? today : startOf(unit as Container, today, context.weekStart, calendar.weekend);
    const [start, after] = (past ? [amount, 0] : [1, amount + 1]).map((n) => shift(unit, n, first, context) as EpochDay) as [EpochDay, EpochDay];
    return { day: start, unit: null, end: after - 1 };
  }
  const parts = [{ unit, amount }, ...others];
  if (parts.some((part) => part.unit === 'minute' || part.unit === 'hour')) {
    // "the last 2 days and 3 hours" are 51 hours, but nobody knows how many a month has.
    if (parts.some((part) => !(part.unit in MILLISECONDS))) return null;
    const other = parts.reduce((sum, part) => sum + part.amount * MILLISECONDS[part.unit as keyof typeof MILLISECONDS], now);
    return { day: today, unit: null, exact: { start: Math.min(now, other), end: Math.max(now, other) } };
  }
  if (unit === 'workday' && others.length === 0) {
    // Counts today only if it is a workday.
    const from = isWorkday(today, calendar) ? amount - Math.sign(amount) : amount;
    const other = shift('workday', from, today, context) as EpochDay;
    return past ? { day: other, unit: null, end: today } : { day: today, unit: null, end: other };
  }
  const other = parts.reduce((day, part) => shift(part.unit, part.amount, day, context) as EpochDay, today) + (past ? 1 : -1);
  return past ? { day: other, unit: null, end: today } : { day: today, unit: null, end: other };
}
