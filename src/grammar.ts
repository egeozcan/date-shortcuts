/**
 * Turns tokens into expressions. The grammar works on meanings, not on words, and does not care about word
 * order where languages differ: "next Friday" and "vendredi prochain" take the same path.
 *
 * An input can have several readings ("5" is a day or an hour). `expressions` yields all of them, most likely
 * first, and the caller takes the first one that makes sense.
 */

import type { DateOrder, Unit } from './locale';
import { compactClock, compactDates, isPlausibleYear, type Token } from './lexer';
import type { Edge, Meaning } from './vocabulary';

export type Container = 'week' | 'weekend' | 'month' | 'quarter' | 'year';

/** What an expression does after its base date is known, in the order it was typed. */
export type Operation =
  | { type: 'shift'; unit: Unit; amount: number }
  /** `unit` is undefined for the edge of the period that is the base: "end of March". */
  | { type: 'edge'; edge: Edge; unit?: Container }
  | { type: 'nth'; n: number; of: number | 'workday' | 'day' }
  | { type: 'snap' };

export interface Time {
  /** As it was written, or from 0 to 23 if there was an "am" or "pm". */
  hour: number;
  minute: number;
  second: number;
  /**
   * How the hour is meant if nothing next to it says so. `open` hours could be in either half of the day, which
   * only happens where people write am and pm. "05:00" and "17:00" are `literal`.
   */
  style?: 'open' | 'literal';
}

export interface Expression {
  /** Offset from today: "tomorrow" is 1. */
  relativeDay?: number;
  now?: true;
  instant?: number;
  year?: number;
  twoDigitYear?: true;
  month?: number;
  /** "next March". */
  monthRelative?: -1 | 0 | 1;
  day?: number;
  weekday?: number;
  /** "next Friday". */
  weekdayRelative?: -1 | 0 | 1;
  week?: number;
  quarter?: number;
  /** "next week". A `bare` period ("month") only serves to say what an edge or a count refers to. */
  period?: { unit: Container; offset: -1 | 0 | 1; bare?: true };
  /** "last 7 days": negative for the past. */
  span?: { unit: Unit; amount: number };
  toDate?: 'week' | 'month' | 'quarter' | 'year';
  time?: Time;
  /** Moves the time to the end of the day. */
  endOfDay?: true;
  operations: Operation[];
  /** "3 days before end of month": applied after everything else. */
  deferred: Operation[];
  /**
   * "last workday" is the previous one, but "last workday of March" counts within a period. Each of the two
   * readings says here whether it needs a period next to it or must not have one.
   */
  count?: 'required' | 'forbidden';
}

export interface GrammarOptions {
  order: DateOrder;
  /** Whether times come with am and pm, so that a number without them is more likely a day. */
  hour12: boolean;
  /** Reads a number on its own as an hour first: the "17" in "tomorrow 9 - 17". */
  preferHour?: boolean;
  budget: Budget;
}

/**
 * Keeps input that is ambiguous all over from taking long. One budget is shared by all attempts to read an
 * input; ordinary input needs around a hundred steps.
 */
export interface Budget {
  steps: number;
}

export const MAX_STEPS = 8000;

/** Meanings that only connect the halves of a range and never belong to a single date. */
const CONNECTORS = new Set<Meaning['type']>(['to', 'from', 'and', 'since', 'until']);

export function isConnector(meaning: Meaning): boolean {
  return CONNECTORS.has(meaning.type);
}

type Step = [next: number, expression: Expression];

const BASE_KEYS = [
  'relativeDay', 'now', 'instant', 'year', 'month', 'day', 'weekday', 'week', 'quarter', 'period', 'span', 'toDate',
] as const;

export class Parser {
  /** Index of the furthest token that did not fit, for error messages. */
  furthest = 0;

  constructor(
    private readonly tokens: readonly Token[],
    private readonly options: GrammarOptions,
  ) {}

