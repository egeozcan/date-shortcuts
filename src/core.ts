/** The engine: options, limits and the public methods. */

import {
  MAX_DAY, fromEpochDay, toEpochDay, isoDate, parseIsoDate, type EpochDay, type SnapDirection, type WorkCalendar,
} from './calendar';
import { DateShortcutError } from './errors';
import { pointOn, type Context, type Point, type Prefer } from './evaluate';
import { epochDayOf, Formatter, toDateResult, toMs } from './format';
import { MAX_STEPS } from './grammar';
import { lex, type Lexeme } from './lexer';
import { regionalize, type DayPart, type Locale } from './locale';
import { isWhole, isSplitRange, readDate, readRange, type RangeReading, type Reading, type ReadOptions } from './read';
import { Suggester, type Session } from './suggest';
import type {
  DateResult, DateShortcuts, DateShortcutsOptions, FormatOptions, ParseResult, RangeResult, SuggestOptions, Suggestion,
} from './types';
import { createVocabulary, type Times, type Vocabulary } from './vocabulary';
import { resolveTimeZone, toInstant, toWallClock } from './zone';

const DAY_PARTS: Record<DayPart, string> = {
  morning: '09:00',
  noon: '12:00',
  afternoon: '15:00',
  evening: '18:00',
  night: '20:00',
  midnight: '00:00',
  endOfDay: '23:59',
};

type LocaleResolver = (locale: string | Locale | undefined) => Locale;

function parseTimeOption(name: string, value: string): number {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  const [hour, minute, second] = [Number(match?.[1]), Number(match?.[2]), Number(match?.[3] ?? 0)];
  if (!match || hour > 23 || minute > 59 || second > 59) {
    throw new RangeError(`${name}: "${value}" is not a time such as "09:00".`);
  }
  return hour * 3600 + minute * 60 + second;
}

function oneOf<T extends string>(name: string, value: T | undefined, allowed: readonly T[]): T {
  if (value === undefined) return allowed[0]!;
  if (!allowed.includes(value)) throw new RangeError(`${name}: "${value}" is not one of ${allowed.join(', ')}.`);
  return value;
}

function createCalendar({ weekend = [6, 0], holidays }: DateShortcutsOptions): WorkCalendar {
  const days = new Set(weekend);
  if ([...days].some((day) => !Number.isInteger(day) || day < 0 || day > 6) || days.size > 6) {
    throw new RangeError('weekend: expected up to six days of the week, 0 (Sunday) to 6 (Saturday).');
  }
  if (holidays === undefined) return { weekend: days, isHoliday: null };
  if (typeof holidays === 'function') {
    return { weekend: days, isHoliday: (day) => holidays(isoDate(day)) };
  }
  const dates = new Set<EpochDay>();
  for (const holiday of holidays) {
    const day = parseIsoDate(holiday);
    if (day === null) throw new RangeError(`holidays: "${holiday}" is not a date such as "2024-12-25".`);
    dates.add(day);
  }
  return { weekend: days, isHoliday: (day) => dates.has(day) };
}

/** Options that change neither the words nor the way dates are written. */
const LIGHT: ReadonlySet<string> = new Set<keyof DateShortcutsOptions>(['min', 'max', 'allowTime', 'checkWeekday', 'now', 'prefer']);

/** All options that there are; the compiler complains about a missing one. */
const OPTIONS = Object.keys({
  locale: 0, timeZone: 0, now: 0, prefer: 0, defaultTime: 0, allowTime: 0, min: 0, max: 0, checkWeekday: 0, shortcuts: 0, holidays: 0,
  weekend: 0, weekStart: 0, snap: 0, dayParts: 0,
} satisfies Record<keyof DateShortcutsOptions, 0>);

/** What can stand next to "Wed" and "15" in a text that is about the days ahead. */
const SHORT_DATE: ReadonlySet<string> = new Set(['weekday', 'number', 'ordinal', 'filler', 'clock', 'time', 'meridiem', 'hourMark', 'sign', 'to']);

