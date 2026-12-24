/**
 * Turns tokens into expressions. The grammar works on meanings, not on words, and does not care about word
 * order where languages differ: "next Friday" and "vendredi prochain" take the same path.
 *
 * An input can have several readings ("5" is a day or an hour). `expressions` yields all of them, most likely
 * first, and the caller takes the first one that makes sense.
 */

import { mod } from './calendar';
import type { DateOrder, Unit } from './locale';
import { compactClock, compactDates, isPlausibleYear, type Token } from './lexer';
import type { Edge, Meaning, Relative } from './vocabulary';

export type Container = 'week' | 'weekend' | 'month' | 'quarter' | 'year';

/** What an expression does after its base date is known, in the order it was typed. */
export type Operation =
  /** `isShort` where the unit is only an "m", which means minutes next to a time. */
  | { type: 'shift'; unit: Unit; amount: number; isShort?: true }
  /** `unit` is undefined for the edge of the period that is the base: "end of March". */
  | { type: 'edge'; edge: Edge; unit?: Container }
  | { type: 'nth'; n: number; of: number | 'workday' | 'day' | 'weekend' }
  /** The closest weekday before or after a date: "Friday before May 24". */
  | { type: 'weekday'; weekday: number; direction: -1 | 1 }
  /** The weekend before or after a date, or the one around it: "weekend of May 25". */
  | { type: 'weekend'; direction: -1 | 0 | 1 }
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
  /** A part of the day, such as "evening". An hour next to it makes it exact: "8 in the evening". */
  part?: true;
  /** An hour up to 12 without "am" or "pm" where people count to 24. In "9 to 5", the 5 is still 17:00. */
  isLoose?: true;
  /** Such a combination of both. */
  isExact?: true;
  /** Noon or midnight, which may have a 12 next to it: "12 noon". */
  twelve?: true;
  /** The night that begins on the day in front of it: "tonight", "Friday night". Its small hours are on the next day. */
  ofDay?: true;
  /** At the end of the day or later: "tonight at midnight" and "tonight at 1". */
  isNextDay?: true;
  /** Just a number, or a number after "at". It is only an hour if it is clear on which day. */
  bare?: 'alone' | 'at' | 'hour';
  /** It was typed before the day: "5pm tomorrow". */
  isFirst?: true;
  /** The day still has to come: "5pm 3 days before ...". */
  isWaiting?: true;
}

export interface Expression {
  /** Offset from today: "tomorrow" is 1. */
  relativeDay?: number;
  now?: true;
  instant?: number;
  year?: number;
  twoDigitYear?: true;
  month?: number;
  /** "next March", "last June 5", "this Q3": which one of something that comes once a year. */
  yearly?: -1 | 0 | 1;
  day?: number;
  /** The day was written as "20th", so that a number next to it can only be an hour. */
  isOrdinal?: true;
  /** The date was written in a way that is not that of the locale, so that "9-5" is more likely about hours. */
  isUnusual?: true;
  /** Month and day are the two numbers in "2-4", which may be hours. */
  isDashed?: true;
  /** The day is only meant if it is close by: "Fri 9" is the 9th if that is a Friday soon, and else 9 o'clock. */
  isNear?: true;
  weekday?: number;
  /** "next Friday". */
  weekdayRelative?: Relative | 'coming';
  week?: number;
  quarter?: number;
  /** "next week". A `bare` period ("month") only serves to say what an edge or a count refers to. */
  period?: { unit: Container; offset: Relative; bare?: true; coming?: true; isOpen?: true };
  /** "last 7 days": negative for the past, like the `others` of "last 1h30m". */
  span?: { unit: Unit; amount: number; isWhole?: true; others?: readonly { unit: Unit; amount: number }[] };
  toDate?: 'week' | 'month' | 'quarter' | 'year';
  /** "first 3 days of June" and "last week of the year": a part of the period that is the base. */
  slice?: { unit: Unit; skip: number; count: number; fromEnd: boolean };
  /** "2 hours": nothing but a time or "now" can stand next to it. */
  isElapsed?: true;
  /** "the first half of June". With `relative`, it is the last, this or the next one: "last semester", but "last half of June". */
  half?: { isFirst: boolean; unit: 'month' | 'year' | undefined; relative?: Relative };
  /** "week of May 20": the whole week around that day. */
  weekOf?: true;
  /** "2 weeks starting Monday": how long it lasts from the date on. */
  lasting?: Operation[];
  /** "week starting Monday" and "the week before June 5" are one period. */
  isPeriod?: true;
  /** True for "a day after": what comes after the weekend counts from Sunday. */
  isAfter?: true;
  time?: Time;
  /** Moves the time to the end of the day. */
  endOfDay?: true;
  operations: Operation[];
  /** "3 days before end of month": applied after everything else. */
  deferred: Operation[];
  /** "within 3 days": any time until then. */
  isWithin?: true;
  /** The Italian "entro giugno": by the end of it. */
  isUntil?: true;
  /** Counts from today even in the second half of a range: "2 days ago", but not "+2d". */
  isFromToday?: true;
  /**
   * "last workday" is the previous one, but "last workday of March" counts within a period. Each of the two
   * readings says here whether it needs a period next to it or must not have one.
   */
  count?: 'required' | 'forbidden';
}