  *expressions(): Generator<Expression> {
    yield* this.walk(0, { operations: [], deferred: [] });
  }

  private *walk(index: number, expression: Expression): Generator<Expression> {
    if (--this.options.budget.steps < 0) return;
    if (index > this.furthest) this.furthest = index;
    const i = this.skip(index);
    if (i >= this.tokens.length) {
      if (i > this.furthest) this.furthest = i;
      if (hasContent(expression)) yield expression;
      return;
    }
    for (const [next, result] of this.stepsAt(i, expression)) yield* this.walk(next, result);
  }

  private meaning(index: number): Meaning | undefined {
    return this.tokens[index]?.meaning;
  }

  /** Index of the next token that means something. */
  private skip(index: number): number {
    while (this.tokens[index]?.meaning.type === 'filler') index++;
    return index;
  }

  /** True for the "5" in "at 5". */
  private followsAt(i: number): boolean {
    const previous = this.meaning(i - 1);
    return previous?.type === 'filler' && previous.at === true;
  }

  private namesPeriod(i: number): boolean {
    const token = this.meaning(i);
    switch (token?.type) {
      case 'month':
      case 'quarterMark':
      case 'isoWeek':
      case 'relative':
      case 'unit':
        return true;
      case 'number':
        return token.digits.length === 4 || this.meaning(this.skip(i + 1))?.type === 'month';
      default:
        return false;
    }
  }

  /** The ways to continue at a token, most likely first. */
  private stepsAt(i: number, e: Expression): Step[] {
    const token = this.tokens[i]!.meaning;
    switch (token.type) {
      case 'now':
        return free(e) ? [[i + 1, { ...e, now: true }]] : [];
      case 'relativeDay':
        return free(e) ? [[i + 1, { ...e, relativeDay: token.days }]] : [];
      case 'instant':
        return free(e) && !hasTime(e) ? [[i + 1, { ...e, instant: token.instant }]] : [];
      case 'isoWeek': {
        if (!free(e)) return [];
        const result: Expression = { ...e, year: token.year, week: token.week };
        if (token.weekday !== undefined) result.weekday = token.weekday;
        return [[i + 1, result]];
      }
      case 'date':
        return this.date(i + 1, e, token);
      case 'toDate':
        return free(e) ? [[i + 1, { ...e, toDate: token.unit }]] : [];
      case 'periodEdge':
        return [[i + 1, edgeOf(e, token.edge, token.unit)!]];
      case 'snap':
        return [[i + 1, operate(e, { type: 'snap' })]];
      case 'time':
        return this.time(i + 1, e, Math.floor(token.seconds / 3600), Math.floor(token.seconds / 60) % 60, token.seconds % 60);
      case 'clock':
        return this.clock(i, e);
      case 'relative':
        return this.relative(i, e, token.value);
      case 'weekday':
        return this.weekday(i, e, token.weekday);
      case 'month':
        return this.month(i, e, token.month);
      case 'unit':
        return this.unit(i, e, token.unit);
      case 'edge':
        return this.edge(i, e, token.edge);
      case 'ordinal':
        return this.ordinal(i, e, token.value);
      case 'quarterMark':
        return this.quarter(i, e);
      case 'sign':
      case 'ago':
        return this.prefixed(i, e, token.type === 'sign' ? token.value : token.type);
      case 'in':
        // "in 3 days" counts, but "in March" does not.
        return this.namesPeriod(this.skip(i + 1)) ? [[i + 1, e]] : this.prefixed(i, e, 'in');
      case 'number':
        return this.number(i, e, token);
      default:
        return [];
    }
  }

  private date(next: number, e: Expression, date: Extract<Meaning, { type: 'date' }>): Step[] {
    // "Fri, 5/17/2024": a weekday next to a full date is checked, not refused.
    if (!free(e, 'weekday') || e.weekdayRelative !== undefined) return [];
    const result: Expression = { ...e, month: date.month };
    if (date.day !== undefined) result.day = date.day;
    if (date.year !== undefined) result.year = date.year;
    if (date.twoDigitYear) result.twoDigitYear = true;
    return [[next, result]];
  }