const METHODS = ['parse', 'safeParse', 'parseRange', 'safeParseRange', 'suggest', 'suggestRange', 'format', 'hint', 'with'] as const;

class Engine implements DateShortcuts {
  readonly locale: Locale;
  readonly timeZone: string;
  private readonly options: DateShortcutsOptions;
  private readonly vocabulary: Vocabulary;
  private readonly calendar: WorkCalendar;
  private readonly prefer: Prefer;
  private readonly snap: SnapDirection;
  private readonly weekStart: number;
  private readonly defaultTime: number | null;
  private readonly endOfDay: number;
  private readonly allowTime: boolean;
  private readonly formatter: Formatter;
  private readonly suggester: Suggester;

  private limits: { key: string; min: Point | null; max: Point | null } | undefined;

  constructor(
    options: DateShortcutsOptions,
    private readonly resolveLocale: LocaleResolver,
    /** An engine with the same words, which need not be prepared again. */
    base?: Engine,
  ) {
    // Frameworks and JSON have null where nothing is set.
    options = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== null && value !== undefined));
    const unknown = Object.keys(options).find((name) => !OPTIONS.includes(name));
    if (unknown) throw new TypeError(`${unknown}: there is no such option.`);
    // An iterator can only be read once, but `with` needs the holidays again.
    if (options.holidays && typeof options.holidays !== 'function') options = { ...options, holidays: [...options.holidays] };
    this.options = options;
    for (const name of METHODS) {
      // Makes `const { parse } = createDateShortcuts()` work.
      Object.defineProperty(this, name, { value: (this[name] as (...args: unknown[]) => unknown).bind(this) });
    }
    const locale = resolveLocale(options.locale);
    const { defaultTime, weekStart = locale.weekStart, shortcuts = {}, dayParts = {} } = options;
    const times = {} as Times;
    for (const part of Object.keys(DAY_PARTS) as DayPart[]) {
      times[part] = parseTimeOption(`dayParts.${part}`, dayParts[part] ?? DAY_PARTS[part]);
    }
    if (!Number.isInteger(weekStart) || weekStart < 0 || weekStart > 6) {
      throw new RangeError('weekStart: expected 0 (Sunday) to 6 (Saturday).');
    }
    this.locale = locale;
    this.timeZone = resolveTimeZone(options.timeZone);
    this.calendar = createCalendar(options);
    this.prefer = oneOf('prefer', options.prefer, ['future', 'past', 'nearest', 'current']);
    this.snap = oneOf('snap', options.snap, ['nearest', 'next', 'previous']);
    this.weekStart = weekStart;
    this.defaultTime = defaultTime ? parseTimeOption('defaultTime', defaultTime) : null;
    this.endOfDay = times.endOfDay;
    this.allowTime = options.allowTime ?? true;
    if (!this.allowTime && this.defaultTime !== null) {
      throw new RangeError('defaultTime: has no use when allowTime is false.');
    }
    this.vocabulary = base?.vocabulary ?? createVocabulary(locale, shortcuts, times);
    this.formatter = base?.formatter ?? new Formatter(locale, (text) => {
      const reading = attempt(() => this.readAnything(text));
      if (!reading.ok) return null;
      const { start, end } = reading.value;
      return [start, end].map((point) => toDateResult(point, 'minute', this.timeZone).iso) as [string, string];
    });
    this.suggester = base?.suggester ?? new Suggester(locale, this.vocabulary, Object.keys(shortcuts));

    // Mistakes in the options should surface here, not when the first user types something.
    const context = this.context();
    for (const [name, value] of base ? [] : Object.entries({ ...locale.shortcuts, ...shortcuts })) {
      if (typeof value !== 'string') continue;
      // Those of a locale can be parts of a phrase, so only their words are checked.
      const reading = attempt<unknown>(() => (name in shortcuts ? this.readAnything(name) : this.lex(name, context)));
      if (!reading.ok) {
        throw new RangeError(`shortcuts: "${name}" stands for "${value}", which is not a date: ${reading.error.message}`);
      }
    }
    const { min, max } = this.limitsAt(context);
    // "today" may well pass a fixed maximum one day, which is no reason to throw.
    const isFixed = [options.min, options.max].every((limit) => typeof limit === 'string' && /\d{4}/.test(limit));
    if (min && max && isFixed && (min.seconds === null || max.seconds === null ? min.day > max.day : min.instant > max.instant)) {
      throw new RangeError(`min: "${options.min}" is after max, "${options.max}".`);
    }
  }

  private context(): Context {
    const { now = Date.now } = this.options;
    const current = Number(typeof now === 'function' ? now() : now);
    if (!Number.isFinite(current)) throw new RangeError('now: this is not a valid date.');
    const instant = Math.floor(current / 60_000) * 60_000;
    const wall = toWallClock(instant, this.timeZone);
    return {
      now: instant,
      today: wall.day,
      nowSeconds: wall.seconds,
      timeZone: this.timeZone,
      weekStart: this.weekStart,
      calendar: this.calendar,
      snap: this.snap,
      prefer: this.prefer,
      defaultTime: this.defaultTime,
      endOfDay: this.endOfDay,
      ignoresWeekday: this.options.checkWeekday === false,
    };
  }

  private readOptions(input: string, allowTime = this.allowTime): ReadOptions {
    const { order, shortOrder, dayAfterMonth } = this.vocabulary;
    const { hour12, bareHours } = this.locale;
    return { input, order, shortOrder, dayAfterMonth, hour12, bareHours, allowTime, isPast: this.prefer === 'past', budget: { steps: MAX_STEPS } };
  }

  /** Reads a date or a range, whatever the options allow. */
  private readAnything(input: string): RangeReading {
    const context = this.context();
    const reading = readRange(this.lex(input, context), { ...context, defaultTime: null }, this.readOptions(input, true));
    if (reading instanceof DateShortcutError) throw reading;
    return reading;
  }

  private lex(given: string, context: Context): Lexeme[] {
    const input = String(given ?? '');
    const lexemes = lex(input, { vocabulary: this.vocabulary, today: () => isoDate(context.today) });
    if (lexemes.length === 0) throw new DateShortcutError('empty', 'Nothing was typed.', input);
    return lexemes;
  }

  /** Resolves `min` or `max`. Relative limits move along with the current time. */
  private limit(name: 'min' | 'max', value: string, context: Context): Point | null {
    if (value === '') return null;
    let reading: RangeReading | DateShortcutError;
    try {
      reading = readRange(this.lex(value, context), { ...context, defaultTime: null }, this.readOptions(value, true));
    } catch (error) {
      if (!(error instanceof DateShortcutError)) throw error;
      reading = error;
    }
    if (reading instanceof DateShortcutError) {
      throw new RangeError(`${name}: "${value}" is not a date: ${reading.message}`);
    }
    return name === 'min' ? reading.start : reading.end;
  }

  private limitsAt(context: Context): { min: Point | null; max: Point | null } {
    const [min, max] = [this.options.min, this.options.max].map((limit) => String((typeof limit === 'function' ? limit() : limit) ?? ''));
    const key = `${context.now} ${min} ${max}`;
    if (this.limits?.key !== key) {
      this.limits = { key, min: this.limit('min', min!, context), max: this.limit('max', max!, context) };
    }
    return this.limits;
  }

  /** Where the future is out of reach, "this week" ends today, and where the past is, it starts today. */
  private clamp(reading: RangeReading | Reading, context: Context): void {
    const { today } = context;
    const { startsWhole, endsWhole } = 'precision' in reading ? { startsWhole: isWhole(reading), endsWhole: isWhole(reading) } : reading;
    if (!startsWhole && !endsWhole) return;
    const { min, max } = this.limitsAt(context);
    if (reading.start.day > today || reading.end.day < today) return;
    if (startsWhole && min?.day === today && reading.start.day < today) reading.start = min;
    if (endsWhole && max?.day === today && reading.end.day > today) reading.end = max;
  }

  private checkLimits({ start, end }: RangeReading, context: Context, input: string): void {
    const below = (point: Point, limit: Point) =>
      limit.seconds === null ? point.day < limit.day : endInstant(point, context) < limit.instant;
    const above = (point: Point, limit: Point) =>
      limit.seconds === null ? point.day > limit.day : point.instant > limit.instant;
    const { min, max } = this.limitsAt(context);
    if (min && below(start, min)) {
      const limit = this.format(toDateResult(min, 'day', this.timeZone));
      throw new DateShortcutError('too_early', `The earliest date is ${limit}.`, input, 0, input.length, limit);
    }
    if (max && above(end, max)) {
      const limit = this.format(toDateResult(max, 'day', this.timeZone));
      throw new DateShortcutError('too_late', `The latest date is ${limit}.`, input, 0, input.length, limit);
    }
  }

  parse(input: string): DateResult {
    const context = this.context();
    try {
      return this.dateAt(input, context);
    } catch (error) {
      if (!(error instanceof DateShortcutError)) throw error;
      // "mon - fri" is not nonsense, it is just not a single date.
      const canBeRange = !['unknown_word', 'too_early', 'too_late', 'out_of_range'].includes(error.code);
      const range = canBeRange ? attempt(() => this.rangeAt(input, context)) : null;
      const isOutside = range?.ok === false && ['too_early', 'too_late', 'time_not_allowed'].includes(range.error.code);
      if (range?.ok || (isOutside && error.code !== range.error.code)) throw unexpectedRange(input);
      // "June 1 - 31" says more about what is wrong as a range.
      if (range && error.code === 'syntax' && range.error.code === 'invalid_date') throw range.error;
      throw error;
    }
  }

  parseRange(input: string): RangeResult {
    return this.rangeAt(input, this.context());
  }

  /**
   * Where only the past is allowed, "March" is the last one, whatever `prefer` says, and the other way around. The
   * same goes for "March" if the limits leave only one, or are far away.
   */
  private withinLimits<T extends DateResult | RangeResult>(input: string, context: Context, read: (context: Context, isFree?: boolean) => T): T {
    try {
      return read(context);
    } catch (error) {
      if (!(error instanceof DateShortcutError)) throw error;
      const { min, max } = this.limitsAt(context);
      const isPast = error.code === 'too_late' && max !== null && (min !== null || max.day <= context.today);
      const isFuture = error.code === 'too_early' && min !== null && (max !== null || min.day >= context.today);
      const prefer = isPast ? 'past' : isFuture ? 'future' : context.prefer;
      if (context.prefer === 'current') throw error;
      if (prefer !== context.prefer) {
        const other = attempt(() => read({ ...context, prefer }));
        if (other.ok) return other.value;
      }
      // In a form about next year, "May 17" is the one of that year, but "Friday" is not the first one in January.
      const anchor = isFuture ? min : isPast ? max : null;
      if (!anchor) throw error;
      const near = attempt(() => read(context, true));
      // The first Monday of June is another day every year.
      const has = (...types: string[]) => this.lex(input, context).some(({ readings }) => readings.some((meanings) => meanings.some(({ type }) => types.includes(type))));
      const isPart = near.ok && has('month') && has('weekday', 'unit', 'edge');
      // From today on is what was read already, unless it had begun. The last Friday of this month is that of another year.
      const isToday = anchor.day === context.today;
      const { year, month } = fromEpochDay(context.today);
      const outside = isPast ? toEpochDay(year, month, 1) - 1 : toEpochDay(month === 12 ? year + 1 : year, (month % 12) + 1, 1);
      if (isToday && isPast && !isPart) throw error;
      const from = !isToday ? anchor : isPart ? pointOn(outside, null, context) : undefined;
      const far = attempt(() => read({ ...context, prefer, ...(from && { anchor: from }), ...(isFuture && { isAhead: true }) }));
      // The week of May 13 has begun already, and that of another year is not meant.
      const { value: first } = near.ok ? near : { value: null };
      if (first?.kind === 'date' && first.precision === 'week' && !has('isoWeek') && Math.abs(epochDayOf(first) - anchor.day) < 7) throw error;
      // On a Wednesday, "Wed" is the next one if the earliest date is tomorrow, and "15" is next month.
      const isShort = Math.abs(anchor.day - context.today) <= 7 && this.lex(input, context).every(({ readings }) => readings.some((meanings) => meanings.every(({ type }) => SHORT_DATE.has(type))));
      const startOf = (value: DateResult | RangeResult) => epochDayOf(value.kind === 'range' ? value.start : value);
      if (isShort && near.ok && far.ok && Math.abs(startOf(far.value) - startOf(near.value)) <= 31) return far.value;
      const days = (value: DateResult | RangeResult) => value.iso.replace(/\d{4}-/g, '').replace(isPart ? /-\d\d/g : /$^/, '');
      // Week 10 and the weekend of June 1 begin a few days earlier or later in another year.
      const isMoving = this.lex(input, context).some(({ readings }) => readings.some(([first]) => first?.type === 'isoWeek' || (first?.type === 'unit' && (first.unit === 'week' || first.unit === 'weekend'))));
      const isClose = (one: DateResult | RangeResult, other: DateResult | RangeResult) => {
        const distance = Math.abs(startOf(one) - startOf(other));
        return Math.min(distance % 365.25, 365.25 - (distance % 365.25)) < 7;
      };
      if (!near.ok || !far.ok) throw error;
      if (days(near.value) !== days(far.value) && !isToday && !(isMoving && isClose(near.value, far.value))) throw error;
      return far.value;
    }
  }

  private dateAt(input: string, context: Context): DateResult {
    return this.withinLimits(input, context, (preferred, isFree) => this.readDateAt(input, preferred, isFree));
  }

  private rangeAt(input: string, context: Context): RangeResult {
    return this.withinLimits(input, context, (preferred, isFree) => this.readRangeAt(input, preferred, isFree));
  }

  private readDateAt(input: string, context: Context, isFree = false): DateResult {
    const lexemes = this.lex(input, context);
    if (isSplitRange(lexemes, context, this.readOptions(input))) throw unexpectedRange(input);
    const reading = readDate(lexemes, { context }, this.readOptions(input));
    if (reading instanceof DateShortcutError) throw reading;
    if (reading.isSpan) throw unexpectedRange(input);
    const point = reading.after ?? (reading.expression.isUntil ? reading.end : reading.start);
    if (!isFree) this.checkLimits({ start: point, end: point }, context, input);
    return toDateResult(point, reading.precision, this.timeZone);
  }

  private readRangeAt(input: string, context: Context, isFree = false): RangeResult {
    // A default time is meant for appointments; a range of days covers them from start to end.
    const { max } = this.limitsAt(context);
    const isOver = max !== null && max.day <= context.today;
    const reading = readRange(this.lex(input, context), { ...context, defaultTime: null }, { ...this.readOptions(input), isOver });
    if (reading instanceof DateShortcutError) throw reading;
    if (!isFree) {
      this.clamp(reading, context);
      this.checkLimits(reading, context, input);
    }
    const precision = (point: Point) => (point.seconds === null ? 'day' : 'minute');
    const start = toDateResult(reading.start, precision(reading.start), this.timeZone);
    const end = toDateResult(reading.end, precision(reading.end), this.timeZone);
    return {
      kind: 'range',
      start,
      end,
      until: new Date(endInstant(reading.end, context)),
      iso: `${start.iso}/${end.iso}`,
      timeZone: this.timeZone,
    };
  }

  safeParse(input: string): ParseResult<DateResult> {
    return attempt(() => this.parse(input));
  }

  safeParseRange(input: string): ParseResult<RangeResult> {
    return attempt(() => this.parseRange(input));
  }

  suggest(input: string, options?: SuggestOptions): Suggestion<DateResult>[] {
    return this.suggester.suggest(input, 'date', this.session(), options);
  }

  suggestRange(input: string, options?: SuggestOptions): Suggestion<RangeResult>[] {
    return this.suggester.suggest(input, 'range', this.session(), options);
  }

  /** Everything a list of suggestions needs, tied to one moment so that all of them agree on "today". */
  private session(): Session {
    const context = this.context();
    const { year, month } = fromEpochDay(context.today);
    const cache = new Map<string, DateResult | RangeResult | null>();
    const { min, max } = this.limitsAt(context);
    return {
      first: min && min.day > context.today ? min.day : null,
      last: max && max.day < context.today ? max.day : null,
      today: context.today,
      now: context.now,
      isPast: this.prefer === 'past',
      month,
      year,
      hour: Math.floor(context.nowSeconds / 3600),
      read: (text, mode) => {
        const key = `${mode} ${text}`;
        let result = cache.get(key);
        if (result === undefined) {
          const parsed = attempt(() => (mode === 'range' ? this.rangeAt(text, context) : this.dateAt(text, context)));
          result = parsed.ok ? parsed.value : null;
          cache.set(key, result);
        }
        return result;
      },
      dayOf: (text) => {
        const timed = this.allowTime ? null : attempt(() => this.with({ allowTime: true }).parse(text));
        return timed?.ok ? timed.value.iso.slice(0, 10) : null;
      },
      format: (result) => this.format(result),
      hint: (result) => this.hintAt(result, context),
    };
  }

  format(value: DateResult | RangeResult, options?: FormatOptions): string {
    return value.kind === 'range' ? this.formatter.range(value, options) : this.formatter.date(value, options);
  }

  hint(value: DateResult | RangeResult): string {
    return this.hintAt(value, this.context());
  }

  private hintAt(value: DateResult | RangeResult, { today, now }: Context): string {
    if (value.kind === 'date') return this.formatter.distance(value, today, now);
    const isMoment = toMs(value.until) === toMs(value.start.date);
    return isMoment ? this.formatter.distance(value.start, today, now) : this.formatter.length(value);
  }

  with(options: DateShortcutsOptions): DateShortcuts {
    const isLight = Object.keys(options).every((name) => LIGHT.has(name));
    return new Engine({ ...this.options, ...options }, this.resolveLocale, isLight ? this : undefined);
  }
}