export interface GrammarOptions {
  order: DateOrder;
  shortOrder: DateOrder;
  /** Whether times come with am and pm, so that a number without them is more likely a day. */
  hour12: boolean;
  /** Whether "Fri 9" can be a time. */
  bareHours: boolean;
  allowTime: boolean;
  /** Reads a number on its own as an hour first: the "17" in "tomorrow 9 - 17". */
  preferHour?: boolean;
  /** Whether such an hour comes before the day that it is on: the "5" in "9 to 5 June 3". */
  isBeforeDay?: boolean;
  /** Whether dates are more likely in the past, so that "May 17 10" is one in 2010. */
  isPast?: boolean;
  /** Whether past dates were asked for, so that "June 15, 22" is one in 2022. */
  prefersPast?: boolean;
  /** Reads "10.30" as a time and not as a date, because it ends a range that starts with such a time. */
  preferClock?: boolean;
  /** Two-digit years close by, where people write the day first, so that "Okt 25" is about 2025. */
  years?: readonly number[] | undefined;
  /** The last two digits of the current year. */
  thisYear: number;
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

/** Next to these, "3 hours" is an amount and no time. */
const COUNTING = new Set<Meaning['type'] | undefined>(['in', 'ago', 'before', 'after', 'starting']);

/** Meanings that only connect the halves of a range and never belong to a single date. */
const CONNECTORS = new Set<Meaning['type']>(['to', 'from', 'and', 'eve', 'since', 'until']);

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
      if (hasContent(expression) && isClear(expression)) yield expression;
      return;
    }
    // "spätestens nächste Woche" is before that week is over.
    const isLatest = i > index && isBlank(expression) && this.namesPeriod(i) && this.tokens.slice(index, i).some(({ meaning }) => meaning.type === 'filler' && meaning.latest);
    const begun: Expression = isLatest ? { ...expression, isUntil: true } : expression;
    for (const [next, result] of this.stepsAt(i, begun)) yield* this.walk(next, result);
  }

  private meaning(index: number): Meaning | undefined {
    return this.tokens[index]?.meaning;
  }

  /** Index of the next token that means something. */
  private skip(index: number): number {
    while (this.tokens[index]?.meaning.type === 'filler') index++;
    return index;
  }

  /** The last token before `i` that means something. */
  private previous(i: number): Meaning | undefined {
    let index = i - 1;
    while (this.meaning(index)?.type === 'filler') index--;
    return this.meaning(index);
  }

  /** True for the "5" in "at 5", and with "and" for the one in "4 and 5". */
  private follows(word: 'at' | 'to' | 'and' | 'on' | 'by', i: number): boolean {
    const previous = this.meaning(i - 1);
    return previous?.type === 'filler' && previous[word] === true;
  }

  /** True for the "5" in "5 on Friday". */
  private isBeforeOn(i: number): boolean {
    const next = this.meaning(i + 1);
    return next?.type === 'filler' && next.on === true;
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
        return token.digits.length === 4 || this.isMonth(this.skip(i + 1));
      default:
        return false;
    }
  }

  /** True for "this week", but not for "this Friday". */
  private isCurrent(i: number): boolean {
    const [relative, unit] = [this.meaning(i), this.meaning(this.skip(i + 1))];
    return relative?.type === 'relative' && relative.value === 0 && !relative.rolling && unit?.type === 'unit' && isContainer(unit.unit);
  }

  private isHours(i: number): boolean {
    const token = this.meaning(i);
    return token?.type === 'hourMark' || (token?.type === 'unit' && token.unit === 'hour');
  }

  private isMonth(i: number): boolean {
    const token = this.meaning(i);
    return token?.type === 'month' && !token.unit;
  }

  /** The ways to continue at a token, most likely first. */
  private stepsAt(i: number, e: Expression): Step[] {
    const token = this.tokens[i]!.meaning;
    switch (token.type) {
      case 'now':
        return free(e) ? [[i + 1, { ...e, now: true }]] : [];
      case 'relativeDay':
        // The Turkish "cumadan önceki gün" is the day before Friday, although "önceki gün" alone is the day before yesterday.
        if (token.days === -2 && isEnding(this.meaning(i - 1)) && !isBlank(e) && !e.time && e.deferred.length === 0) {
          return [[i + 1, { ...e, deferred: [{ type: 'shift', unit: 'day', amount: -1 }] }]];
        }
        // The "t" in "the 15t" is on its way to "th", and not today.
        if (this.meaning(i - 1)?.type === 'number' && !this.tokens[i]!.spaced && this.tokens[i]!.end - this.tokens[i]!.start === 1) return [];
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
        // The Italian "ore 9-11" and "alle 9.30" are about hours.
        if ((token.dotted || token.dashed) && this.follows('at', i)) return [];
        return token.dotted && this.options.preferClock ? [] : this.date(i + 1, e, token);
      case 'shortYear':
        return (e.month !== undefined || e.quarter !== undefined || e.half?.unit === 'year') && e.year === undefined && !e.period
          ? [[i + 1, { ...e, year: token.year, ...(token.year < 100 && { twoDigitYear: true }) }]]
          : [];
      case 'toDate':
        return free(e) ? [[i + 1, { ...e, toDate: token.unit }]] : [];
      case 'periodEdge': {
        const result = edgeOf(e, token.edge, token.unit);
        return result ? [[i + 1, result]] : [];
      }
      case 'starting': {
        // The Turkish "pazartesiden itibaren 2 hafta" has the length at the end.
        const amounts = free(e) || !isWhole(e) ? null : this.amounts(this.skip(i + 1), 1, true);
        return amounts ? [[amounts.next, { ...e, lasting: amounts.operations }]] : [];
      }
      case 'snap':
        // The dot in "Saturday at 3pm." only ends the sentence.
        if (e.time && ['time', 'clock', 'meridiem', 'hourMark'].includes(this.meaning(i - 1)?.type ?? '')) return [[i + 1, e]];
        return [[i + 1, operate(e, { type: 'snap' })]];
      case 'time':
        return this.dayPart(i, e, token);
      case 'meridiem':
        // "tomorrow am", but not "17 pm".
        if (token.seconds === undefined || hasTime(e) || !['relativeDay', 'weekday'].includes(this.meaning(i - 1)?.type ?? '')) return [];
        return this.dayPart(i, e, { type: 'time', seconds: token.seconds, part: true });
      case 'minutes':
        return this.minutes(i, e, token.value);
      case 'clock':
        return token.comma && !this.follows('at', i) && !(token.hour > 12 && this.isHours(i + 1)) ? [] : this.clock(i, e);
      case 'whole':
        return this.whole(i, e);
      case 'relative':
        return this.relative(i, e, token);
      case 'weekday':
        return this.weekday(i, e, token.weekday);
      case 'month':
        return this.month(i, e, token.month);
      case 'unit':
        return token.glued ? [] : this.unit(i, e, token.unit);
      case 'edge':
        return this.edge(i, e, token.edge);
      case 'ordinal':
        return this.ordinal(i, e, token.value, token.weekday);
      case 'half': {
        // "semestre pasado".
        const relative = this.relativeAt(i + 1);
        return relative ? half(relative.next, e, false, token.unit, relative.value) : [];
      }
      case 'quarterMark':
        return this.quarter(i, e);
      case 'sign':
      case 'ago':
        return this.prefixed(i, e, token.type === 'sign' ? token.value : token.type);
      case 'in':
        // The Turkish "bu hafta içinde" is before this week ends.
        if (token.suffix) return token.within && e.period?.offset === 0 && !e.period.bare && this.previous(i)?.type === 'unit' ? [[i + 1, { ...e, isUntil: true }]] : [];
        // "in 3 days" counts, but "in March" does not.
        const j = this.skip(i + 1);
        if (this.namesPeriod(j)) {
          // "3 days in June" does not say which ones.
          if (!e.isFromToday && free(e) && e.operations.some(({ type }) => type === 'shift')) return [];
          const steps: Step[] = [[i + 1, token.until || (token.within && this.isCurrent(j)) ? { ...e, isUntil: true } : e]];
          const unit = this.meaning(j);
          if (unit?.type === 'unit' && !unit.plural && unit.unit !== 'weekend' && !unit.short && j + 1 === this.tokens.length && free(e)) {
            if (token.within && (token.article || j > i + 1)) {
              // "within the week" is before it ends, unlike "within a week".
              if (isContainer(unit.unit)) steps.push(...this.period(j + 1, { ...e, isUntil: true }, unit.unit, 0));
              else if (unit.unit === 'day') steps.push([j + 1, { ...e, relativeDay: 0 }]);
            } else if (j === i + 1) {
              // Many languages have no article: the Polish "za tydzień" is in one week.
              steps.push([j + 1, { ...operate(e, { type: 'shift', unit: unit.unit, amount: 1 }), isFromToday: true, ...(token.within && { isWithin: true as const }) }]);
            }
          }
          return steps;
        }
        if (token.within && (token.until || token.by) && this.isHourOfDay(i + 1)) return [];
        // The Italian "entro il primo trimestre" is before it ends.
        const part = this.meaning(this.skip(j + 1));
        if (token.until && this.meaning(j)?.type === 'ordinal' && ((part?.type === 'unit' && isContainer(part.unit)) || part?.type === 'half')) return [[i + 1, { ...e, isUntil: true }]];
        return this.prefixed(i, e, 'in').map(([next, result]) => [next, token.within ? { ...result, isWithin: true } : result]);
      case 'number':
        return this.number(i, e, token);
      default:
        return [];
    }
  }

  private date(next: number, e: Expression, date: Extract<Meaning, { type: 'date' }>): Step[] {
    // "Fri, 5/17/2024" and "tomorrow, 5/16": a day next to a full date is checked, not refused.
    if (!free(e, 'weekday', 'relativeDay')) return [];
    // The "9-5" in "in 3 days 9-5" is no date, and neither is the one in "morgen 9-11", where "morgen" is no morning.
    if (date.dashed && date.year === undefined && (e.operations.length > 0 || (e.time?.part && e.time.isFirst))) return [];
    const result: Expression = { ...e, month: date.month };
    if (date.unusual) result.isUnusual = true;
    if (date.unusual && e.weekday !== undefined) result.isNear = true;
    if (date.unusual && date.dashed && date.day !== undefined && date.year === undefined) result.isDashed = true;
    if (date.day !== undefined) result.day = date.day;
    if (date.year !== undefined) result.year = date.year;
    if (date.twoDigitYear) result.twoDigitYear = true;
    return [[next, result]];
  }

  private setTime(next: number, e: Expression, time: Time): Step[] {
    if (e.endOfDay || e.instant !== undefined) return [];
    // The two in "from 9h to 11h" do not add up.
    if (e.operations.some(isElapsed)) return [];
    // The "2-4" in "2-4 in the afternoon" are hours, too.
    if (time.part && e.isDashed && e.day! <= 12) return [];
    const isFirst = free(e) && e.operations.length === 0 && { isFirst: true as const };
    if (!e.time) return [[next, { ...e, time: { ...time, ...isFirst } }]];
    const both = combine(e.time, time);
    return both ? [[next, { ...e, time: both }]] : [];
  }

  private time(next: number, e: Expression, hour: number, minute: number, second = 0): Step[] {
    return this.setTime(next, e, { hour, minute, second });
  }

  /** A time without am or pm next to it. */
  private unmarkedTime(
    next: number, e: Expression, hour: number, minute: number, second: number, padded: boolean, bare?: Time['bare'],
  ): Step[] {
    const isLoose = !padded && hour >= 1 && hour <= 12;
    const style = this.options.hour12 && isLoose ? 'open' : 'literal';
    return this.setTime(next, e, {
      hour, minute, second, style, ...(bare && { bare }), ...(isLoose && style === 'literal' && { isLoose }),
    });
  }

  private dayPart(i: number, e: Expression, { seconds, part, twelve }: Extract<Meaning, { type: 'time' }>): Step[] {
    // "heute und morgen" are two days and no morning.
    if (this.follows('and', i)) return [];
    const [hour, minute, second] = hms(seconds);
    // "tonight" and "Friday night", but not "Friday 2 at night".
    const ofDay = ['relativeDay', 'relative', 'weekday'].includes(this.previous(i)?.type ?? '');
    // "by midnight" is by the end of the day.
    const isNextDay = twelve && seconds === 0 && this.follows('by', i);
    return this.setTime(i + 1, e, {
      hour, minute, second, ...(part && { part }), ...(twelve && { twelve }), ...(part && ofDay && { ofDay }), ...(isNextDay && { isNextDay }),
    });
  }

  /** "half past 5" and "5 y media". */
  private minutes(i: number, e: Expression, value: number): Step[] {
    const { hour12 } = this.options;
    const { time } = e;
    // "midi et demi" is half past noon, and "mittag halb eins" is as well.
    if (time && !time.part && !(time.twelve && this.meaning(i + 1)?.type === 'number')) {
      const next = this.meaning(i + 1);
      // The Turkish "1 buçuk saat" is an hour and a half, not one more hour after half past one.
      if (next?.type === 'unit' && !next.at === !this.follows('at', i - 1) && next.unit === 'hour') return [];
      if ((time.twelve && value < 0) || time.minute !== 0 || time.second !== 0) return [];
      // "a las 3 y media p. m."
      const isMarked = next?.type === 'meridiem' && time.style !== undefined;
      const from = isMarked ? to24Hours(time.hour, next.pm) : time.hour;
      const [hour, minute] = hms((from * 60 + value) * 60);
      const { style, isLoose, ...exact } = time;
      return from < 0 || hour < 0 ? [] : [[isMarked ? i + 2 : i + 1, { ...e, time: { ...(isMarked ? exact : time), hour, minute } }]];
    }
    const j = this.skip(i + 1);
    const number = this.meaning(j);
    // "quarter to noon" and "five past midnight".
    if (number?.type === 'time' && number.twelve && !time && Math.abs(value) < 30) {
      const [hour, minute] = hms((number.seconds + value * 60 + 86_400) % 86_400);
      return this.time(j + 1, e, hour, minute);
    }
    if (number?.type !== 'number' || !(number.value >= 1 && number.value <= 24)) return [];
    const next = this.meaning(j + 1);
    if (next?.type === 'meridiem') {
      const [hour, minute] = hms((to24Hours(number.value, next.pm) * 60 + value) * 60);
      return this.time(j + 2, e, hour, minute);
    }
    const [hour, minute] = hms((number.value * 60 + value) * 60);
    const end = next?.type === 'hourMark' ? j + 2 : j + 1;
    // "halb eins" is half an hour past noon and not past midnight.
    return this.unmarkedTime(end, e, hour === 0 && (hour12 || number.value === 1) ? 12 : hour, minute, 0, false, next?.type === 'hourMark' ? undefined : 'at');
  }

  private clock(i: number, e: Expression): Step[] {
    const clock = this.meaning(i) as Extract<Meaning, { type: 'clock' }>;
    const next = this.meaning(i + 1);
    if (next?.type === 'meridiem') {
      return this.time(i + 2, e, to24Hours(clock.hour, next.pm), clock.minute, clock.second);
    }
    // "17:00 Uhr" and "a las 17:00 horas".
    const isMarked = next?.type === 'hourMark' || (next?.type === 'unit' && next.unit === 'hour' && !next.short);
    const end = isMarked ? i + 2 : i + 1;
    return this.unmarkedTime(end, e, clock.hour, clock.minute, clock.second, clock.padded);
  }

  /** What says which one is meant after a name: "Friday next", "vendredi prochain", "week after next". */
  private relativeAt(i: number): { next: number; value: Relative; coming?: true | undefined } | null {
    const token = this.meaning(i);
    if (token?.type === 'relative') return token.counts && this.countsDays(i + 1) ? null : { next: i + 1, value: token.value, coming: token.coming };
    if (token?.type !== 'after' && token?.type !== 'before') return null;
    // "week after next", but not "week after next Friday".
    const value = token.type === 'after' ? 1 : -1;
    const relative = this.meaning(i + 1);
    const following = this.meaning(this.skip(i + 2))?.type ?? '';
    if (relative?.type !== 'relative' || relative.value !== value || relative.coming) return null;
    if (['weekday', 'month', 'unit', 'number', 'quarterMark'].includes(following)) return null;
    return { next: i + 2, value: value === 1 ? 2 : -2 };
  }

  /** True for the "3 days" in "May last 3 days", where "last" belongs to them and not to May. */
  private countsDays(i: number): boolean {
    const unit = this.meaning(i + 1);
    return this.meaning(i)?.type === 'number' && unit?.type === 'unit' && (isContainer(unit.unit) || unit.unit === 'day' || unit.unit === 'workday');
  }

  /** "the whole week", "all of May" and "entire last month", or "mayo completo". */
  private whole(i: number, e: Expression): Step[] {
    const j = this.skip(i + 1);
    const next = this.meaning(j);
    if (!isBlank(e)) {
      const isPeriod = e.day === undefined && e.weekday === undefined && (e.month !== undefined || e.period !== undefined || e.quarter !== undefined || e.year !== undefined);
      return isPeriod && isWhole(e) && this.previous(i)?.type !== 'filler' ? [[i + 1, e]] : [];
    }
    const unit = this.meaning(this.skip(j + 1));
    // The Spanish "toda la semana que viene" is all of next week, and "the whole month of June" all of June.
    if (next?.type === 'unit' && isContainer(next.unit) && !next.plural) return [...(j + 1 < this.tokens.length ? [[i + 1, e] satisfies Step] : []), ...this.period(j + 1, e, next.unit, 0)];
    if (next?.type === 'unit') return [];
    const isNamed = this.isMonth(j) || next?.type === 'quarterMark' || (next?.type === 'number' && next.digits.length === 4) ||
      (next?.type === 'relative' && ((unit?.type === 'unit' && isContainer(unit.unit)) || unit?.type === 'month'));
    return isNamed ? [[i + 1, e]] : [];
  }

  /** "3 full months", "3 calendar months" and "3 mois complets", from the number on. */
  private wholeUnits(i: number): { next: number; unit: Unit; amount: number } | null {
    const number = this.meaning(i);
    const isBefore = this.meaning(i + 1)?.type === 'whole';
    const j = isBefore ? i + 2 : i + 1;
    const unit = this.meaning(j);
    const isAfter = this.meaning(j + 1)?.type === 'whole';
    if (number?.type !== 'number' || unit?.type !== 'unit' || !(isBefore || isAfter || unit.whole)) return null;
    if (unit.unit !== 'day' && (!isContainer(unit.unit) || unit.unit === 'weekend')) return null;
    return { next: isAfter ? j + 2 : j + 1, unit: unit.unit, amount: number.value };
  }

  private relative(i: number, e: Expression, { value, coming, rolling, nearby }: Extract<Meaning, { type: 'relative' }>): Step[] {
    const j = this.skip(i + 1);
    const next = this.meaning(j);
    const steps: Step[] = [];
    if (!rolling && next?.type === 'half') return half(j + 1, e, false, next.unit, value);
    if (value === 1 || value === -1) {
      // "last full week" and "past calendar month", but not "last full week of June".
      const unit = next?.type === 'whole' ? this.meaning(j + 1) : next;
      const isWhole = next?.type === 'whole' || (next?.type === 'unit' && next.whole);
      if (isWhole && unit?.type === 'unit' && isContainer(unit.unit) && !unit.plural) return this.period(next.type === 'whole' ? j + 2 : j + 1, e, unit.unit, value);
      const units = this.wholeUnits(next?.type === 'whole' ? j + 1 : j);
      if (units && Number.isInteger(units.amount)) return free(e) ? [[units.next, { ...e, span: { unit: units.unit, amount: value * units.amount, isWhole: true } }]] : [];
    }
    if (nearby && isEnding(this.meaning(i - 1)) && !isBlank(e) && !e.time && e.deferred.length === 0) {
      // The Turkish "1 hazirandan önceki cuma" is the Friday before June 1.
      if (next?.type === 'weekday') return [[j + 1, { ...e, deferred: [{ type: 'weekday', weekday: next.weekday, direction: value === 1 ? 1 : -1 }] }]];
      if (next?.type === 'unit' && next.unit === 'weekend') return [[j + 1, { ...e, deferred: [{ type: 'weekend', direction: value === 1 ? 1 : -1 }] }]];
      if (next?.type === 'unit' && next.unit !== 'hour' && next.unit !== 'minute') {
        return [[j + 1, { ...e, ...(isContainer(next.unit) && { isPeriod: true as const }), deferred: [{ type: 'shift', unit: next.unit, amount: value }] }]];
      }
    }
    // "last week and this month" are two periods, and not the last week of this month.
    if (!isBlank(e) && this.tokens.slice(0, i).findLast(({ meaning }) => meaning.type !== 'filler' || meaning.and)?.meaning.type === 'filler') return [];
    // "this and next week" is about two of them.
    if (this.tokens.slice(i + 1, j).some(({ meaning }) => meaning.type === 'filler' && meaning.and)) return [];
    // "the last of June" is not the last June, but its last day.
    const isOf = j > i + 1 && (next?.type === 'month' || next?.type === 'relative' || (next?.type === 'unit' && isContainer(next.unit)));
    if (value === -1 && !rolling && isOf) return [[i + 1, operate(e, { type: 'edge', edge: 'end' })]];
    // "last days" are more than one, but nobody knows how many.
    if (next?.type === 'unit' && next.plural && next.unit !== 'weekend') return [];
    // "past month" is what has just passed: up to now, and not the calendar month.
    if (rolling && next?.type === 'unit' && next.unit !== 'weekend') return span(j + 1, e, next.unit, value);
    if (value === 2 || value === -2) {
      if (next?.type === 'weekday') {
        if (free(e)) steps.push([j + 1, { ...e, weekday: next.weekday, weekdayRelative: value }]);
        // "the second to last Friday of May".
        if (value === -2) steps.push([j + 1, { ...operate(e, { type: 'nth', n: -2, of: next.weekday }), count: 'required' }]);
        return steps;
      }
      if (value === -2 && next?.type === 'unit' && (next.unit === 'day' || next.unit === 'workday')) {
        return [[j + 1, { ...operate(e, { type: 'nth', n: -2, of: next.unit }), count: 'required' }]];
      }
      return next?.type === 'unit' && isContainer(next.unit) ? this.period(j + 1, e, next.unit, value) : [];
    }
    const following = this.meaning(this.skip(j + 1));
    if (value === 0 && (next?.type === 'relative' || (next?.type === 'number' && following?.type === 'relative'))) {
      // "these last 7 days".
      return [[i + 1, e]];
    }
    if (next?.type === 'unit' && next.unit === 'month' && following?.type === 'month' && free(e)) {
      // "el próximo mes de junio".
      return [[this.skip(j + 1) + 1, { ...e, month: following.month, yearly: value }]];
    }
    if (next?.type === 'weekday') {
      if (free(e)) steps.push([j + 1, { ...e, weekday: next.weekday, weekdayRelative: coming ? 'coming' : value }]);
      // "last Friday before June 1" is the Friday before it.
      if (value === -1 && free(e) && following?.type === 'before' && !this.countsDays(this.skip(j + 1) + 1)) steps.push([j, e]);
      if (value === -1) steps.push([j + 1, { ...operate(e, { type: 'nth', n: -1, of: next.weekday }), count: 'required' }]);
    } else if (next?.type === 'month') {
      // "prossima sett" is next week in Italian.
      if (free(e, 'day', 'weekday') && !next.unit) steps.push([j + 1, { ...e, month: next.month, yearly: value }]);
    } else if (next?.type === 'number') {
      const unit = this.meaning(j + 1);
      // "el próximo 20 de mayo".
      if (following?.type === 'month' && free(e) && isSmall(next)) steps.push([j + 1, { ...e, day: next.value, yearly: value }]);
      // "last 3 days of June" and the Turkish "mayısın son 3 günü".
      const part = unit?.type === 'unit' && value === -1 ? slice(j + 2, e, unit.unit, 0, next.value, true) : [];
      const isNamed = part.length > 0 && (e.month !== undefined || e.period !== undefined);
      if (unit?.type === 'unit' && value !== 0 && !isNamed) steps.push(...span(j + 2, e, unit.unit, value * next.value));
      steps.push(...part);
      // "last 1h30m" and "next 1.5 weeks".
      const amounts = value !== 0 && free(e) ? this.amounts(j, value, true) : null;
      const [first, ...others] = (amounts?.operations ?? []) as Extract<Operation, { type: 'shift' }>[];
      if (amounts && first && (others.length > 0 || amounts.next > j + 2 || !Number.isInteger(first.amount) || (unit?.type === 'unit' && unit.unit === 'day' && first.unit === 'hour'))) {
        steps.push([amounts.next, { ...e, span: { unit: first.unit, amount: first.amount, others } }]);
      }
    } else if (next?.type === 'time') {
      // "this evening" and "last night".
      if (free(e) && value !== 1) steps.push(...this.dayPart(j, { ...e, relativeDay: value }, next));
    } else if (next?.type === 'quarterMark') {
      const quarter = this.numbered(j, 1);
      if (quarter !== null && free(e)) steps.push([j + 2, { ...e, quarter, yearly: value }]);
    } else if (next?.type === 'unit') {
      // "the last year and a half".
      const half = this.meaning(j + 1);
      if (value !== 0 && half?.type === 'minutes' && half.value === 30 && j + 2 === this.tokens.length && free(e) && next.unit !== 'weekend') {
        return [[j + 2, { ...e, span: { ...shift(next.unit, value * 1.5), others: [] } }]];
      }
      const count = this.numbered(j, next.unit === 'week' ? 2 : 1);
      // "next w5", but not "next week 5": the 5 could be anything there.
      if (count !== null && free(e) && (next.unit === 'quarter' || (next.unit === 'week' && next.short))) {
        steps.push([j + 2, { ...e, [next.unit]: count, yearly: value }]);
      }
      if (isContainer(next.unit)) {
        // "by next week" is over when that begins, but this week has begun.
        const isUntil = value === 0 && this.follows('by', i) && { isUntil: true as const };
        steps.push(...this.period(j + 1, { ...e, ...isUntil }, next.unit, value, coming && { coming }));
      } else if (next.unit === 'day' && value !== 0 && following && isSmall(following) && free(e)) {
        // "el próximo día 20".
        steps.push([this.skip(j + 1) + 1, { ...e, day: (following as Extract<Meaning, { type: 'number' }>).value, yearly: value }]);
      } else if (next.unit === 'workday' || next.unit === 'day') {
        // "next workday after Friday" and "last workday before June 1".
        if (next.unit === 'workday' && free(e) && ((value === 1 && following?.type === 'after') || (value === -1 && following?.type === 'before'))) steps.push([j, e]);
        if (value !== 0 && (next.unit === 'workday' || value === 1)) {
          steps.push([j + 1, { ...operate(e, { type: 'shift', unit: next.unit, amount: value }), count: 'forbidden' }]);
        }
        if (value === -1) {
          steps.push([j + 1, { ...operate(e, { type: 'nth', n: -1, of: next.unit }), count: 'required' }]);
        }
      } else if (value !== 0) {
        // "last hour".
        steps.push(...span(j + 1, e, next.unit, value));
      }
      if (value === -1 && next.unit === 'weekend') steps.push([j + 1, { ...operate(e, { type: 'nth', n: -1, of: 'weekend' }), count: 'required' }]);
      // "last week of June".
      if (value === -1 && isContainer(next.unit)) steps.push(...slice(j + 1, e, next.unit, 0, 1, true));
    }
    return steps;
  }

  /** The number right after a token, if it has at most so many digits: the 3 in "Q3". */
  private numbered(i: number, digits: number): number | null {
    const next = this.meaning(i + 1);
    return next?.type === 'number' && next.digits.length > 0 && next.digits.length <= digits ? next.value : null;
  }

  private period(
    next: number, e: Expression, unit: Container, offset: Relative, flags?: { bare?: true; coming?: true; isOpen?: true },
  ): Step[] {
    // "15th of next month", "Friday next week", "March next year", "Q3 next year", "week 12 next year".
    const compatible: Partial<Record<Container, (keyof Expression)[]>> = {
      week: ['weekday'],
      month: ['day', 'weekday'],
      year: ['day', 'month', 'weekday', 'quarter', 'week'],
    };
    if (!free(e, ...(compatible[unit] ?? []))) return [];
    if (e.weekdayRelative !== undefined || e.yearly !== undefined) return [];
    return [[next, { ...e, period: { unit, offset, ...flags } }]];
  }

  private weekday(i: number, e: Expression, weekday: number): Step[] {
    if (e.weekday !== undefined) return [];
    const steps: Step[] = [];
    // "tomorrow, Thursday" says the same thing twice.
    if (e.relativeDay !== undefined && free(e, 'relativeDay') && !e.time && e.operations.length + e.deferred.length === 0) return [[i + 1, { ...e, weekday }]];
    // The German "morgen Freitag" is a mistake on a Wednesday, and not the morning of a Friday.
    const previous = this.meaning(i - 1);
    if (previous?.type === 'time' && previous.isDay && e.time?.isFirst) return [];
    const relative = this.relativeAt(this.skip(i + 1));
    if (relative && free(e)) {
      steps.push([relative.next, { ...e, weekday, weekdayRelative: relative.coming ? 'coming' : relative.value }]);
    }
    // A weekday follows a day only when the month is known too, so "15 mar" is never "Tuesday the 15th".
    const allowed = e.day === undefined ? ['week', 'year', 'period'] : ['day', 'month', 'year', 'period'];
    if (free(e, ...(allowed as (keyof Expression)[])) && (e.day === undefined || e.month !== undefined || e.isNear)) {
      steps.push([i + 1, { ...e, weekday, ...(e.isUnusual && { isNear: true as const }) }]);
    }
    const j = this.skip(i + 1);
    const connector = this.meaning(j);
    if (!relative && free(e) && e.operations.length + e.deferred.length === 0 && !e.time) {
      const direction = connector?.type === 'before' ? -1 : connector?.type === 'after' && !connector.from ? 1 : null;
      if (direction) steps.push([j + 1, { ...e, deferred: [{ type: 'weekday', weekday, direction }] }]);
    }
    return steps;
  }

  private month(i: number, e: Expression, month: number): Step[] {
    if (!free(e, 'day', 'year', 'weekday', 'period', 'relativeDay')) return [];
    // The Portuguese "cinco e dez" is ten past five, and not in December.
    if (e.day !== undefined && this.follows('and', i)) return [];
    if (e.period && e.period.unit !== 'year') return [];
    const j = this.skip(i + 1);
    const next = this.meaning(j);
    const steps: Step[] = [];
    const isUnit = (this.meaning(i) as Extract<Meaning, { type: 'month' }>).unit;
    if (next?.type === 'relative' && e.year === undefined && e.period === undefined && isDirect(next.value) && !isUnit && !(next.counts && this.countsDays(j + 1))) {
      steps.push([j + 1, { ...e, month, yearly: next.value }]);
    }
    steps.push([i + 1, { ...e, month }]);
    return steps;
  }

  private unit(i: number, e: Expression, unit: Unit): Step[] {
    const j = this.skip(i + 1);
    const next = this.meaning(j);
    // "the month of June".
    if (unit === 'month' && next?.type === 'month' && this.previous(i)?.type !== 'number') return [[j, e]];
    // The Portuguese "a semana toda".
    if (next?.type === 'whole' && j === i + 1 && isBlank(e) && isContainer(unit)) return this.period(j + 1, e, unit, 0);
    const steps: Step[] = [];
    const relative = this.relativeAt(j);
    const isOf = isBlank(e) && j > i + 1 && !this.follows('at', j) && !this.follows('and', j) && !this.follows('on', j);
    if (relative && isOf && unit === 'week' && this.meaning(this.skip(relative.next))?.type === 'weekday') {
      // "week of next Monday" is about that Monday, and not about next week.
      steps.push([j, { ...e, weekOf: true }]);
    }
    const ofWeek = this.meaning(this.skip(j + 1));
    const nextWeek = this.meaning(j);
    if (unit === 'weekend' && isBlank(e) && nextWeek?.type === 'relative' && Math.abs(nextWeek.value) <= 1 && ofWeek?.type === 'unit' && ofWeek.unit === 'week') {
      // "weekend next week".
      steps.push([this.skip(j + 1) + 1, { ...operate(e, { type: 'nth', n: 1, of: 'weekend' }), period: { unit: 'week', offset: nextWeek.value } }]);
    }
    if (relative) {
      const { value, coming } = relative;
      if (isContainer(unit)) steps.push(...this.period(relative.next, e, unit, value, coming && { coming }));
      else if (unit === 'workday' && value !== 0) {
        steps.push([relative.next, { ...operate(e, { type: 'shift', unit, amount: value }), count: 'forbidden' }]);
      }
    }
    // "July 4 weekend" and "4th of July weekend".
    if (unit === 'weekend' && e.day !== undefined && this.hasNamedMonth(i, e) && !e.time && e.operations.length + e.deferred.length === 0) {
      steps.push([i + 1, { ...e, deferred: [{ type: 'weekend', direction: 0 }] }]);
    }
    // "20 mayıs haftası" is the week of May 20.
    if (unit === 'week' && e.day !== undefined && this.hasNamedMonth(i, e) && !e.time && !e.weekOf) steps.push([i + 1, { ...e, weekOf: true }]);
    // The 5 in "Friday next week at 5" is no week.
    // "week of the 20th" and the French "semaine du 20" are the one around that day.
    // "KW. 22".
    const isNumbered = this.tokens.slice(i + 1, j).every(({ meaning }) => meaning.type === 'filler' && meaning.mark) && this.previous(i)?.type !== 'relative';
    if (next?.type === 'number' && unit === 'week' && isNumbered && next.digits.length > 0 && next.digits.length <= 2) {
      if (free(e, 'weekday', 'year', 'period')) steps.push([j + 1, { ...e, week: next.value }]);
    }
    if (next?.type === 'number' && unit === 'quarter' && next.digits.length === 1 && free(e, 'year', 'period')) {
      steps.push([j + 1, { ...e, quarter: next.value }]);
    }
    // "el año 2023".
    if (next?.type === 'number' && unit === 'year' && next.digits.length === 4 && isPlausibleYear(next.value)) {
      return [[j, e]];
    }
    if (next?.type === 'edge') {
      const result = edgeOf(e, next.edge, unit);
      if (result) steps.push([j + 1, result]);
    }
    // "week of May 20".
    if (unit === 'week' && isOf) steps.push([j, { ...e, weekOf: true }]);
    if (unit === 'weekend' && isBlank(e)) {
      const direction = next?.type === 'before' ? -1 : next?.type === 'after' && !next.from ? 1 : next?.type === 'starting' ? 0 : null;
      if (direction !== null) return [...steps, [j + 1, { ...e, deferred: [{ type: 'weekend', direction }] }]];
      if (isOf) steps.push([j, { ...e, deferred: [{ type: 'weekend', direction: 0 }] }]);
    }
    if (isBlank(e) && (next?.type === 'starting' || (next?.type === 'edge' && next.edge === 'start'))) {
      // "week beginning May 20" begins on that day.
      steps.unshift([j + 1, { ...e, lasting: [{ type: 'shift', unit, amount: 1 }], isPeriod: true }]);
    }
    // "day after Friday" and "week from now" are one day and one week.
    if (next?.type === 'after' || next?.type === 'before') {
      const isPeriod = isContainer(unit) && !(next.type === 'after' && next.from) && isBlank(e);
      const flags = isPeriod ? { ...e, isPeriod: true as const } : e;
      steps.push(...this.connected(i + 1, flags, [{ type: 'shift', unit, amount: 1 }]));
    }
    // "days ago" does not say how many.
    if ((next?.type === 'ago' || next?.type === 'in') && unit !== 'weekend' && free(e) && !(this.meaning(i) as Extract<Meaning, { type: 'unit' }>).plural) {
      const amount = next.type === 'ago' ? -1 : 1;
      // The Turkish "ay içinde" is before the month ends.
      if (next.type === 'in' && next.within && isContainer(unit)) return this.period(i + 2, { ...e, isUntil: true }, unit, 0);
      if (next.type === 'in' && next.within && unit === 'day') return [[i + 2, { ...e, relativeDay: 0 }]];
      steps.push([i + 2, { ...operate(e, { type: 'shift', unit, amount }), isFromToday: true }]);
    }
    // The Portuguese "dia 20/05".
    if (next?.type === 'date' && next.day !== undefined && unit === 'day' && isBlank(e)) steps.push([j, e]);
    // "day 20", which is how some languages always put it.
    if (next?.type === 'ordinal' && unit === 'day' && !next.weekday && canTakeDay(e, true)) {
      steps.push([j + 1, { ...e, day: next.value, isOrdinal: true }]);
    }
    if (next?.type === 'number' && unit === 'day' && !this.follows('at', j) && !this.isBeforeOn(j) && (isSmall(next) || (!next.digits && next.value > 1 && Number.isInteger(next.value))) && canTakeDay(e) && !(this.options.preferHour && e.weekday !== undefined)) {
      steps.push([j + 1, { ...e, day: next.value }]);
    }
    if (unit === 'weekend') steps.push(...this.period(i + 1, e, unit, 0, { isOpen: true }));
    else if (isContainer(unit)) steps.push(...this.period(i + 1, e, unit, 0, { bare: true }));
    return steps;
  }

  private edge(i: number, e: Expression, edge: Edge): Step[] {
    const j = this.skip(i + 1);
    const next = this.meaning(j);
    // The Dutch "volgende week half 9" is about half past eight, and not about the middle of the week.
    if (edge === 'middle' && !isBlank(e) && next && isSmall(next) && !this.isMonth(this.skip(j + 1))) return [];
    const ofBase: Step = [i + 1, operate(e, { type: 'edge', edge })];
    if (next?.type !== 'unit') return [ofBase];
    const result = edgeOf(e, edge, next.unit);
    if (!result) return [ofBase];
    // "end of week 12" and "end of q3" are about that week and quarter, not about 12:00 and 3:00.
    const isNumbered = this.meaning(j + 1)?.type === 'number' && (next.unit === 'week' || next.unit === 'quarter');
    return isNumbered ? [ofBase, [j + 1, result]] : [[j + 1, result], ofBase];
  }

  private ordinal(i: number, e: Expression, n: number, isWeekday = false): Step[] {
    const j = this.skip(i + 1);
    const next = this.meaning(j);
    const spoken = this.spokenClock(i, e, n);
    if (spoken) return spoken;
    const steps: Step[] = [];
    // "first 40 days of June" is not the first of June and 40 days, and "first 9" is no first at nine, unlike "1st 9".
    const own = this.meaning(i);
    const isWritten = own?.type === 'ordinal' && own.digits;
    let isDay = !isWeekday;
    // Nothing stands in between: the Portuguese "segunda a sexta" is Monday to Friday and not the second Friday.
    if (next?.type === 'weekday' && j === i + 1) {
      // "first Monday after June 5" is just the Monday after it.
      if (n === 1 && ['before', 'after'].includes(this.meaning(this.skip(j + 1))?.type ?? '')) steps.push([j, e]);
      steps.push([j + 1, operate(e, { type: 'nth', n, of: next.weekday })]);
    } else if (next?.type === 'edge' && next.edge === 'middle' && j === i + 1) {
      // The Spanish "primera mitad" is a half.
      return [];
    } else if (next?.type === 'half') {
      return n <= 2 ? half(j + 1, e, n === 1, next.unit) : [];
    } else if (next?.type === 'unit') {
      if (next.unit === 'workday' || next.unit === 'day' || next.unit === 'weekend') {
        // "first weekend after June 5" and "first workday after June 5" are just the ones after it.
        if (n === 1 && next.unit !== 'day' && ['before', 'after'].includes(this.meaning(this.skip(j + 1))?.type ?? '')) steps.push([j, e]);
        // "July 4th weekend" is that of July 4, but "June 1st weekend" the first one.
        if (next.unit === 'weekend' && n > 3 && this.hasNamedMonth(i, e) && canTakeDay(e, true)) return [[i + 1, { ...e, day: n, isOrdinal: true }]];
        const counted = operate(e, { type: 'nth', n, of: next.unit });
        steps.push([j + 1, next.unit === 'weekend' ? { ...counted, count: 'required' } : counted]);
      } else if (next.unit === 'quarter' && free(e, 'year', 'period')) {
        steps.push([j + 1, { ...e, quarter: n }]);
      } else if (next.unit === 'week' && free(e, 'year', 'period', 'weekday') && (n > 5 || !isUnnamed(e) || j + 1 < this.tokens.length)) {
        // "first week" and "end of the second week" do not say of what.
        steps.push([j + 1, { ...e, week: n }]);
      }
      // "second week of June" and "first month of the year".
      if (isContainer(next.unit)) steps.push(...slice(j + 1, e, next.unit, n - 1, 1, false));
    } else if (next?.type === 'number' && n === 1) {
      // "first 3 days of June".
      const unit = this.meaning(j + 1);
      if (unit?.type === 'unit') steps.push(...slice(j + 2, e, unit.unit, 0, next.value, false));
      // In "June 1st 9-11", the first is that of June.
      if (unit ? unit.type === 'unit' && !['hour', 'minute'].includes(unit.unit) : isSmall(next) && e.month === undefined && j === i + 1 && !isWritten) isDay = false;
    }
    if (canTakeDay(e, true) && isDay) steps.push([i + 1, { ...e, day: n, isOrdinal: true }]);
    return steps;
  }

  private quarter(i: number, e: Expression): Step[] {
    const next = this.meaning(i + 1);
    if (next?.type !== 'number' || next.digits.length !== 1 || !free(e, 'year', 'period')) return [];
    return [[i + 2, { ...e, quarter: next.value }]];
  }

  /** Amounts after a sign, "in" or "ago". */
  private prefixed(i: number, e: Expression, prefix: 1 | -1 | 'in' | 'ago'): Step[] {
    // "3 - 5 days" is not the 3rd less five days.
    const isNumber = (e.day !== undefined && !e.isOrdinal) || e.time?.bare === 'alone';
    if (prefix === -1 && isNumber && free(e, 'day') && e.operations.length === 0) return [];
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
    // The Portuguese "antes das 18h" is no 18 hours ago.
    if (prefix === 'ago' && this.tokens.slice(i + 1, start).some(({ meaning }) => meaning.type === 'filler' && (meaning.at || meaning.hourly))) return steps;
    // The "m" in "now-15m" and "5pm +30m" stands for minutes, but not the one in "in 3m".
    const isTimed = typeof prefix === 'number' && (e.now === true || (e.time !== undefined && !e.time.part));
    const amounts = this.amounts(start, sign, true, isTimed);
    const token = this.meaning(i);
    if (token?.type === 'ago' && token.alone && !amounts && next?.type === 'unit' && !next.plural && !next.short && next.unit !== 'weekend' && isBlank(e) && i + 2 === this.tokens.length) {
      // The Czech "před týdnem" is a week ago.
      steps.push([i + 2, { ...operate(e, { type: 'shift', unit: next.unit, amount: -1 }), isFromToday: true }]);
    }
    if (!amounts) return steps;
    if (typeof prefix === 'number') {
      if (sign === -1 && this.isDash(i, e)) return steps;
      // "in 2 weeks - 3 weeks" does not go back to last week.
      const [before, after] = [e.operations[0], amounts.operations[0]];
      const isPair = e.isFromToday && before?.type === 'shift' && after?.type === 'shift' && before.unit === after.unit;
      if (sign === -1 && isPair && before.amount > 0 && before.amount < -after.amount) return steps;
      steps.push(...this.connected(amounts.next, e, amounts.operations));
      steps.push([amounts.next, operate(e, ...amounts.operations)]);
    } else {
      // "in 2 days' time" and the Swedish "för 2 dagar sedan" have a word on both sides.
      const last = this.meaning(amounts.next);
      const isDouble = prefix === 'in' ? last?.type === 'in' && last.suffix : prefix === 'ago' && last?.type === 'ago';
      const end = isDouble ? amounts.next + 1 : amounts.next;
      const [first] = amounts.operations;
      if (prefix === 'in' && e.weekday !== undefined && amounts.operations.length === 1 && first?.type === 'shift' && first.unit === 'day' && (first.amount === 8 || first.amount === 15)) {
        // The German "Freitag in 8 Tagen" and the French "vendredi dans 15 jours" count both Fridays.
        amounts.operations = [{ ...first, amount: first.amount - 1 }];
      }
      steps.push([end, { ...operate(e, ...amounts.operations), isFromToday: true }]);
    }
    return steps;
  }

  /** True for "17h", which is a time rather than an amount where a word can mean both "within" and "by". */
  private isHourOfDay(i: number): boolean {
    const [amount, unit] = [this.meaning(i), this.meaning(i + 1)];
    return amount?.type === 'number' && amount.value > 12 && amount.value < 24 && unit?.type === 'unit' && unit.mark === true;
  }

  /** True for a minus that is a dash: "14h-16h" where "h" marks times too, and "2024 Q1 - 2024 Q2". */
  private isDash(i: number, e: Expression): boolean {
    const unit = this.meaning(i + 2);
    if (this.isNumberedYear(i + 1)) return true;
    if (unit?.type !== 'unit' || !unit.mark) return false;
    const previous = this.meaning(i - 1);
    const isHour = previous?.type === 'unit' && previous.mark && this.meaning(i - 3)?.type !== 'sign';
    return isHour || previous?.type === 'number' || (e.time !== undefined && !e.time.part);
  }

  /** "3 days before X" and "2 weeks after X". */
  private connected(next: number, e: Expression, operations: Operation[]): Step[] {
    const connector = this.meaning(this.skip(next));
    if (connector?.type === 'starting') return isBlank(e) ? [[this.skip(next) + 1, { ...e, lasting: operations }]] : [];
    if (connector?.type !== 'before' && connector?.type !== 'after') return [];
    // The day that this counts from comes after it: "Friday 3 days before" says nothing.
    if (!free(e) || e.operations.length > 0) return [];
    const deferred = connector.type === 'before' ? negate(operations) : operations;
    const time = e.time && { time: { ...e.time, isWaiting: true as const } };
    const isAfter = connector.type === 'after' && !connector.from && { isAfter: true as const };
    return [[this.skip(next) + 1, { ...e, ...time, ...isAfter, deferred: [...e.deferred, ...deferred] }]];
  }

  /** One or more amounts in a row: "3d", "1y 2m", "1h30m". `isCounted` ones cannot be times: "in 1 hour 30". */
  private amounts(i: number, sign: number, isCounted = false, isTimed = false): { next: number; operations: Operation[] } | null {
    const operations: Operation[] = [];
    let previous: Unit | undefined;
    let start = i;
    for (;;) {
      if (previous) start = this.nextAmount(start);
      const number = this.meaning(start);
      // "2 and a half hours", and in Turkish "2 buçuk saat".
      const half = this.meaning(start + 1);
      const hasHalf = half?.type === 'minutes' && half.value === 30 && this.meaning(start + 2)?.type === 'unit';
      // "a half hour" is half of one.
      const isHalf = hasHalf && half.isHalf === true;
      const at = start + (hasHalf ? 2 : 1);
      const unit = this.meaning(at);
      if (number?.type !== 'number') {
        if (previous === 'hour' && number?.type === 'unit' && number.unit === 'quarter' && !number.short) {
          // The Turkish "bir saat çeyrek".
          operations.push({ type: 'shift', unit: 'minute', amount: sign * 15 });
          i = start + 1;
          break;
        }
        // "2 hours and a half", "un an et demi", but not "10 minutes ten past".
        // And the "half" in "in 2 weeks half past 9" belongs to the time.
        const isPast = number?.type === 'minutes' && half?.type === 'number' && half.digits !== '' && half.value <= 24;
        if (number?.type === 'minutes' && number.value > 0 && previous && !isPast && (previous !== 'minute' || number.value === 30)) {
          const amount = sign * number.value;
          operations.push(previous === 'hour' ? { type: 'shift', unit: 'minute', amount } : shift(previous, amount / 60));
          i = start + 1;
        }
        break;
      }
      i = start;
      if (previous === 'hour' && number.digits.length > 0 && number.value < 60 && unit?.type !== 'unit') {
        // "1h30" is an hour and a half, and so is "in 1 hour 30", but "9 h 30" is a time.
        const isGlued = number.digits.length === 2 && !this.tokens[i]!.spaced;
        const mark = this.meaning(i - 1);
        const isDuration = this.isDuration(mark);
        // Where "h" is no way to write a time, "1h 30" is an hour and a half too.
        const isSpaced = number.digits.length === 2 && mark?.type === 'unit' && mark.short && !mark.mark;
        const isMeant = isCounted || isDuration || isSpaced || unit?.type === 'ago' || unit?.type === 'in';
        const isOther = this.isMonth(this.skip(at)) || ['meridiem', 'hourMark', 'minutes'].includes(unit?.type ?? '');
        if (!isGlued && (!isMeant || isOther)) break;
        operations.push({ type: 'shift', unit: 'minute', amount: sign * number.value });
        i++;
        break;
      }
      if (unit?.type !== 'unit' || (unit.glued && this.tokens[at]!.spaced)) break;
      // In the Italian "sabato 18 ore 21" the hour comes after "ore", and nothing takes 18 hours.
      if (unit.at && ['number', 'clock'].includes(this.meaning(at + 1)?.type ?? '') && !this.minutesAt(at + 1)) break;
      if (previous === 'hour' && unit.unit === 'quarter' && number.value <= 3) {
        // "an hour and a quarter" and "an hour and three quarters".
        operations.push({ type: 'shift', unit: 'minute', amount: sign * 15 * number.value });
        i = at + 1;
        break;
      }
      // After hours, "m" can only mean minutes.
      const kind = (previous === 'hour' || isTimed) && unit.unit === 'month' && unit.short ? 'minute' : unit.unit;
      const amount = sign * (isHalf ? number.value / 2 : number.value + (hasHalf ? 0.5 : 0));
      operations.push({ ...shift(kind, amount), ...(kind === 'month' && unit.short && { isShort: true as const }) });
      previous = kind;
      i = at + 1;
      start = i;
    }
    return operations.length > 0 ? { next: i, operations } : null;
  }

  /** Skips the "and" in "2 weeks and 3 days" and the comma in "1 year, 2 months ago", but nothing in "2 weeks and Friday". */
  private nextAmount(i: number): number {
    const isFiller = (j: number, flag: 'and' | 'mark') => {
      const word = this.meaning(j);
      return word?.type === 'filler' && word[flag] === true;
    };
    const hasComma = isFiller(i, 'mark');
    let j = hasComma ? i + 1 : i;
    if (isFiller(j, 'and')) j++;
    const unit = this.meaning(j + 1);
    // The French "dans 2 jours, 17h" is about a time.
    const isAmount = unit?.type === 'unit' && !(hasComma && unit.mark) && (!hasComma || this.meaning(j)?.type === 'number');
    return isAmount ? j : i;
  }

  /** True for "hours", but not for the French "heures", which make a time of the number before it. */
  private isDuration(unit: Meaning | undefined): boolean {
    return unit?.type === 'unit' && !unit.mark && !unit.at && !unit.short;
  }

  /** The "30 min" in "17h 30 min", with or without an "and" in front of it. */
  private minutesAt(i: number): { next: number; value: number } | null {
    const word = this.meaning(i);
    if (word?.type === 'filler' && word.and) i++;
    const [number, unit] = [this.meaning(i), this.meaning(i + 1)];
    if (number?.type !== 'number' || !(number.value < 60) || unit?.type !== 'unit') return null;
    // The "m" in "17h30m" stands for minutes, too.
    const isMinute = unit.unit === 'minute' || (unit.unit === 'month' && unit.short && !this.tokens[i + 1]!.spaced);
    return isMinute ? { next: i + 2, value: number.value } : null;
  }

  /** The 30 in "at 9 30" and "a las 17 horas 30", but not that in "at 9 30 May". */
  private bareMinutes(i: number): { next: number; value: number } | null {
    const word = this.meaning(i);
    if (word?.type === 'filler' && word.and) i++;
    const number = this.meaning(i);
    if (number?.type !== 'number' || number.digits.length !== 2 || !(number.value < 60) || !this.tokens[i]!.spaced) return null;
    const [after, direct] = [this.meaning(this.skip(i + 1)), this.meaning(i + 1)];
    if (['month', 'unit', 'number', 'clock', 'date', 'hourMark', 'minutes'].includes(after?.type ?? '') || direct?.type === 'sign') return null;
    return { next: i + 1, value: number.value };
  }

  /** "at 9 30", "um 17 30" and "9 30 am". */
  private spacedClock(i: number, e: Expression, value: number, digits: string): Step[] {
    const minutes = digits.length > 0 && digits.length <= 2 && value <= 24 && this.meaning(i + 1)?.type === 'number' ? this.bareMinutes(i + 1) : null;
    if (!minutes) return [];
    const marker = this.meaning(minutes.next);
    // "May 9 10 am" is ten o'clock.
    if (marker?.type === 'meridiem' && (value < 1 || value > 12 || (minutes.value <= 12 && !this.follows('at', i)))) return [];
    if (marker?.type === 'meridiem') return this.time(minutes.next + 1, e, to24Hours(value, marker.pm), minutes.value);
    return this.unmarkedTime(minutes.next, e, value, minutes.value, 0, digits[0] === '0');
  }

  /** The Turkish "5'i 10 geçe" and "5'e çeyrek var" are ten past and a quarter to five. */
  private spokenClock(i: number, e: Expression, hour: number): Step[] | null {
    const j = this.skip(i + 1);
    const [minutes, mark] = [this.meaning(j), this.meaning(j + 1)];
    if (mark?.type !== 'minuteMark' || !(hour >= 1 && hour <= 24)) return null;
    const amount = minutes?.type === 'unit' && minutes.unit === 'quarter' ? 15 : minutes?.type === 'number' ? minutes.value : 60;
    if (!(amount < 60)) return null;
    const [exact, minute] = hms((hour * 60 + mark.value * amount) * 60);
    return this.unmarkedTime(j + 2, e, exact, minute, 0, false);
  }

  /** "17h30min" and "a las 8 horas 30 minutos", which are times unless they are counted: "1h30m", "2h 15min ago". */
  private spelledClock(i: number, e: Expression, { value, digits }: Extract<Meaning, { type: 'number' }>): Step[] {
    const mark = this.meaning(i + 1);
    const isMark = mark?.type === 'hourMark' || (mark?.type === 'unit' && mark.mark === true);
    if ((!isMark && !(mark?.type === 'unit' && mark.unit === 'hour')) || digits.length === 0 || digits.length > 2) return [];
    const minutes = this.minutesAt(i + 2) ?? (isMark || (mark.type === 'unit' && mark.at) ? null : this.bareMinutes(i + 2));
    if (!minutes || COUNTING.has(this.meaning(this.skip(minutes.next))?.type)) return [];
    // "17 horas e 30 minutos" is no length either.
    const isPlaced = this.follows('at', i) || this.options.preferHour || !free(e) || (mark.type === 'unit' && mark.clock === true && value > 12 && value < 24);
    if (!isPlaced && !(isMark && value >= 6)) return [];
    return this.unmarkedTime(minutes.next, e, value, minutes.value, 0, digits[0] === '0');
  }

  private number(i: number, e: Expression, token: Extract<Meaning, { type: 'number' }>): Step[] {
    const { value, digits } = token;
    const steps: Step[] = [];
    const next = this.meaning(i + 1);
    const spelled = this.spelledClock(i, e, token);
    if (spelled.length > 0) return spelled;
    const spoken = this.spokenClock(i, e, value);
    if (spoken) return spoken;

    if (next?.type === 'nthWorkday') {
      steps.push([i + 2, operate(e, { type: 'nth', n: value, of: 'workday' })]);
      return steps;
    }
    const isQuarter = next?.type === 'quarterMark' || (next?.type === 'unit' && next.unit === 'quarter' && next.short);
    const count = this.meaning(i + 2);
    if (isQuarter && digits.length === 2 && count?.type === 'number' && count.digits.length === 1 && !this.tokens[i + 1]!.spaced && !this.tokens[i + 2]!.spaced && free(e)) {
      // "24Q1".
      return [[i + 3, { ...e, quarter: count.value, year: value, twoDigitYear: true }]];
    }
    const isShort = !this.tokens[i + 1]?.spaced && count?.type === 'number' && (count.digits.length === 4 || (count.digits.length === 2 && !this.tokens[i + 2]!.spaced));
    if (digits.length === 1 && value <= 2 && isShort && free(e) && this.meaning(i + 3)?.type !== 'unit') {
      // The Portuguese "1S24" is the first half of 2024, and no week with a number behind it.
      if (next?.type === 'unit' && next.unit === 'week' && next.short) return [];
      if (next?.type === 'half' && next.unit === 'year') {
        return [[i + 3, { ...e, half: { isFirst: value === 1, unit: 'year' }, year: count.value, ...(count.digits.length === 2 && { twoDigitYear: true }) }]];
      }
    }
    if (isQuarter && digits.length === 1 && free(e)) {
      // "4Q2024", "4Q24" and the Spanish "4T 2024".
      const year = this.meaning(i + 2);
      const isLong = year?.type === 'number' && year.digits.length === 4 && isPlausibleYear(year.value);
      if (isLong) steps.push([i + 3, { ...e, quarter: value, year: year.value }]);
      const isYear = year?.type === 'number' && year.digits.length === 2 && (!this.tokens[i + 2]!.spaced || (year.value > 12 && i + 3 === this.tokens.length));
      if (isYear) {
        return [[i + 3, { ...e, quarter: value, year: year.value, twoDigitYear: true }]];
      }
    }
    if (next?.type === 'relative' && (next.value === 1 || next.value === -1)) {
      const unit = this.meaning(i + 2);
      if (unit?.type === 'unit' && this.meaning(i + 3)?.type === 'whole' && (unit.unit === 'day' || (isContainer(unit.unit) && unit.unit !== 'weekend')) && free(e) && Number.isInteger(value)) {
        return [[i + 4, { ...e, span: { unit: unit.unit, amount: next.value * value, isWhole: true } }]];
      }
      // "7 derniers jours" is a span, but "15 next month" is a day.
      if (unit?.type === 'unit' && unit.unit === 'month' && digits && (value > 12 || unit.singular)) return this.smallNumber(i, e, value, digits);
      // "2024 last quarter" is the last one of that year.
      const isYear = digits.length === 4 && isPlausibleYear(value) && unit?.type === 'unit' && isContainer(unit.unit);
      if (unit?.type === 'unit' && !isYear) {
        steps.push(...span(i + 3, e, unit.unit, next.value * value));
        if (next.value === -1) steps.push(...slice(i + 3, e, unit.unit, 0, value, true));
      }
    }
    if (next?.type === 'ordinal' && next.value === 1) {
      // "3 premiers jours de juin".
      const unit = this.meaning(i + 2);
      if (unit?.type === 'unit') steps.push(...slice(i + 3, e, unit.unit, 0, value, false));
    }

    if (digits.length === 4 && (e.month !== undefined || this.isNumberedYear(i))) return this.longNumber(i, e, digits);
    if (digits.length === 4 && this.isHours(i + 1)) {
      // "1700 hours", but not "in 1000 hours" and "1000 hours ago".
      const isCounted = [this.meaning(this.skip(i + 2)), this.meaning(i - 1)].some((word) => COUNTING.has(word?.type));
      if (!isCounted && value % 100 < 60 && value <= 2400) return this.unmarkedTime(i + 2, e, Math.floor(value / 100), value % 100, 0, true);
    }
    if (next?.type === 'unit' && next.unit === 'hour' && !next.short && Number.isInteger(value)) {
      // "a las 17 horas" is a time and "3 horas" an amount, but nobody waits for "17 horas".
      const isCounted = COUNTING.has(this.meaning(this.skip(i + 2))?.type);
      const part = this.meaning(this.skip(i + 2));
      const isClock = this.follows('at', i) || this.options.preferHour || (next.clock && value > 12 && value < 24) || (part?.type === 'time' && part.part && !part.isDay);
      // In the Italian "lunedì 20 ore 10" the hour comes after "ore".
      const isBeforeHour = next.at && ['number', 'clock'].includes(this.meaning(i + 2)?.type ?? '') && !this.minutesAt(i + 2);
      if (digits.length <= 2 && isClock && !isCounted && !isBeforeHour) steps.push(...this.unmarkedTime(i + 2, e, value, 0, 0, digits[0] === '0'));
    }
    // "May 20 week" does not count 20 weeks from May on.
    const isDayOfMonth = this.meaning(i - 1)?.type === 'month' && e.day === undefined && digits.length > 0 && digits.length <= 2;
    // The Portuguese "às 15 dia 17" is about the 17th.
    const last = this.meaning(i + 2);
    const isBeforeDay = next?.type === 'unit' && next.unit === 'day' && !next.plural && last !== undefined && isSmall(last) && (this.follows('at', i) || this.options.preferHour);
    // "a week last Friday" is the one before that.
    const isBeforeLast = next?.type === 'unit' && next.unit === 'week' && last?.type === 'relative' && last.value === -1 && !last.nearby && this.meaning(i + 3)?.type === 'weekday' && isBlank(e);
    const counted = isDayOfMonth || isBeforeDay ? null : this.amounts(i, isBeforeLast ? -1 : 1);
    // "2 weeks of July" does not say which ones.
    const small = counted ? this.meaning(counted.next) : undefined;
    const isPart = small?.type === 'filler' && !small.at && !small.on && !small.and && !small.by && !small.mark && isUnnamed(e) && counted !== null && this.isMonth(this.skip(counted.next));
    const amounts = isPart ? null : counted;
    if (amounts) {
      const afterwards = this.skip(amounts.next);
      const suffix = this.meaning(afterwards);
      // "17h30" is a time, "1h30m" an amount.
      const first = amounts.operations[0]!;
      const last = this.tokens[amounts.next - 1]!.meaning;
      if (
        amounts.operations.length === 2 && first.type === 'shift' && first.unit === 'hour' && last.type === 'number' && !this.isDuration(next) &&
        (next?.type !== 'unit' || next.mark || next.at || value >= 12)
      ) {
        steps.push(...this.time(amounts.next, e, value, last.value));
      }
      // The Turkish "2 hafta önceki cuma" is the Friday two weeks ago, and not two weeks after last Friday.
      if (suffix?.type === 'relative' && suffix.nearby) {
        const following = this.meaning(this.skip(afterwards + 1))?.type;
        const operations = suffix.value < 0 ? negate(amounts.operations) : amounts.operations;
        return isBlank(e) && (following === 'weekday' || following === 'unit') ? [[afterwards + 1, { ...operate(e, ...operations), isFromToday: true }]] : [];
      }
      // "the 2 weeks before June 5" are all of them, unlike "2 weeks before June 5".
      const article = this.meaning(i - 1);
      const isPeriod = article?.type === 'filler' && !article.on && !article.and && !article.by && !article.mark && isBlank(e) && !amounts.operations.some(isElapsed);
      steps.push(...this.connected(amounts.next, isPeriod ? { ...e, isPeriod: true } : e, amounts.operations));
      // "3 days in June" does not say which ones.
      if (suffix?.type === 'ago' || (suffix?.type === 'in' && (suffix.suffix || !this.namesPeriod(this.skip(afterwards + 1))))) {
        const operations = suffix.type === 'ago' ? negate(amounts.operations) : amounts.operations;
        const result = operate(e, ...operations);
        const isWithin = suffix.type === 'in' && suffix.within && { isWithin: true as const };
        // The Turkish "cumadan 3 gün önce" counts from Friday.
        const isBeforeDay = isBlank(e) && this.meaning(this.skip(afterwards + 1))?.type === 'weekday';
        const isFromToday = (isBeforeDay || !(suffix.type === 'in' && suffix.later)) && !(isEnding(this.meaning(i - 1)) && !isBlank(e));
        steps.push([afterwards + 1, { ...result, ...isWithin, ...(isFromToday && { isFromToday }) }]);
      }
      // Next to a time, "8 hours" is no amount: "this evening 8 h". The same goes for the two in "from 9h to 11h".
      if (!amounts.operations.some(isElapsed)) steps.push([amounts.next, operate(e, ...amounts.operations)]);
      // "2 hours" counts from now, but nobody knows what "2 hours tomorrow" does.
      else if (!e.time && !e.operations.some(isElapsed)) steps.push([amounts.next, { ...operate(e, ...amounts.operations), isElapsed: true }]);
    }
    // The "18" in "May 17 and 18" is not an hour. Only amounts are joined like that.
    if (this.follows('and', i)) return steps;

    if (next?.type === 'meridiem') {
      if (digits.length <= 2 && Number.isInteger(value)) steps.push(...this.time(i + 2, e, to24Hours(value, next.pm), 0));
      else if (digits.length <= 4 && digits) {
        const clock = compactClock(digits) as Extract<Meaning, { type: 'clock' }>;
        steps.push(...this.time(i + 2, e, to24Hours(clock.hour, next.pm), clock.minute));
      }
      return steps;
    }
    if (next?.type === 'hourMark') {
      // The other meaning of "uur" knows what "1 uur en 30 minuten" is.
      if (this.minutesAt(i + 2)) return steps;
      const minutes = this.meaning(i + 2);
      const isPadded = digits[0] === '0';
      // "11 Uhr 30", but not "11 Uhr 17 Mai".
      const isDay = this.tokens[i + 2]?.spaced && this.isMonth(this.skip(i + 3));
      // "20 Uhr 5" and "17h5" are five past, because nothing says that the 5 is a day.
      const isLast = i + 3 === this.tokens.length || ['relativeDay', 'to', 'and', 'until'].includes(this.meaning(i + 3)?.type ?? '');
      const isShort = minutes?.type === 'number' && minutes.digits.length === 1 && isLast;
      if (minutes?.type === 'number' && (minutes.digits.length === 2 || isShort || this.isMinutesWord(i + 2)) && !isDay) {
        steps.push(...this.unmarkedTime(i + 3, e, value, minutes.value, 0, isPadded));
      }
      // "5 o'clock pm".
      const half = this.meaning(i + 2);
      if (isShort) return steps;
      if (half?.type === 'meridiem') steps.push(...this.time(i + 3, e, to24Hours(value, half.pm), 0));
      else steps.push(...this.unmarkedTime(i + 2, e, value, 0, 0, isPadded));
      return steps;
    }

    if (!digits) {
      // "at five thirty" and "five thirty pm".
      const half = this.isMinutesWord(i + 1) ? (next as Extract<Meaning, { type: 'number' }>).value : null;
      const noon = this.meaning(i + 2);
      if (half !== null && half >= 10 && noon?.type === 'meridiem') return this.time(i + 3, e, to24Hours(value, noon.pm), half);
      // "ten thirty" can be nothing else.
      const isClock = half !== null && half % 5 === 0 && value >= 1 && value <= 12 && !e.time;
      if (half !== null && half >= 10 && value <= 24 && (this.follows('at', i) || this.options.preferHour || isClock)) {
        return this.unmarkedTime(i + 2, e, value, half, 0, false, 'at');
      }
      // "cinco de mayo", but not "a May".
      const month = this.skip(i + 1);
      if (this.isMonth(month) && Number.isInteger(value) && (value > 1 || month > i + 1) && canTakeDay(e, true)) {
        steps.push([i + 1, { ...e, day: value }]);
      }
      // "at five" and "eight in the evening", but not "tomorrow a": "a" is a number too.
      // In "from nine to eleven", nothing but the other half says that these are hours.
      const isHour = Number.isInteger(value) && (this.follows('at', i) || this.isNextToDay(i, e) || this.isNextToPart(i, e) || this.options.preferHour);
      // The Spanish "cinco y media" says it with the minutes.
      const isHalf = !isHour && next?.type === 'minutes' && next.value > 0 && value >= 1 && value <= 24 && this.meaning(i + 2)?.type !== 'unit';
      if (isHalf) return [...steps, ...this.unmarkedTime(i + 1, e, value, 0, 0, false, 'at')];
      if (isHour) steps.push(...this.joinedMinutes(i, e, value, digits), ...this.unmarkedTime(i + 1, e, value, 0, 0, false, 'at'));
      return steps;
    }
    steps.push(...(digits.length <= 2 ? this.smallNumber(i, e, value, digits) : this.longNumber(i, e, digits)));
    return steps;
  }

  /** True for the "2025" in "2025 Q3" and "2025 week 12". */
  private isNumberedYear(i: number): boolean {
    const year = this.meaning(i);
    const mark = this.meaning(i + 1);
    const isMark = mark?.type === 'quarterMark' || (mark?.type === 'unit' && (mark.unit === 'quarter' || mark.unit === 'week'));
    return isMark && year?.type === 'number' && isPlausibleYear(year.value) && this.meaning(i + 2)?.type === 'number';
  }

  /** True for the number in "tomorrow nine", "nine tomorrow" and the German "morgen neun", where nothing else follows. */
  private isNextToDay(i: number, e: Expression): boolean {
    const number = this.meaning(i);
    if (number?.type !== 'number' || number.value < 2 || number.value > 12 || !free(e, 'relativeDay')) return false;
    const last = this.tokens.length - 1;
    const comma = this.meaning(i - 1);
    if (this.meaning(comma?.type === 'filler' && comma.mark ? i - 2 : i - 1)?.type === 'relativeDay') return i === last || (i === last - 1 && this.meaning(last)?.type === 'meridiem');
    return i === 0 && last === 1 && this.meaning(last)?.type === 'relativeDay';
  }

  /** True for the "8" in "8 in the evening" and "this evening 8". */
  private isNextToPart(i: number, e: Expression): boolean {
    const next = this.meaning(this.skip(i + 1));
    const time = next?.type === 'time' ? next : undefined;
    const number = this.meaning(i);
    // "one in the morning", but not the "a" in "tonight a" and "a morning".
    const isArticle = number?.type === 'number' && number.value === 1 && !number.digits;
    if (isArticle && (e.time || this.meaning(i + 1)?.type !== 'filler')) return false;
    if (e.time?.part || time?.part) return true;
    // "12 noon".
    return number?.type === 'number' && number.value === 12 && (e.time?.twelve || time?.twelve) === true;
  }

  /** One or two digits: a day of the month, an hour, or a year. */
  private smallNumber(i: number, e: Expression, value: number, digits: string): Step[] {
    const { hour12 } = this.options;
    const next = this.meaning(this.skip(i + 1));
    // "lundi au 24" goes on until the 24th.
    const connector = this.meaning(i - 1);
    if (connector?.type === 'filler' && connector.day && (e.weekday !== undefined || e.relativeDay !== undefined)) return [];
    // The Turkish "5'e kadar" is about an hour, and "5'ine kadar" about a day.
    const ending = this.meaning(i + 1);
    const isUntil = ending?.type === 'filler' && ending.dative && (ending.dative === 'until' ? i + 2 === this.tokens.length : this.meaning(i + 2)?.type === 'filler' && i + 3 === this.tokens.length);
    if (isUntil && value <= 24 && free(e, 'weekday', 'relativeDay')) return this.unmarkedTime(i + 1, e, value, 0, 0, false, 'at');
    // "end of 2 weeks" is not the end of the week at two.
    const direct = this.meaning(i + 1);
    if (direct?.type === 'unit' && direct.plural && !direct.short && !direct.mark && !direct.at && direct.unit !== 'hour') return [];
    const steps: Step[] = [];
    const spaced = this.spacedClock(i, e, value, digits);
    const isMarked = spaced.length > 0 && this.meaning(i + 2)?.type === 'meridiem';
    if (isMarked) return spaced;
    // In "Friday 17 from 9 to 11", only the 9 is an hour.
    const preferHour = this.options.preferHour && !this.tokens.slice(i + 1).some(({ meaning }) => isSmall(meaning));
    // The Italian "fino alle 8 e 30".
    const joined = this.options.preferHour && isBlank(e) ? this.joinedMinutes(i, e, value, digits) : [];
    if (joined.length > 0) return joined;
    // The Turkish "öğlen 1" is an hour after noon.
    const isAfterNoon = e.time?.twelve === true && e.time.hour === 12 && this.meaning(i - 1)?.type === 'time' && next?.type !== 'month';
    // The French "midi 30".
    if (isAfterNoon && value >= 25 && value < 60 && value % 5 === 0) return [[i + 1, { ...e, time: { ...e.time!, minute: value, isExact: true } }]];
    // The German "morgen 9" is tomorrow at nine, and not the morning of the 9th.
    const before = this.previous(i);
    const isTomorrow = before?.type === 'time' && before.isDay === true && !this.follows('on', i);
    // The 30 in "Friday 5 30" is no day of a month that nobody has named.
    const isAfterHour = e.time !== undefined && !e.time.part && this.meaning(i - 1)?.type === 'number' && this.tokens[i]!.spaced;
    // The Italian "venerdì dopo le 17" and the Spanish "antes de las 5" are about hours.
    const article = this.meaning(i - 1);
    const isHourly = article?.type === 'filler' && article.hourly === true;
    const day = (isFull = false): Step[] => (!(isAfterHour && !isFull) && canTakeDay(e, isFull) && !(isTomorrow && !isFull) && !(isAfterNoon && value <= 3) && !isHourly ? [[i + 1, { ...e, day: value }]] : []);
    // The "ore" in the Italian "2 ore domani" is no "at", because no time comes after it.
    const at = this.meaning(i + 1);
    const isAmount = at?.type === 'filler' && at.at === true && !at.to && !at.on && !['number', 'clock', 'time'].includes(this.meaning(this.skip(i + 1))?.type ?? '');
    const hour = (bare: Time['bare'] = 'alone') =>
      isAmount ? [] : this.unmarkedTime(i + 1, e, value, 0, 0, digits[0] === '0', this.options.preferHour ? 'hour' : bare);

    // The 12 in "12 Wed, June 5" is an hour, because June has its day already.
    const month = next?.type === 'weekday' ? this.skip(i + 2) : -1;
    const dayOf = this.meaning(this.skip(month + 1));
    if (month > 0 && this.isMonth(month) && dayOf && isSmall(dayOf)) return hour('at');
    // "9 to 5 on June 3" and "at 5 June 3".
    if ((this.isBeforeOn(i) && (e.day !== undefined || !this.hasNamedMonth(i, e))) || (this.follows('at', i) && !this.follows('to', i))) {
      return spaced.length > 0 ? spaced : [...this.joinedMinutes(i, e, value, digits), ...hour('at')];
    }
    if (next?.type === 'month' && !next.unit) {
      const last = this.meaning(this.skip(i + 1) + 1);
      // The 5 in "9 to 5 June 3" can only be an hour, but the 4 in "4 July 9 to 5" is a day.
      const isDated = this.options.isBeforeDay && last !== undefined && isSmall(last) && value <= (hour12 ? 12 : 24);
      return this.options.preferHour && isDated ? [...hour(), ...day(true)] : day(true);
    }
    if (this.follows('at', i)) return spaced.length > 0 ? spaced : [...this.joinedMinutes(i, e, value, digits), ...hour('at')];
    // "15 minutes before 9".
    if (free(e) && e.deferred.some(isElapsed)) return hour('at');
    if (this.previous(i)?.type === 'month') {
      // "17 May 24" and "May 17", but never "May" at 17:00.
      if (e.day === undefined && !e.count && e.operations.some(({ type }) => type === 'nth')) {
        // "first Monday of June 5pm" and "first Monday of June 24" have their day already.
        return digits.length === 2 && value > 12 ? [...this.shortYear(i, e, value), ...hour('at')] : hour('at');
      }
      if (e.day === undefined && e.weekday === undefined && digits.length === 2 && this.options.years?.includes(value)) {
        return [...this.shortYear(i, e, value), ...day()];
      }
      if (e.day === undefined) return day();
      if (digits.length === 1) return [...spaced, ...hour()];
      return !preferHour && !this.isRatherHour(value, digits) ? [...spaced, ...this.shortYear(i, e, value)] : [...spaced, ...hour(), ...this.shortYear(i, e, value)];
    }
    // "por la mañana el 3" and "de manhã no dia 3".
    if (e.time?.part && free(e) && this.follows('on', i) && !this.follows('at', i) && next?.type !== 'time') return day();
    if (this.isNextToPart(i, e)) {
      // "el 17 por la tarde" and "vendredi 17 au soir" name a day, but "Freitag 8 abends" and "17 abends" an hour.
      const isNear = !e.time && value > 12 && e.weekday !== undefined && e.weekdayRelative === undefined && canTakeDay(e);
      const before = this.meaning(i - 1);
      const isNamed = !e.time && free(e) && (this.follows('on', i) || (before && 'onDay' in before && before.onDay));
      return isNear ? [[i + 1, { ...e, day: value, isNear: true }], ...hour(), ...day()] : isNamed ? [...day(), ...hour()] : [...hour(), ...day()];
    }
    // "June 1, 2" is on the way to "June 1, 2pm" or "June 1, 2024".
    const previous = this.meaning(i - 1);
    if (e.day !== undefined && e.month !== undefined && previous?.type === 'filler' && previous.mark && !this.options.preferHour && value <= 31) {
      // "June 15, 22" names two days rather than a year or an hour, but "June 15, 24" is this year.
      const { prefersPast, thisYear } = this.options;
      const isYear = digits.length === 2 && (prefersPast ? value <= thisYear : value >= thisYear - 1 && value <= thisYear + 2);
      return isYear ? this.shortYear(i, e, value) : [];
    }
    if (free(e) && hour12 && value <= 12 && this.follows('by', i) && !e.operations.length) return [...hour('at'), ...day()];
    // "Q3 24" and "H1 24".
    if ((e.quarter !== undefined || (e.half?.unit === 'year' && e.half.relative === undefined)) && digits.length === 2 && value > 12 && free(e, 'quarter')) return this.shortYear(i, e, value);
    if (e.weekday !== undefined && e.weekdayRelative === undefined && free(e, 'weekday')) {
      // "Fri 17" is a day if there is such a Friday soon, and otherwise a time if it can be one.
      // Between "from" and "to", hours go up to 24 everywhere: "jueves de 13 a 15".
      const isHour = !hour12 || this.options.preferHour || (value >= 1 && value <= 12);
      const near: Step[] = [[i + 1, { ...e, day: value, isNear: true }]];
      if (!this.options.allowTime) return [...near, ...day()];
      if (!isHour) return [...day(), ...spaced];
      if (spaced.length > 0) return [...near, ...spaced, ...hour()];
      if (!this.options.bareHours && !this.options.preferHour && !e.time) return [...day(), ...hour()];
      return preferHour ? [...hour(), ...near] : [...near, ...hour()];
    }
    if (e.day !== undefined && digits.length === 2 && this.hasNamedMonth(i, e)) {
      // "May 17 24" and "May 17, 24". In "Sept 5 10", nobody looks 14 years back for an appointment.
      return preferHour || this.isRatherHour(value, digits) ? [...spaced, ...hour(), ...this.shortYear(i, e, value)] : [...spaced, ...this.shortYear(i, e, value), ...hour()];
    }
    // "June 5 9 30".
    if (e.day !== undefined && this.hasNamedMonth(i, e)) return [...spaced, ...hour()];
    // "15 mar" is a date in Spanish, even though "mar" is short for Tuesday too.
    if (free(e) && next?.type === 'weekday' && !preferHour) {
      const near: Step[] = canTakeDay(e) ? [[i + 1, { ...e, day: value, isNear: true }]] : [];
      return [...near, ...hour(), ...day()];
    }
    // "March 17" is a day, and so is "17" on its own; "+1d 17" is a time.
    const isHourFirst = preferHour || (e.month === undefined && e.period === undefined && e.operations.length > 0);
    if (this.options.preferHour || e.relativeDay !== undefined) steps.push(...spaced);
    return isHourFirst ? [...steps, ...hour(), ...day()] : [...steps, ...day(), ...hour()];
  }

  /** True for the "dreißig" in "fünf Uhr dreißig": minutes in words, and nothing that counts something else. */
  private isMinutesWord(i: number): boolean {
    const minutes = this.meaning(i);
    return minutes?.type === 'number' && !minutes.digits && Number.isInteger(minutes.value) && minutes.value >= 5 && minutes.value < 60 && this.meaning(i + 1)?.type !== 'unit';
  }

  /** "alle 8 e 30", "a las 8 y 30" and "a las ocho y diez". */
  private joinedMinutes(i: number, e: Expression, value: number, digits: string): Step[] {
    const [and, minutes, after] = [this.meaning(i + 1), this.meaning(i + 2), this.meaning(this.skip(i + 3))];
    if (and?.type !== 'filler' || !and.and || minutes?.type !== 'number') return [];
    if (minutes.digits.length !== 2 && !this.isMinutesWord(i + 2)) return [];
    const isMarked = after?.type === 'unit' && after.unit === 'minute';
    if ((after?.type === 'unit' && !isMarked) || after?.type === 'month') return [];
    return this.unmarkedTime(isMarked ? this.skip(i + 3) + 1 : i + 3, e, value, minutes.value, 0, digits[0] === '0', 'at');
  }

  private isRatherHour(value: number, digits: string): boolean {
    return this.options.hour12 && !this.options.isPast && digits[0] !== '0' && value <= 12;
  }

  private hasNamedMonth(i: number, e: Expression): boolean {
    return e.month !== undefined && this.tokens.slice(0, i).some(({ meaning }) => meaning.type === 'month');
  }

  private shortYear(i: number, e: Expression, year: number): Step[] {
    return e.year === undefined && !e.period && e.yearly === undefined ? [[i + 1, { ...e, year, ...(year < 100 && { twoDigitYear: true }) }]] : [];
  }

  /** Three or more digits: a year, a date without separators, or a time without a colon. */
  private longNumber(i: number, e: Expression, digits: string): Step[] {
    if (digits.length <= 4 && (this.follows('at', i) || (free(e) && e.deferred.some(isElapsed)))) {
      const { hour, minute, padded } = compactClock(digits) as Extract<Meaning, { type: 'clock' }>;
      return this.unmarkedTime(i + 1, e, hour, minute, 0, padded);
    }
    const steps: Step[] = [];
    const isYear = digits.length === 4 && isPlausibleYear(Number(digits));
    const year = (): Step[] =>
      free(e, 'day', 'month', 'weekday', 'week', 'quarter', 'relativeDay') && e.yearly === undefined
        ? [[i + 1, { ...e, year: Number(digits) }]]
        : [];
    const wantsYear = !free(e) || e.operations.length > 0;
    if (isYear && wantsYear) steps.push(...year());
    const dates: Step[] = [];
    if (free(e, 'weekday') && e.weekdayRelative === undefined) {
      for (const date of compactDates(digits, this.options.order, this.options.shortOrder)) {
        if (date.type !== 'date') continue;
        // Four digits are only a date if they can be one; "1730" is a time and "2025" may be a year.
        if (digits.length === 4 && !couldBeDay(date.month, date.day!)) continue;
        // "Wed 1030" is only October 30 if that is close.
        const near = digits.length === 4 && e.weekday !== undefined ? { ...e, isNear: true as const } : e;
        dates.push(...this.date(i + 1, near, date));
      }
    }
    // The halves of "0830-1030" are hours if both can be.
    // "in 3 days 0930" and "eom 0930" have their day already.
    const isTimed = digits.length === 4 && e.operations.length > 0 && Number(digits.slice(0, 2)) < 24 && Number(digits.slice(2)) < 60;
    if (isTimed) dates.splice(0);
    if (!this.options.preferHour) steps.push(...dates);
    if (isYear && !wantsYear) steps.push(...year());
    // The "2024" in "May 17 2024" is never 20:24, not even if the weekday next to it is wrong.
    const isNamed = e.month !== undefined || e.day !== undefined || e.period !== undefined;
    // "last Friday of 2024", "Friday in 2025" and "last Friday of the year 2025".
    const before = this.meaning(i - 1);
    const isOf = (before?.type === 'filler' && !before.mark && !before.at) || before?.type === 'in' || (before?.type === 'unit' && before.unit === 'year');
    // "last Friday 2024" is no time either, but "last Friday 2030" could be one.
    const isRound = Number(digits) % 5 === 0;
    const isLast = e.weekdayRelative === -1 && !isRound;
    const isYearHere =
      isYear && (isNamed || isOf || isLast || (free(e) && !this.options.preferHour) || e.operations.some(({ type }) => type === 'edge'));
    // Nobody means 2:02 with "May 17 202", which is about to become a year.
    const isYearBegun = e.month !== undefined && /^(?:19|20)\d$/.test(digits);
    if (digits.length <= 4 && !isYearHere && !isYearBegun) {
      const clock = compactClock(digits) as Extract<Meaning, { type: 'clock' }>;
      steps.push(...this.unmarkedTime(i + 1, e, clock.hour, clock.minute, 0, clock.padded));
    }
    if (this.options.preferHour) steps.push(...dates);
    // "May 17 1730" is a time, but "May 17 1789" cannot be one.
    if (!isYear && this.hasNamedMonth(i, e) && /^[1-9]\d{3}$/.test(digits)) steps.push(...year());
    return steps;
  }
}

