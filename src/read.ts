/** Reads lexemes as a date or as a range, by trying their readings until one makes sense. */

import { DateShortcutError } from './errors';
import { EvaluationError, evaluate, pointOn, type Context, type Evaluation, type Point } from './evaluate';
import { Parser, isConnector, negate, type Budget, type Expression, type Time } from './grammar';
import { isPlausibleYear, tokenizations, type Lexeme } from './lexer';
import type { DateOrder } from './locale';
import type { Meaning } from './vocabulary';

export interface ReadOptions {
  input: string;
  order: DateOrder;
  shortOrder: DateOrder;
  hour12: boolean;
  allowTime: boolean;
  budget: Budget;
}

export interface Reading extends Evaluation {
  expression: Expression;
}

interface Attempt {
  context: Context;
  preferHour?: boolean;
  preferClock?: boolean;
}

/** Meanings that something else has to follow. At the end of the input they are not wrong but unfinished. */
const LEADING = new Set<Meaning['type']>([
  'relative', 'sign', 'in', 'ago', 'before', 'after', 'edge', 'quarterMark', 'minutes',
]);

export type ReadResult<T> = T | DateShortcutError;

export function readDate(lexemes: readonly Lexeme[], attempt: Attempt, options: ReadOptions): ReadResult<Reading> {
  const { input, order, shortOrder, hour12, allowTime, budget } = options;
  // Words that join the halves of a range mean nothing here, but some of them double as small words.
  const usable = lexemes.map((lexeme) => ({
    ...lexeme,
    readings: lexeme.readings.filter((reading) => !reading.some(isConnector)),
  }));
  const stray = usable.findIndex(({ readings }) => readings.length === 0);
  if (stray >= 0) return misplaced(usable[stray]!, input);

  let problem: DateShortcutError | undefined;
  let furthest = 0;
  for (const tokens of tokenizations(usable)) {
    if (budget.steps <= 0) break;
    budget.steps -= tokens.length;
    const { preferHour = false, preferClock = false } = attempt;
    const parser = new Parser(tokens, { order, shortOrder, hour12, preferHour, preferClock, budget });
    for (const expression of parser.expressions()) {
      if (!allowTime && expression.now) {
        delete expression.now;
        expression.relativeDay = 0;
      }
      try {
        const evaluation = evaluate(expression, attempt.context);
        if (!evaluation) continue;
        if (!allowTime && (evaluation.start.seconds !== null || evaluation.end.seconds !== null)) {
          problem ??= failure('time_not_allowed', 'A time is not allowed here.', lexemes, input);
          continue;
        }
        return { ...evaluation, expression };
      } catch (error) {
        if (!(error instanceof EvaluationError)) throw error;
        problem ??= failure(error.code, error.message, lexemes, input);
      }
    }
    furthest = Math.max(furthest, tokens[parser.furthest]?.start ?? Infinity);
  }
  if (problem) return problem;
  const culprit = usable.find(({ start }) => start === furthest);
  const isWaiting = culprit === usable.at(-1) && culprit?.readings.some(([first]) => LEADING.has(first!.type));
  if (culprit && !isWaiting) return misplaced(culprit, input);
  return new DateShortcutError('syntax', 'This is not a complete date.', input, input.length, 0);
}

function misplaced({ start, end }: Lexeme, input: string): DateShortcutError {
  return new DateShortcutError('syntax', `"${input.slice(start, end)}" does not fit here.`, input, start, end - start);
}

function failure(
  code: DateShortcutError['code'],
  message: string,
  lexemes: readonly Lexeme[],
  input: string,
): DateShortcutError {
  const start = lexemes[0]?.start ?? 0;
  return new DateShortcutError(code, message, input, start, (lexemes.at(-1)?.end ?? start) - start);
}

export interface RangeReading {
  start: Point;
  end: Point;
}

/**
 * True for "tomorrow from 9 to 11". In languages where one word means "to" and "at", it could pass for a single
 * time, but not next to a "from".
 */