/** The first moment after a point: the next midnight for a day, the moment itself for a time. */
function endInstant(point: Point, context: Context): number {
  if (point.seconds !== null) return point.instant;
  return toInstant({ day: Math.min(point.day, MAX_DAY) + 1, seconds: 0 }, context.timeZone);
}

function unexpectedRange(input: string): DateShortcutError {
  return new DateShortcutError('unexpected_range', 'This is a range, not a single date.', input);
}

function attempt<T>(run: () => T): ParseResult<T> {
  try {
    return { ok: true, value: run() };
  } catch (error) {
    if (error instanceof DateShortcutError) return { ok: false, error };
    throw error;
  }
}

/** Creates the function `createDateShortcuts` for a set of languages. The first one is the default. */
export function createFactory(...locales: Locale[]): (options?: DateShortcutsOptions) => DateShortcuts {
  const resolve: LocaleResolver = (locale) => {
    if (typeof locale === 'object') return locale;
    if (locale === undefined) return locales[0]!;
    let language: string;
    try {
      language = new Intl.Locale(locale).language;
    } catch {
      throw new RangeError(`locale: "${locale}" is not a language tag such as "en-GB".`);
    }
    const base = locales.find((candidate) => new Intl.Locale(candidate.tag).language === language);
    if (!base) {
      const known = locales.map(({ tag }) => tag).join(', ');
      throw new RangeError(`locale: there is no vocabulary for "${locale}", only for ${known}. See defineLocale.`);
    }
    return regionalize(base, locale);
  };
  return (options = {}) => new Engine(options, resolve);
}