  private time(next: number, e: Expression, hour: number, minute: number, second = 0): Step[] {
    return hasTime(e) || e.instant !== undefined ? [] : [[next, { ...e, time: { hour, minute, second } }]];
  }

  /** A time without am, pm or another mark next to it. */
  private unmarkedTime(next: number, e: Expression, hour: number, minute: number, second: number, padded: boolean): Step[] {
    if (hasTime(e) || e.instant !== undefined) return [];
    const style = this.options.hour12 && !padded && hour >= 1 && hour <= 11 ? 'open' : 'literal';
    return [[next, { ...e, time: { hour, minute, second, style } }]];
  }

  private clock(i: number, e: Expression): Step[] {
    const clock = this.meaning(i) as Extract<Meaning, { type: 'clock' }>;
    const next = this.meaning(i + 1);
    if (next?.type === 'meridiem') {
      return this.time(i + 2, e, to24Hours(clock.hour, next.pm), clock.minute, clock.second);
    }
    if (next?.type === 'hourMark') return this.time(i + 2, e, clock.hour, clock.minute, clock.second);
    return this.unmarkedTime(i + 1, e, clock.hour, clock.minute, clock.second, clock.padded);
  }

  private relative(i: number, e: Expression, value: -1 | 0 | 1): Step[] {
    const j = this.skip(i + 1);
    const next = this.meaning(j);
    const steps: Step[] = [];
    if (next?.type === 'weekday') {
      if (free(e)) steps.push([j + 1, { ...e, weekday: next.weekday, weekdayRelative: value }]);
      if (value === -1) steps.push([j + 1, { ...operate(e, { type: 'nth', n: -1, of: next.weekday }), count: 'required' }]);
    } else if (next?.type === 'month') {
      if (free(e, 'day', 'weekday')) steps.push([j + 1, { ...e, month: next.month, monthRelative: value }]);
    } else if (next?.type === 'number') {
      const unit = this.meaning(j + 1);
      if (unit?.type === 'unit' && value !== 0) steps.push(...span(j + 2, e, unit.unit, value * next.value));
    } else if (next?.type === 'time') {
      // "this evening" and "last night".
      if (free(e) && !hasTime(e) && value !== 1) steps.push(...this.time(j + 1, { ...e, relativeDay: value }, ...hms(next.seconds)));
    } else if (next?.type === 'unit') {
      if (isContainer(next.unit)) {
        steps.push(...this.period(j + 1, e, next.unit, value));
      } else if (next.unit === 'workday' || next.unit === 'day') {
        if (value !== 0 && (next.unit === 'workday' || value === 1)) {
          steps.push([j + 1, { ...operate(e, { type: 'shift', unit: next.unit, amount: value }), count: 'forbidden' }]);
        }
        if (value === -1) {
          const counted = operate(e, { type: 'nth', n: -1, of: next.unit });
          steps.push([j + 1, next.unit === 'workday' ? { ...counted, count: 'required' } : counted]);
        }
      }
    }
    return steps;
  }

  private period(next: number, e: Expression, unit: Container, offset: -1 | 0 | 1, bare = false): Step[] {
    // "15th of next month", "Friday next week", "March next year", "Q3 next year", "week 12 next year".
    const compatible: Partial<Record<Container, (keyof Expression)[]>> = {
      week: ['weekday'],
      month: ['day', 'weekday'],
      year: ['day', 'month', 'weekday', 'quarter', 'week'],
    };
    if (!free(e, ...(compatible[unit] ?? []))) return [];
    if (e.weekdayRelative !== undefined || e.monthRelative !== undefined) return [];
    return [[next, { ...e, period: bare ? { unit, offset, bare: true } : { unit, offset } }]];
  }