export function isHourRange(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): boolean {
  const from = lexemes.findIndex((lexeme) => can(lexeme, 'from'));
  if (from < 0 || !lexemes.slice(from + 2).some((lexeme) => can(lexeme, 'to'))) return false;
  const range = readRange(lexemes, context, { ...options, allowTime: true, budget: { ...options.budget } });
  return !(range instanceof DateShortcutError) && range.start.seconds !== null && range.start.instant !== range.end.instant;
}

export function readRange(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): ReadResult<RangeReading> {
  const problems: DateShortcutError[] = [];
  const attempt = (result: ReadResult<RangeReading>): RangeReading | null => {
    if (!(result instanceof DateShortcutError)) return result;
    problems.push(result);
    return null;
  };

  // "tomorrow from 9 to 5": what is between "from" and "to" can only be hours.
  for (let i = 1; i < lexemes.length - 1; i++) {
    if (!can(lexemes[i]!, 'from')) continue;
    for (const [left, right] of cuts(lexemes, ['to', 'and'], i + 2)) {
      const range = readHours([...left.slice(0, i), ...left.slice(i + 1)], right, context, options);
      if (range) return range;
    }
  }

  const separators = lexemes.flatMap(({ separator }, i) => (separator ? [i] : []));
  if (separators.length > 0) {
    if (separators.length > 1) return misplaced(lexemes[separators[1]!]!, options.input);
    return readHalves(lexemes.slice(0, separators[0]), lexemes.slice(separators[0]! + 1), context, options);
  }

  // "from Monday to Friday", "between Monday and Friday", "Monday to Friday".
  let whole: ReadResult<Reading> | undefined;
  const wordSplit = (body: readonly Lexeme[], words: Meaning['type'][], hasHours = false): RangeReading | null => {
    for (const [left, right, word] of cuts(body, words)) {
      // Some languages have one word for "to" and "at": "9h à 17h" is a range, "ce soir à 20h" is not.
      if (isClockPair(left, right)) {
        const hours = readHours(left, right, context, options);
        if (hours) return hours;
      }
      if (hasHours || isAt(word)) {
        const hasFiller = left.some((lexeme) => can(lexeme, 'filler') && !isAt(lexeme));
        // "segunda 20 a sexta 24" has a day on both sides, so the numbers are no hours.
        const areDays = [left, right].every((half) => half.some((lexeme) => can(lexeme, 'weekday') || can(lexeme, 'month')));
        const hours = readHours(left, right, context, options, !hasFiller && !areDays);
        if (hours) return hours;
        whole ??= readDate(lexemes, { context }, options);
        if (!(whole instanceof DateShortcutError)) return whole;
      }
      const range = attempt(readHalves(left, right, context, options));
      if (range) return range;
    }
    return null;
  };
  const framed = lexemes.length > 0 && can(lexemes[0]!, 'from');
  const bySplit =
    (framed && wordSplit(lexemes.slice(1), ['to', 'and'], isAt(lexemes[0]!))) || wordSplit(lexemes, ['to']);
  if (bySplit) return bySplit;

  // "since Monday", or with the word at the end, as in Turkish.
  for (const [word, read] of [['since', readSince], ['until', readUntil]] as const) {
    if (lexemes.length < 2) break;
    for (const [marker, body] of [[lexemes[0]!, lexemes.slice(1)], [lexemes.at(-1)!, lexemes.slice(0, -1)]] as const) {
      const range = can(marker, word) && attempt(read(body, { context, preferHour: isAt(marker) }, options));
      if (range) return range;
    }
  }

  // A minus is a subtraction where it can be one ("t - 3d") and a dash otherwise ("mon - fri"). Between two times it
  // is always a dash, even in "14h - 16h", where "16h" could be sixteen hours.
  const dashes = [...cuts(lexemes, ['sign'])];
  for (const [left, right] of dashes) {
    const isTimed = isTime(readDate(right, { context }, options));
    const range = (isTimed || isClockPair(left, right)) && readHours(left, right, context, options, !isTimed);
    if (range) return range;
    // "9-5" on its own is a range too, unless dates are written like that.
    const isDashed = lexemes.length === 1 && lexemes[0]!.readings.some(([first]) => first?.type === 'date' && first.dashed && first.unusual);
    const halves = isDashed && attempt(readHalves(left, right, context, options));
    if (halves) return halves;
  }
  whole ??= readDate(lexemes, { context }, options);
  if (!(whole instanceof DateShortcutError)) return whole;
  for (const [left, right] of dashes) {
    const range = attempt(readHalves(left, right, context, options));
    if (range) return range;
  }

  // A half that names something impossible says more than the complaint about the connecting word.
  return problems.find(({ code }) => code !== 'syntax') ?? (whole.code === 'syntax' ? (problems.at(-1) ?? whole) : whole);
}