/** Half a day is 12 hours. */
function shift(unit: Unit, amount: number): Extract<Operation, { type: 'shift' }> {
  return unit === 'day' && !Number.isInteger(amount) ? { type: 'shift', unit: 'hour', amount: amount * 24 } : { type: 'shift', unit, amount };
}

/** True for hours and minutes, which move the time and not the day. */
function isElapsed(operation: Operation): boolean {
  return operation.type === 'shift' && (operation.unit === 'hour' || operation.unit === 'minute');
}

function isDirect(value: Relative): value is -1 | 0 | 1 {
  return value >= -1 && value <= 1;
}

/** True for one or two digits. */
function isSmall(meaning: Meaning): boolean {
  return meaning.type === 'number' && meaning.digits.length > 0 && meaning.digits.length <= 2;
}

function couldBeDay(month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

/** Hour, minute and second; the hour is negative before midnight. */
function hms(seconds: number): [number, number, number] {
  return [Math.floor(seconds / 3600), mod(Math.floor(seconds / 60), 60), mod(seconds, 60)];
}

function isContainer(unit: Unit): unit is Container {
  return unit === 'week' || unit === 'weekend' || unit === 'month' || unit === 'quarter' || unit === 'year';
}

/** True as long as there is nothing but a date. */
function isWhole(e: Expression): boolean {
  return !hasTime(e) && !e.slice && !e.half && !e.weekOf && !e.lasting && e.operations.length + e.deferred.length === 0;
}

/** True as long as nothing was read. */
function isBlank(e: Expression): boolean {
  return free(e) && isWhole(e);
}

/** True when nothing of the base is set, apart from the listed fields. */
/** True for nothing and for "end of": there is no date yet. */
function isUnnamed(e: Expression): boolean {
  return isBlank({ ...e, operations: e.operations.filter(({ type }) => type !== 'edge') });
}

function free(e: Expression, ...except: (keyof Expression)[]): boolean {
  return BASE_KEYS.every((key) => e[key] === undefined || except.includes(key));
}

function hasTime(e: Expression): boolean {
  return e.time !== undefined || e.endOfDay !== undefined;
}

function hasContent(e: Expression): boolean {
  return !free(e) || hasTime(e) || e.half?.unit !== undefined || e.operations.some(({ type }) => type !== 'snap');
}

/** Whether everything has found its place. A time needs a day: "next week 9am" and "2024 5" could be anything. */
function isClear(e: Expression): boolean {
  if (e.deferred.some(({ type }) => type === 'weekday' || type === 'weekend') && free(e)) return false;
  if (!e.time || e.operations.length > 0) return true;
  if (free(e)) return !e.time.isWaiting;
  if (e.weekday !== undefined || e.relativeDay !== undefined || e.now) return true;
  if (e.day === undefined) return false;
  if (e.time.bare !== 'alone') return true;
  return !e.time.isFirst && (e.month !== undefined || e.period !== undefined || e.isOrdinal === true);
}

/**
 * Whether a day of the month fits. After "tomorrow" and "next Friday" it only does if it is unmistakably one, as
 * in "tomorrow, May 16" and "next Friday the 24th".
 */
function canTakeDay(e: Expression, isFull = false): boolean {
  if (e.day !== undefined) return false;
  if ((e.weekdayRelative !== undefined || e.relativeDay !== undefined) && !isFull && e.month === undefined) return false;
  if (e.yearly !== undefined && e.month === undefined) return false;
  // Turkish has "of the month" before the day.
  if (e.period && ((e.period.bare && !isFull) || (e.period.unit !== 'month' && e.month === undefined))) return false;
  return free(e, 'month', 'weekday', 'year', 'period', 'relativeDay') && (e.year === undefined || e.month !== undefined);
}

/** Makes a part of the day exact: "8 in the evening", "tomorrow morning at 9", "tonight 8pm", "12 noon". */
function combine(a: Time, b: Time): Time | null {
  const first = a.isFirst && { isFirst: true as const };
  if (!a.part && !b.part) {
    const [twelve, number] = a.twelve ? [a, b] : [b, a];
    // The 24 in "Friday 24 at noon" is a day.
    const isTwelve = [0, 12, ...(twelve.hour === 12 ? [] : [24])].includes(number.hour) && number.minute === 0 && !number.twelve && !number.isExact;
    if (twelve.twelve && twelve.hour === 12 && twelve.minute === 0 && !isTwelve && !number.twelve && !number.isExact) {
      // "morgen Mittag um 12:30", "Mittag 13 Uhr" and the Turkish "öğlen 1".
      const hour = number.hour <= 3 && number.hour > 0 && number.style ? number.hour + 12 : number.hour;
      return hour >= 11 && hour <= 15 ? { hour, minute: number.minute, second: number.second, isExact: true, ...first } : null;
    }
    if (!twelve.twelve || !isTwelve) return null;
    const { hour, minute, second } = twelve;
    return { hour, minute, second, twelve: true, isExact: true, ...first };
  }
  const [part, exact] = a.part ? [a, b] : [b, a];
  // "ce soir à 9h du soir" says the same thing twice.
  if (!exact.part && exact.isExact && !exact.twelve) {
    const isWithin = part.hour >= 18 ? exact.hour >= part.hour - 3 || exact.hour < 6 : part.hour < 12 ? exact.hour <= 12 : exact.hour >= 12 && exact.hour < 20;
    return isWithin ? exact : null;
  }
  if (exact.part) return null;
  const { minute, second, style } = exact;
  // Without am and pm, the 12 in "tonight at 12" is midnight.
  const hour = part.hour >= 18 && style && exact.hour === 12 ? 0 : exact.hour;
  const earliest = part.hour < 12 ? 0 : part.hour - 3;
  // "9 to 12 in the morning" ends at noon.
  const latest = part.hour < 12 ? 12 : 23;
  const hours = style && hour >= 1 && hour < 12 ? [hour, hour + 12] : [hour];
  const found = hours.find((candidate) => candidate >= earliest && candidate <= latest);
  if (found !== undefined) return { hour: found, minute, second, isExact: true, ...first };
  // "tonight at 2" is on the next day already, but "2 at night" is an early hour.
  if (part.hour < 18 || hour % 24 >= 6) return null;
  const isNextDay = (part.ofDay || hour % 24 === 0) && { isNextDay: true as const };
  return { hour: hour % 24, minute, second, isExact: true, ...isNextDay, ...first };
}

function operate(e: Expression, ...operations: Operation[]): Expression {
  return { ...e, operations: [...e.operations, ...operations] };
}

function edgeOf(e: Expression, edge: Edge, unit: Unit): Expression | null {
  if (unit === 'day') {
    if (hasTime(e)) return null;
    return edge === 'end' ? { ...e, endOfDay: true } : { ...e, time: { hour: edge === 'middle' ? 12 : 0, minute: 0, second: 0 } };
  }
  return isContainer(unit) ? operate(e, { type: 'edge', edge, unit }) : null;
}

function span(next: number, e: Expression, unit: Unit, amount: number): Step[] {
  return free(e) && Number.isInteger(amount) && unit !== 'weekend' ? [[next, { ...e, span: { unit, amount } }]] : [];
}

/** True for the Turkish "-dan", which means "from". */
function isEnding(meaning: Meaning | undefined): boolean {
  return meaning?.type === 'filler' && meaning.ending === true;
}

/** Weekends are no part to count with, and neither are hours. */
function slice(next: number, e: Expression, unit: Unit, skip: number, count: number, fromEnd: boolean): Step[] {
  const isPart = !['weekend', 'hour', 'minute'].includes(unit) && Number.isInteger(count) && count > 0;
  return isPart && !e.slice && !e.half && !e.weekOf && e.operations.length === 0 ? [[next, { ...e, slice: { unit, skip, count, fromEnd } }]] : [];
}

function half(next: number, e: Expression, isFirst: boolean, unit: 'month' | 'year' | undefined, relative?: Relative): Step[] {
  return isWhole(e) ? [[next, { ...e, half: { isFirst, unit, ...(relative !== undefined && { relative }) } }]] : [];
}

export function negate(operations: Operation[]): Operation[] {
  return operations.map((operation) =>
    operation.type === 'shift' ? { ...operation, amount: -operation.amount } : operation,
  );
}

/** Returns -1, which no time accepts, for an hour that does not go with am or pm: 13pm. */
function to24Hours(hour: number, pm: boolean): number {
  if (hour < 1 || hour > 12) return -1;
  return (hour % 12) + (pm ? 12 : 0);
}