  private weekday(i: number, e: Expression, weekday: number): Step[] {
    if (e.weekday !== undefined) return [];
    const steps: Step[] = [];
    const j = this.skip(i + 1);
    const next = this.meaning(j);
    if (next?.type === 'relative' && free(e)) {
      steps.push([j + 1, { ...e, weekday, weekdayRelative: next.value }]);
    }
    // A weekday follows a day only when the month is known too, so "15 mar" is never "Tuesday the 15th".
    const allowed = e.day === undefined ? ['week', 'year', 'period'] : ['day', 'month', 'year', 'period'];
    if (free(e, ...(allowed as (keyof Expression)[])) && (e.day === undefined || e.month !== undefined)) {
      steps.push([i + 1, { ...e, weekday }]);
    }
    return steps;
  }

  private month(i: number, e: Expression, month: number): Step[] {
    if (!free(e, 'day', 'year', 'weekday', 'period') || e.weekdayRelative !== undefined) return [];
    const j = this.skip(i + 1);
    const next = this.meaning(j);
    const steps: Step[] = [];
    if (next?.type === 'relative' && e.year === undefined && e.period === undefined) {
      steps.push([j + 1, { ...e, month, monthRelative: next.value }]);
    }
    steps.push([i + 1, { ...e, month }]);
    return steps;
  }

  private unit(i: number, e: Expression, unit: Unit): Step[] {
    const j = this.skip(i + 1);
    const next = this.meaning(j);
    const steps: Step[] = [];
    if (next?.type === 'relative') {
      if (isContainer(unit)) steps.push(...this.period(j + 1, e, unit, next.value));
      else if (unit === 'workday' && next.value !== 0) {
        steps.push([j + 1, { ...operate(e, { type: 'shift', unit, amount: next.value }), count: 'forbidden' }]);
      }
    }
    if (next?.type === 'number' && unit === 'week' && next.digits.length > 0 && next.digits.length <= 2) {
      if (free(e, 'weekday', 'year', 'period')) steps.push([j + 1, { ...e, week: next.value }]);
    }
    if (next?.type === 'number' && unit === 'quarter' && next.digits.length === 1 && free(e, 'year', 'period')) {
      steps.push([j + 1, { ...e, quarter: next.value }]);
    }
    if (next?.type === 'edge') {
      const result = edgeOf(e, next.edge, unit);
      if (result) steps.push([j + 1, result]);
    }
    if (unit === 'weekend') steps.push(...this.period(i + 1, e, unit, 0));
    else if (isContainer(unit)) steps.push(...this.period(i + 1, e, unit, 0, true));
    return steps;
  }

  private edge(i: number, e: Expression, edge: Edge): Step[] {
    const j = this.skip(i + 1);
    const next = this.meaning(j);
    const ofBase: Step = [i + 1, operate(e, { type: 'edge', edge })];
    if (next?.type !== 'unit') return [ofBase];
    const result = edgeOf(e, edge, next.unit);
    if (!result) return [ofBase];
    // "end of week 12" and "end of q3" are about that week and quarter, not about 12:00 and 3:00.
    const isNumbered = this.meaning(j + 1)?.type === 'number' && (next.unit === 'week' || next.unit === 'quarter');
    return isNumbered ? [ofBase, [j + 1, result]] : [[j + 1, result], ofBase];
  }

  private ordinal(i: number, e: Expression, n: number): Step[] {
    const j = this.skip(i + 1);
    const next = this.meaning(j);
    const steps: Step[] = [];
    if (next?.type === 'weekday') {
      steps.push([j + 1, operate(e, { type: 'nth', n, of: next.weekday })]);
    } else if (next?.type === 'unit') {
      if (next.unit === 'workday' || next.unit === 'day') {
        steps.push([j + 1, operate(e, { type: 'nth', n, of: next.unit })]);
      } else if (next.unit === 'quarter' && free(e, 'year', 'period')) {
        steps.push([j + 1, { ...e, quarter: n }]);
      } else if (next.unit === 'week' && free(e, 'year', 'period', 'weekday')) {
        steps.push([j + 1, { ...e, week: n }]);
      }
    }
    if (canTakeDay(e)) steps.push([i + 1, { ...e, day: n }]);
    return steps;
  }