function can({ readings }: Lexeme, type: Meaning['type']): boolean {
  return readings.some(([first]) => first?.type === type);
}

function isAt({ readings }: Lexeme): boolean {
  return readings.some(([first]) => first?.type === 'filler' && first.at);
}

/** True for a time on its own that is more than a part of the day. */
function isTime(reading: ReadResult<Reading>): boolean {
  return !(reading instanceof DateShortcutError) && isTimeOnly(reading.expression) && !reading.expression.time?.part;
}

/**
 * The ways to cut lexemes in two at a word or a minus. It can be inside of a lexeme too: "13-17" is a single one,
 * and so is the Turkish "pazartesiden", which means "Monday to".
 */
function* cuts(
  lexemes: readonly Lexeme[],
  types: readonly Meaning['type'][],
  from = 0,
): Generator<[left: Lexeme[], right: Lexeme[], word: Lexeme]> {
  const matches = (meaning: Meaning) => types.includes(meaning.type) && !(meaning.type === 'sign' && meaning.value === 1);
  for (let i = from; i < lexemes.length; i++) {
    const lexeme = lexemes[i]!;
    for (const reading of lexeme.readings) {
      const at = reading.findIndex(matches);
      if (at < 0) continue;
      const part = (meanings: Meaning[]): Lexeme[] => (meanings.length > 0 ? [{ ...lexeme, readings: [meanings] }] : []);
      const left = [...lexemes.slice(0, i), ...part(reading.slice(0, at))];
      const right = [...part(reading.slice(at + 1)), ...lexemes.slice(i + 1)];
      if (left.length > 0 && right.length > 0) yield [left, right, lexeme];
      break;
    }
  }
}

function readSince(lexemes: readonly Lexeme[], attempt: Attempt, options: ReadOptions): ReadResult<RangeReading> {
  const context: Context = { ...attempt.context, prefer: 'past' };
  let from = readDate(lexemes, { ...attempt, context }, options);
  if (from instanceof DateShortcutError) return from;
  if (isAmount(from.expression)) {
    // In many languages, "since 3 days" is what began 3 days ago.
    const expression = { ...from.expression, operations: negate(from.expression.operations) };
    try {
      const evaluation = evaluate(expression, context);
      if (evaluation) from = { ...evaluation, expression };
    } catch (error) {
      if (!(error instanceof EvaluationError)) throw error;
      return failure(error.code, error.message, lexemes, options.input);
    }
  }
  let { start } = from;
  // At 10 pm, "since 11pm" began yesterday.
  if (isTimeOnly(from.expression) && start.instant > context.now) start = pointOn(start.day - 1, start.seconds, context);
  const end = start.seconds === null ? wholeDay(context) : rightNow(context);
  return ordered(from.isSpan ? null : start, end, lexemes, options);
}

function readUntil(lexemes: readonly Lexeme[], attempt: Attempt, options: ReadOptions): ReadResult<RangeReading> {
  const context: Context = { ...attempt.context, prefer: 'future' };
  const to = readDate(lexemes, { ...attempt, context }, options);
  if (to instanceof DateShortcutError) return to;
  let { end } = to;
  // "until midnight" is the next one.
  if (isTimeOnly(to.expression) && end.instant < context.now) end = pointOn(end.day + 1, end.seconds, context);
  const start = end.seconds === null ? wholeDay(context) : rightNow(context);
  return ordered(to.isSpan ? null : start, end, lexemes, options);
}

function wholeDay(context: Context): Point {
  return pointOn(context.today, null, context);
}

