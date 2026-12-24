/** Reads lexemes as a date or as a range, by trying their readings until one makes sense. */

import { DateShortcutError } from './errors';
import { EvaluationError, evaluate, pointOn, type Context, type Evaluation, type Point } from './evaluate';
import { Parser, isConnector, type Budget, type Expression, type Time } from './grammar';
import { tokenizations, type Lexeme } from './lexer';
import type { DateOrder } from './locale';
import type { Meaning } from './vocabulary';

export interface ReadOptions {
  input: string;
  order: DateOrder;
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
}

/** Meanings that something else has to follow. At the end of the input they are not wrong but unfinished. */
const LEADING = new Set<Meaning['type']>(['relative', 'sign', 'in', 'ago', 'before', 'after', 'edge', 'quarterMark']);

export type ReadResult<T> = T | DateShortcutError;

export function readDate(lexemes: readonly Lexeme[], attempt: Attempt, options: ReadOptions): ReadResult<Reading> {
  const { input, order, hour12, allowTime, budget } = options;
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
    const parser = new Parser(tokens, { order, hour12, preferHour: attempt.preferHour ?? false, budget });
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

export function readRange(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): ReadResult<RangeReading> {
  const problems: DateShortcutError[] = [];
  const attempt = (result: ReadResult<RangeReading>): RangeReading | null => {
    if (!(result instanceof DateShortcutError)) return result;
    problems.push(result);
    return null;
  };

  const separators = lexemes.flatMap(({ separator }, i) => (separator ? [i] : []));
  if (separators.length > 0) {
    if (separators.length > 1) return misplaced(lexemes[separators[1]!]!, options.input);
    return readHalves(lexemes.slice(0, separators[0]), lexemes.slice(separators[0]! + 1), context, options);
  }

  // "from Monday to Friday", "between Monday and Friday", "Monday to Friday".
  const framed = lexemes.length > 0 && can(lexemes[0]!, 'from');
  const wordSplit = (body: readonly Lexeme[], words: Meaning['type'][]): RangeReading | null => {
    for (let i = 1; i < body.length - 1; i++) {
      if (!words.some((word) => can(body[i]!, word))) continue;
      const range = attempt(readHalves(body.slice(0, i), body.slice(i + 1), context, options));
      if (range) return range;
    }
    return null;
  };
  const bySplit = (framed && wordSplit(lexemes.slice(1), ['to', 'and'])) || wordSplit(lexemes, ['to']);
  if (bySplit) return bySplit;

  if (lexemes.length > 1 && can(lexemes[0]!, 'since')) {
    const range = attempt(readSince(lexemes.slice(1), context, options));
    if (range) return range;
  }
  if (lexemes.length > 1 && can(lexemes[0]!, 'until')) {
    const range = attempt(readUntil(lexemes.slice(1), context, options));
    if (range) return range;
  }

  const whole = readDate(lexemes, { context }, options);
  if (!(whole instanceof DateShortcutError)) return whole;

  // A minus is a subtraction where it can be one ("t - 3d") and a dash otherwise ("mon - fri").
  const minus = lexemes.flatMap(({ readings }, i) =>
    readings.some(([first]) => first?.type === 'sign' && first.value === -1) ? [i] : [],
  );
  for (const i of minus) {
    if (i === 0 || i === lexemes.length - 1) continue;
    const range = attempt(readHalves(lexemes.slice(0, i), lexemes.slice(i + 1), context, options));
    if (range) return range;
  }

  // A half that names something impossible says more than the complaint about the connecting word.
  return problems.find(({ code }) => code !== 'syntax') ?? (whole.code === 'syntax' ? (problems.at(-1) ?? whole) : whole);
}

function can({ readings }: Lexeme, type: Meaning['type']): boolean {
  return readings.some(([first]) => first?.type === type);
}

function readSince(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): ReadResult<RangeReading> {
  const from = readDate(lexemes, { context: { ...context, prefer: 'past' } }, options);
  if (from instanceof DateShortcutError) return from;
  const end = from.start.seconds === null ? wholeDay(context) : rightNow(context);
  return ordered(from.isSpan ? null : from.start, end, lexemes, options);
}

function readUntil(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): ReadResult<RangeReading> {
  const to = readDate(lexemes, { context: { ...context, prefer: 'future' } }, options);
  if (to instanceof DateShortcutError) return to;
  const start = to.end.seconds === null ? wholeDay(context) : rightNow(context);
  return ordered(to.isSpan ? null : start, to.end, lexemes, options);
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

/** True for dates like "13" and "May 13", whose month or year is left open. */
const isOpenDate = (e: Expression): boolean =>
  (e.day !== undefined || e.month !== undefined) && e.year === undefined && !e.period && e.monthRelative === undefined;

/** True for dates that more than one day could be: "13", "May 13", "March", "Friday". */
const isOpen = (e: Expression): boolean => isOpenDate(e) || (e.weekday !== undefined && e.weekdayRelative === undefined);

function readHalves(
  left: readonly Lexeme[],
  right: readonly Lexeme[],
  context: Context,
  options: ReadOptions,
): ReadResult<RangeReading> {
  if (left.length === 0 || right.length === 0) {
    return new DateShortcutError('syntax', 'A range needs a start and an end.', options.input);
  }
  let start = readDate(left, { context }, options);
  if (start instanceof DateShortcutError && start.code === 'weekday_mismatch') {
    // "Tue, May 9 – Mon, May 15, 2023" has the year at the end.
    const last = readDate(right, { context }, options);
    if (!(last instanceof DateShortcutError)) {
      start = readDate(left, { context: { ...context, prefer: 'past', anchor: last.end } }, options);
    }
  }
  if (start instanceof DateShortcutError) return start;

  // The end is looked for from the start on: "Dec 20 - Jan 5", "mon - fri", "Mar 1 .. +2w".
  const readEnd = (from: Reading) => readDate(
    right,
    { context: { ...context, prefer: 'future', anchor: from.start }, preferHour: from.start.seconds !== null },
    options,
  );
  const readStart = (anchor: Point) =>
    readDate(left, { context: { ...context, prefer: 'past', anchor }, preferHour: isHour }, options);

  let isHour = false;
  let end = readEnd(start);
  if (
    left.length === 1 && start.start.seconds === null && !(end instanceof DateShortcutError) &&
    end.expression.time !== undefined && end.expression.day === undefined
  ) {
    // "9 - 5pm" and "9 - 5pm tomorrow": next to a time, a number is an hour.
    const hour = readDate(left, { context, preferHour: true }, options);
    if (!(hour instanceof DateShortcutError) && hour.start.seconds !== null) {
      isHour = true;
      start = hour;
      end = readEnd(start);
    }
  }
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

  if (isTimeOnly(from) && to.operations.length === 0 && end.start.seconds !== null) {
    // "9:00 - 17:00 tomorrow": the start is on the day of the end. "5pm - Friday" starts today, though.
    start = readStart(end.start);
    if (!(start instanceof DateShortcutError)) return readTimes(start, end, context);
  } else if (isOpenDate(from) && from.month === undefined && to.month !== undefined && to.year === undefined) {
    // "13 - 17 May": the end says which month the start is in.
    end = readDate(right, { context }, options);
    if (end instanceof DateShortcutError) return end;
    start = readStart(end.end);
  } else if (isOpenDate(from) && to.year !== undefined) {
    // "May 13 - May 17, 2024": the same for the year.
    start = readStart(end.end);
  }
  if (start instanceof DateShortcutError) return start;
  if (isBefore(end.end, start.start) && isOpen(from)) {
    // "mon - today" can only be the last Monday.
    start = readStart(end.end);
    if (start instanceof DateShortcutError) return start;
  }

  const areBothOpen = isOpenDate(from) && isOpenDate(to) && (from.month !== undefined || to.month === undefined);
  if (areBothOpen && context.prefer === 'future' && start.start.day > context.today) {
    // On May 15, "May 13 - 17" is the range that has already begun, not the one next year.
    const begun = readStart(wholeDay(context));
    const rest = begun instanceof DateShortcutError ? begun : readEnd(begun);
    if (!(begun instanceof DateShortcutError) && !(rest instanceof DateShortcutError) && rest.end.day >= context.today) {
      return ordered(begun.start, rest.end, [...left, ...right], options);
    }
  }
  return ordered(start.start, end.end, [...left, ...right], options);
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
  const at = (day: number, { hour, minute, second }: Time, later: boolean): Point =>
    pointOn(day, (later ? hour + 12 : hour) * 3600 + minute * 60 + second, context);

  if (first?.style === 'open' && last?.style !== 'open') {
    const options = last?.style === 'literal' ? [at(start.day, first, false)] : [at(start.day, first, true), at(start.day, first, false)];
    start = options.find((option) => !isBefore(end, option)) ?? start;
  }
  if (last?.style === 'open') {
    const options = first?.style === 'literal' ? [at(end.day, last, false)] : [at(end.day, last, false), at(end.day, last, true)];
    end = options.find((option) => !isBefore(option, start)) ?? options[0]!;
  }
  // "22:00 - 2:00" ends on the next day.
  return { start, end: isBefore(end, start) ? pointOn(end.day + 1, end.seconds, context) : end };
}