  private quarter(i: number, e: Expression): Step[] {
    const next = this.meaning(i + 1);
    if (next?.type !== 'number' || next.digits.length !== 1 || !free(e, 'year', 'period')) return [];
    return [[i + 2, { ...e, quarter: next.value }]];
  }

  /** Amounts after a sign, "in" or "ago". */
  private prefixed(i: number, e: Expression, prefix: 1 | -1 | 'in' | 'ago'): Step[] {
    const sign = prefix === -1 || prefix === 'ago' ? -1 : 1;
    const next = this.meaning(i + 1);
    const steps: Step[] = [];
    if (typeof prefix === 'number') {
      const following = this.tokens[i + 2];
      if (
        next?.type === 'unit' && !this.tokens[i + 1]!.spaced &&
        (following?.meaning.type !== 'number' || following.spaced)
      ) {
        // "+w" is short for "+1w", but the dash in "q1 - q2" subtracts nothing.
        steps.push([i + 2, operate(e, { type: 'shift', unit: next.unit, amount: sign })]);
      }
      if (next?.type === 'number' && this.meaning(i + 2)?.type === 'nthWorkday') {
        steps.push([i + 3, operate(e, { type: 'nth', n: sign * next.value, of: 'workday' })]);
      }
    }
    const start = typeof prefix === 'number' ? i + 1 : this.skip(i + 1);
    const amounts = this.amounts(start, sign);
    if (!amounts) return steps;
    if (typeof prefix === 'number') {
      steps.push(...this.connected(amounts.next, e, amounts.operations));
    }
    steps.push([amounts.next, operate(e, ...amounts.operations)]);
    return steps;
  }

  /** "3 days before X" and "2 weeks after X". */
  private connected(next: number, e: Expression, operations: Operation[]): Step[] {
    const connector = this.meaning(this.skip(next));
    if (connector?.type !== 'before' && connector?.type !== 'after') return [];
    const deferred = connector.type === 'before' ? negate(operations) : operations;
    return [[this.skip(next) + 1, { ...e, deferred: [...e.deferred, ...deferred] }]];
  }

  /** One or more amounts in a row: "3d", "1y 2m", "1h30m". */
  private amounts(i: number, sign: number): { next: number; operations: Operation[] } | null {
    const operations: Operation[] = [];
    let previous: Unit | undefined;
    for (;;) {
      const number = this.meaning(i);
      const unit = this.meaning(i + 1);
      if (number?.type !== 'number') break;
      // "1h30" is an hour and a half.
      if (previous === 'hour' && number.digits.length === 2 && !this.tokens[i]!.spaced && unit?.type !== 'unit') {
        operations.push({ type: 'shift', unit: 'minute', amount: sign * number.value });
        i++;
        break;
      }
      if (unit?.type !== 'unit') break;
      // After hours, "m" can only mean minutes.
      const kind = previous === 'hour' && unit.unit === 'month' && unit.short ? 'minute' : unit.unit;
      operations.push({ type: 'shift', unit: kind, amount: sign * number.value });
      previous = kind;
      i += 2;
    }
    return operations.length > 0 ? { next: i, operations } : null;
  }