function rightNow(context: Context): Point {
  return { day: context.today, seconds: context.nowSeconds, instant: context.now };
}

/** True if `a` is over before `b` begins. */
function isBefore(a: Point, b: Point): boolean {
  if (a.seconds === null || b.seconds === null) return a.day < b.day;
  return a.instant < b.instant;
}

function ordered(
  start: Point | null,
  end: Point,
  lexemes: readonly Lexeme[],
  options: ReadOptions,
): ReadResult<RangeReading> {
  if (!start) return misplaced(lexemes[0]!, options.input);
  if (isBefore(end, start)) {
    return failure('reversed_range', 'The range ends before it starts.', lexemes, options.input);
  }
  return { start, end };
}

const isTimeOnly = (e: Expression): boolean =>
  (e.time !== undefined || e.endOfDay !== undefined) && Object.keys(e).every((key) =>
    ['time', 'endOfDay', 'operations', 'deferred'].includes(key),
  ) && e.operations.length === 0;

/** True for "3 days", with nothing that says when. */
const isAmount = (e: Expression): boolean =>
  Object.keys(e).every((key) => key === 'operations' || (key === 'deferred' && e.deferred.length === 0)) &&
  e.operations.every((operation) => operation.type === 'shift' && operation.amount > 0);

/** True for dates like "13", "May 13" and "Q3", whose month or year is left open. */
const isOpenDate = (e: Expression): boolean =>
  (e.day !== undefined || e.month !== undefined || e.quarter !== undefined || e.week !== undefined) &&
  e.year === undefined && !e.period && e.yearly === undefined;

/** True for dates that more than one day could be: "13", "May 13", "March", "Friday". */
const isOpen = (e: Expression): boolean => isOpenDate(e) || (e.weekday !== undefined && e.weekdayRelative === undefined);

/** True for a number that is just a day: "13". */
const isBareDay = (e: Expression): boolean =>
  e.day !== undefined && e.month === undefined && e.weekday === undefined && e.year === undefined && !e.period &&
  e.time === undefined && e.operations.length === 0;

function isNumber({ readings }: Lexeme): boolean {
  return readings.some(([first, ...rest]) => first?.type === 'number' && rest.length === 0);
}

/** True for "0830 - 1030", which could be dates as well. */
function isClockPair(left: readonly Lexeme[], right: readonly Lexeme[]): boolean {
  return [left.at(-1), right[0]].every((lexeme) =>
    lexeme?.readings.some(
      ([first]) =>
        first?.type === 'number' && /^(?:[01]\d|2[0-3])(?:00|15|30|45)$/.test(first.digits) &&
        !isPlausibleYear(first.value),
    ),
  );
}

/** Two halves with a time each. Numbers are hours wherever they can be. */
function readHours(
  left: readonly Lexeme[],
  right: readonly Lexeme[],
  context: Context,
  options: ReadOptions,
  preferHour = true,
): RangeReading | null {
  const start = readDate(left, { context, preferHour }, options);
  if (start instanceof DateShortcutError || start.start.seconds === null || !start.expression.time) return null;
  if (start.expression.time.part) return null;
  const range = joinHalves(left, right, start, preferHour, context, options);
  return range instanceof DateShortcutError || range.end.seconds === null ? null : range;
}

function readHalves(
  left: readonly Lexeme[],
  right: readonly Lexeme[],
  context: Context,
  options: ReadOptions,
): ReadResult<RangeReading> {
  if (left.length === 0 || right.length === 0) {
    return new DateShortcutError('syntax', 'A range needs a start and an end.', options.input);
  }
  const [mark, first] = left;
  if (left.length === 2 && right.length === 1 && isNumber(first!) && isNumber(right[0]!) && isMark(mark!)) {
    // "week 20 - 22" and "Q1 - 3".
    right = [mark!, right[0]!];
  }
  let start = readDate(left, { context }, options);
  const isWrong = start instanceof DateShortcutError && start.code === 'weekday_mismatch';
  if (isHour(right) && (isWrong || (!(start instanceof DateShortcutError) && isYearLike(start.expression)))) {
    // "June 5 10 - 12" does not start in the year 2010.
    const hours = readHours(left, right, context, options);
    if (hours) return hours;
  }
  if (start instanceof DateShortcutError && start.code === 'weekday_mismatch') {
    // "Tue, May 9 – Mon, May 15, 2023" has the year at the end.
    const last = readDate(right, { context }, options);
    if (!(last instanceof DateShortcutError)) {
      start = readDate(left, { context: { ...context, prefer: 'past', anchor: last.end } }, options);
    }
  }
  if (start instanceof DateShortcutError) return start;
  const range = joinHalves(left, right, start, false, context, options);
  // "9 - 5pm", "Friday 9 - 5" and "9 - 5 on Friday": when a number makes no sense as a day, it is an hour.
  const isDay = start.start.seconds === null && !(range instanceof DateShortcutError) && range.end.seconds === null;
  if (isDay && !isOfficeHours(start.expression, right, options)) return range;
  return readHours(left, right, context, options) ?? range;
}

function isMark({ readings }: Lexeme): boolean {
  return readings.some(
    ([first]) =>
      first?.type === 'quarterMark' || (first?.type === 'unit' && (first.unit === 'week' || first.unit === 'quarter')),
  );
}

/** True for a number up to 24 with nothing else that says what it is, apart from words for hours: "12", "12 h". */
function isHour(lexemes: readonly Lexeme[]): boolean {
  const [first, ...rest] = lexemes.filter((lexeme) => !can(lexeme, 'filler'));
  const number = first?.readings.length === 1 ? first.readings[0]![0] : undefined;
  return number?.type === 'number' && number.value <= 24 && rest.every((lexeme) => can(lexeme, 'hourMark') || can(lexeme, 'meridiem'));
}

const isYearLike = (e: Expression): boolean => e.twoDigitYear === true && e.month !== undefined;

/** "9 to 5". As days, they would end in another month. */
function isOfficeHours(from: Expression, right: readonly Lexeme[], { hour12 }: ReadOptions): boolean {
  const number = right.length === 1 && right[0]!.readings.length === 1 ? right[0]!.readings[0]![0] : undefined;
  if (number?.type !== 'number') return false;
  return hour12 && from.day !== undefined && from.month === undefined && number.value <= from.day && from.day <= 12;
}