  private number(i: number, e: Expression, token: Extract<Meaning, { type: 'number' }>): Step[] {
    const { value, digits } = token;
    const steps: Step[] = [];
    const next = this.meaning(i + 1);

    if (next?.type === 'nthWorkday') {
      steps.push([i + 2, operate(e, { type: 'nth', n: value, of: 'workday' })]);
      return steps;
    }
    if (next?.type === 'relative' && next.value !== 0) {
      const unit = this.meaning(i + 2);
      if (unit?.type === 'unit') steps.push(...span(i + 3, e, unit.unit, next.value * value));
    }

    if (digits.length === 4 && e.month !== undefined) {
      // In "1 avril 2024 à 17h" the "à" is not short for "années".
      return this.longNumber(i, e, digits);
    }
    const amounts = this.amounts(i, 1);
    if (amounts) {
      const afterwards = this.skip(amounts.next);
      const suffix = this.meaning(afterwards);
      // "17h30" is a time, "1h30m" an amount.
      const first = amounts.operations[0]!;
      const last = this.tokens[amounts.next - 1]!.meaning;
      if (
        amounts.operations.length === 2 && first.type === 'shift' && first.unit === 'hour' && last.type === 'number'
      ) {
        steps.push(...this.time(amounts.next, e, value, last.value));
      }
      steps.push(...this.connected(amounts.next, e, amounts.operations));
      if (suffix?.type === 'ago') steps.push([afterwards + 1, operate(e, ...negate(amounts.operations))]);
      if (suffix?.type === 'in') steps.push([afterwards + 1, operate(e, ...amounts.operations)]);
      steps.push([amounts.next, operate(e, ...amounts.operations)]);
    }

    if (next?.type === 'meridiem') {
      if (digits.length <= 2 && Number.isInteger(value)) steps.push(...this.time(i + 2, e, to24Hours(value, next.pm), 0));
      else if (digits.length <= 4 && digits) {
        const clock = compactClock(digits) as Extract<Meaning, { type: 'clock' }>;
        steps.push(...this.time(i + 2, e, to24Hours(clock.hour, next.pm), clock.minute));
      }
      return steps;
    }
    if (next?.type === 'hourMark') {
      const minutes = this.meaning(i + 2);
      if (minutes?.type === 'number' && minutes.digits.length === 2) {
        steps.push(...this.time(i + 3, e, value, minutes.value));
      }
      steps.push(...this.time(i + 2, e, value, 0));
      return steps;
    }

    if (!digits) {
      // "at five", but not "tomorrow a": "a" is a number too.
      const isHour = Number.isInteger(value) && this.meaning(i - 1)?.type === 'filler';
      if (isHour) steps.push(...this.unmarkedTime(i + 1, e, value, 0, 0, false));
      return steps;
    }
    steps.push(...(digits.length <= 2 ? this.smallNumber(i, e, value, digits[0] === '0') : this.longNumber(i, e, digits)));
    return steps;
  }

  /** One or two digits: a day of the month or an hour. */
  private smallNumber(i: number, e: Expression, value: number, padded: boolean): Step[] {
    if (this.followsAt(i)) return this.unmarkedTime(i + 1, e, value, 0, 0, padded);
    const day: Step[] = canTakeDay(e) ? [[i + 1, { ...e, day: value }]] : [];
    // "15 mar" is a date in Spanish, even though "mar" is short for Tuesday too.
    const isBeforeWeekday = free(e) && this.meaning(this.skip(i + 1))?.type === 'weekday';
    const hour = isBeforeWeekday ? [] : this.unmarkedTime(i + 1, e, value, 0, 0, padded);
    // "March 17" is a day, and so is "17" on its own; "+1d 17" is a time. "Friday 17" depends on the clock.
    const { preferHour, hour12 } = this.options;
    const hourFirst =
      preferHour ||
      (e.month === undefined && e.period === undefined &&
        (e.operations.length > 0 || (e.weekday !== undefined && !hour12)));
    return hourFirst ? [...hour, ...day] : [...day, ...hour];
  }

  /** Three or more digits: a year, a date without separators, or a time without a colon. */
  private longNumber(i: number, e: Expression, digits: string): Step[] {
    if (digits.length <= 4 && this.followsAt(i)) {
      const { hour, minute, padded } = compactClock(digits) as Extract<Meaning, { type: 'clock' }>;
      return this.unmarkedTime(i + 1, e, hour, minute, 0, padded);
    }
    const steps: Step[] = [];
    const isYear = digits.length === 4 && isPlausibleYear(Number(digits));
    const year = (): Step[] =>
      free(e, 'day', 'month', 'weekday', 'week', 'quarter') && e.monthRelative === undefined &&
      e.weekdayRelative === undefined
        ? [[i + 1, { ...e, year: Number(digits) }]]
        : [];
    const wantsYear = !free(e) || e.operations.length > 0;
    if (isYear && wantsYear) steps.push(...year());
    if (free(e, 'weekday') && e.weekdayRelative === undefined) {
      for (const date of compactDates(digits, this.options.order)) {
        if (date.type !== 'date') continue;
        // Four digits are only a date if they can be one; "1730" is a time and "2025" may be a year.
        if (digits.length === 4 && !couldBeDay(date.month, date.day!)) continue;
        steps.push(...this.date(i + 1, e, date));
      }
    }
    if (isYear && !wantsYear) steps.push(...year());
    // The "2024" in "May 17 2024" is never 20:24, not even if the weekday next to it is wrong.
    if (digits.length <= 4 && !(isYear && e.month !== undefined)) {
      const clock = compactClock(digits) as Extract<Meaning, { type: 'clock' }>;
      steps.push(...this.unmarkedTime(i + 1, e, clock.hour, clock.minute, 0, clock.padded));
    }
    // "May 17 1730" is a time, but "May 17 1789" cannot be one.
    const isNamedDate = e.month !== undefined && this.tokens.slice(0, i).some(({ meaning }) => meaning.type === 'month');
    if (!isYear && isNamedDate && /^[1-9]\d{3}$/.test(digits)) steps.push(...year());
    return steps;
  }
}

function couldBeDay(month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

function hms(seconds: number): [number, number, number] {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
}

function isContainer(unit: Unit): unit is Container {
  return unit === 'week' || unit === 'weekend' || unit === 'month' || unit === 'quarter' || unit === 'year';
}

/** True when nothing of the base is set, apart from the listed fields. */
function free(e: Expression, ...except: (keyof Expression)[]): boolean {
  return BASE_KEYS.every((key) => e[key] === undefined || except.includes(key));
}

function hasTime(e: Expression): boolean {
  return e.time !== undefined || e.endOfDay !== undefined;
}

function hasContent(e: Expression): boolean {
  return !free(e) || hasTime(e) || e.operations.length > 0;
}

function canTakeDay(e: Expression): boolean {
  if (e.day !== undefined || e.weekdayRelative !== undefined || e.monthRelative !== undefined) return false;
  if (e.period && e.period.unit !== 'month' && !(e.period.unit === 'year' && e.month !== undefined)) return false;
  return free(e, 'month', 'weekday', 'year', 'period') && (e.year === undefined || e.month !== undefined);
}

function operate(e: Expression, ...operations: Operation[]): Expression {
  return { ...e, operations: [...e.operations, ...operations] };
}

function edgeOf(e: Expression, edge: Edge, unit: Unit): Expression | null {
  if (unit === 'day') {
    if (hasTime(e)) return null;
    return edge === 'end' ? { ...e, endOfDay: true } : { ...e, time: { hour: 0, minute: 0, second: 0 } };
  }
  return isContainer(unit) ? operate(e, { type: 'edge', edge, unit }) : null;
}

function span(next: number, e: Expression, unit: Unit, amount: number): Step[] {
  return free(e) && Number.isInteger(amount) ? [[next, { ...e, span: { unit, amount } }]] : [];
}

function negate(operations: Operation[]): Operation[] {
  return operations.map((operation) =>
    operation.type === 'shift' ? { ...operation, amount: -operation.amount } : operation,
  );
}

/** Returns -1, which no time accepts, for an hour that does not go with am or pm: 13pm. */
function to24Hours(hour: number, pm: boolean): number {
  if (hour < 1 || hour > 12) return -1;
  return (hour % 12) + (pm ? 12 : 0);
}