/** Finds the end that goes with a start, and moves the start if the end says more about when it is. */
function joinHalves(
  left: readonly Lexeme[],
  right: readonly Lexeme[],
  start: Reading,
  isHour: boolean,
  context: Context,
  options: ReadOptions,
): ReadResult<RangeReading> {
  // The end is looked for from the start on: "Dec 20 - Jan 5", "mon - fri", "Mar 1 .. +2w".
  const isDotted = (lexeme: Lexeme) => lexeme.readings.some(([first]) => first?.type === 'date' && first.dotted);
  const readEnd = (from: Reading) => {
    const preferHour = from.start.seconds !== null;
    // In "9.30 - 11.10", both are times if one is.
    const preferClock = preferHour && isDotted(left.at(-1)!) && isDotted(right[0]!);
    const anchored = { ...context, prefer: 'future' as const, anchor: from.start };
    return readDate(right, { context: anchored, preferHour, preferClock }, options);
  };
  const readStart = (anchor: Point) =>
    readDate(left, { context: { ...context, prefer: 'past', anchor }, preferHour: isHour }, options);

  let end = readEnd(start);
  if (end instanceof DateShortcutError) return end;
  if (start.isSpan) return misplaced(left[0]!, options.input);
  if (end.isSpan) return misplaced(right[0]!, options.input);

  const from = start.expression;
  const to = end.expression;
  if (isTimeOnly(to)) {
    if (start.start.seconds === null) return misplaced(right[0]!, options.input);
    return readTimes(start, end, context);
  }
  // A number on its own only continues another day of the month: "Mar 1 - 15", but not "mon - 15".
  if (right.length === 1 && to.day !== undefined && to.month === undefined && from.day === undefined) {
    return misplaced(right[0]!, options.input);
  }

  if (isTimeOnly(from) && to.operations.length === 0 && end.start.seconds !== null && to.time?.isFirst) {
    // "9 - 5pm tomorrow" is all on that day, and "5pm - 9am tomorrow" ends on it. In "9am - tomorrow 5pm" and
    // "5pm - Friday", the start is today.
    const onSameDay = readStart(end.start);
    if (onSameDay instanceof DateShortcutError) return onSameDay;
    const times = readTimes(onSameDay, end, context);
    if (times.end.day === times.start.day && times.start.instant < times.end.instant) return times;
    return { start: pointOn(times.start.day - 1, times.start.seconds, context), end: onDay(times.end, end.end.day, context) };
  }

  let begin: ReadResult<Reading> = start;
  if (isBareDay(from) && to.month !== undefined && to.year === undefined) {
    // "13 - 17 May": the end says which month the start is in.
    end = readDate(right, { context }, options);
    if (end instanceof DateShortcutError) return end;
    begin = readStart(end.end);
  } else if (isOpenDate(from) && to.year !== undefined) {
    // "May 13 - May 17, 2024": the same for the year.
    begin = readStart(end.end);
  }
  if (begin instanceof DateShortcutError) return begin;
  if (isBefore(end.end, begin.start) && isOpen(from)) {
    // "mon - today" can only be the last Monday.
    begin = readStart(end.end);
    if (begin instanceof DateShortcutError) return begin;
  }

  // "29 - 31" is within one month, even if the month in between has no 31st.
  const isSplit = (a: Reading, b: Reading) => isBareDay(from) && isBareDay(to) && to.day! > from.day! && b.end.day - a.start.day > 30;
  const areBothOpen = isOpenDate(from) && isOpenDate(to) && (from.month !== undefined || to.month === undefined);
  if (areBothOpen && context.prefer === 'future' && begin.start.day > context.today) {
    // On May 15, "May 13 - 17" is the range that has already begun, not the one next year.
    const begun = readStart(wholeDay(context));
    const rest = begun instanceof DateShortcutError ? begun : readEnd(begun);
    if (
      !(begun instanceof DateShortcutError) && !(rest instanceof DateShortcutError) &&
      // "Mon 20 to Fri 24" is not "Mon 20:00 to Fri 24:00" just because last Monday was no 20th.
      begun.start.seconds === begin.start.seconds && rest.end.seconds === end.end.seconds &&
      rest.end.day >= context.today && !isSplit(begun, rest)
    ) {
      return ordered(begun.start, rest.end, [...left, ...right], options);
    }
  }
  if (isSplit(begin, end)) {
    begin = readStart(end.end);
    if (begin instanceof DateShortcutError) return begin;
  }
  return ordered(begin.start, end.end, [...left, ...right], options);
}

function onDay(point: Point, day: number, context: Context): Point {
  return pointOn(day, point.seconds, context);
}

/**
 * Two times on the same day. An hour that could be in either half of the day follows the other time:
 * "5 - 7am", "9 - 5pm", "5pm - 7", "9 - 5".
 */
function readTimes(from: Reading, to: Reading, context: Context): RangeReading {
  let { start } = from;
  let { end } = to;
  const first = from.expression.time;
  const last = to.expression.time;
  const at = (day: number, { minute, second }: Time, hour: number): Point =>
    pointOn(day, hour * 3600 + minute * 60 + second, context);
  const morning = ({ hour }: Time) => hour % 12;

  if (first?.style === 'open' && last?.style !== 'open') {
    const hours = last?.style === 'literal' ? [first.hour] : [morning(first) + 12, morning(first)];
    start = hours.map((hour) => at(start.day, first, hour)).find((option) => !isBefore(end, option)) ?? start;
  }
  if (last?.style === 'open') {
    const hours = first?.style === 'literal' ? [last.hour] : [morning(last), morning(last) + 12];
    const options = hours.map((hour) => at(end.day, last, hour));
    end = options.find((option) => !isBefore(option, start)) ?? options[0]!;
  }
  // "22:00 - 2:00" ends on the next day.
  return { start, end: isBefore(end, start) ? pointOn(end.day + 1, end.seconds, context) : end };
}
