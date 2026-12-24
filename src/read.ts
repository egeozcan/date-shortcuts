/** Reads lexemes as a date or as a range, by trying their readings until one makes sense. */

import { fromEpochDay, mod, weekdayOf } from './calendar';
import { DateShortcutError } from './errors';
import { EvaluationError, NEAR_DAYS, evaluate, pointOn, type Context, type Evaluation, type Point } from './evaluate';
import { Parser, isConnector, negate, type Budget, type Expression, type Operation, type Time } from './grammar';
import { isPlausibleYear, tokenizations, type Lexeme } from './lexer';
import type { DateOrder } from './locale';
import type { Meaning } from './vocabulary';

export interface ReadOptions {
  input: string;
  order: DateOrder;
  shortOrder: DateOrder;
  /** Whether "May 24" is a day and never a year. */
  dayAfterMonth: boolean;
  hour12: boolean;
  bareHours: boolean;
  allowTime: boolean;
  /** Whether the past is preferred. */
  isPast: boolean;
  /** Nothing after today is allowed. */
  isOver?: boolean;
  budget: Budget;
}

export interface Reading extends Evaluation {
  expression: Expression;
}

interface Attempt {
  context: Context;
  preferHour?: boolean;
  isBeforeDay?: boolean;
  preferClock?: boolean;
}

/** Meanings that something else has to follow. At the end of the input they are not wrong but unfinished. */
const LEADING = new Set<Meaning['type']>([
  'relative', 'sign', 'in', 'ago', 'before', 'after', 'starting', 'edge', 'quarterMark', 'minutes',
]);

export type ReadResult<T> = T | DateShortcutError;

export function readDate(lexemes: readonly Lexeme[], attempt: Attempt, options: ReadOptions): ReadResult<Reading> {
  const night = readNight(lexemes, attempt, options);
  if (night) return night;
  if (lexemes.length > 1 && can(lexemes[0]!, 'lasting') && !can(lexemes[0]!, 'before') && !can(lexemes[0]!, 'filler')) {
    // "for tomorrow" and "for June", but not "for 3" and "for 2 weeks from Monday".
    const isNamed = lexemes[2] && !can(lexemes[2], 'unit') && (['month', 'meridiem', 'hourMark', 'time'] as const).some((type) => can(lexemes[2]!, type));
    const isLength = can(lexemes[1]!, 'number') && !isNamed;
    const isHour = isLength && lexemes.length === 3 && can(lexemes[2]!, 'hourMark') && (hourIn(lexemes[1]!) ?? 0) > 12 && hourIn(lexemes[1]!)! < 24;
    const rest = isLength && !isHour ? new DateShortcutError('syntax', '', options.input) : readDate(lexemes.slice(1), attempt, options);
    if (!(rest instanceof DateShortcutError) && !isAmount(rest.expression) && !isCount(rest.expression)) return rest;
  }
  const { input, order, shortOrder, dayAfterMonth, hour12, bareHours, allowTime, budget } = options;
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
    const { preferHour = false, isBeforeDay = false, preferClock = false } = attempt;
    const isPast = options.isPast || !allowTime;
    const years = shortOrder === 'dmy' && !hour12 && !dayAfterMonth ? yearsNearby(attempt.context) : undefined;
    const parser = new Parser(tokens, { order, shortOrder, hour12, bareHours, preferHour, isBeforeDay, preferClock, isPast, prefersPast: options.isPast, allowTime, years, thisYear: fromEpochDay(attempt.context.today).year % 100, budget });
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

/** "in der Nacht zum Samstag" and "la nuit du 3 au 4 juin": a night has the name of the day it begins on. */
function readNight(lexemes: readonly Lexeme[], attempt: Attempt, options: ReadOptions): ReadResult<Reading> | null {
  const isNight = (lexeme: Lexeme) => lexeme.readings.some((reading) => reading.length === 1 && reading[0]!.type === 'time' && reading[0]!.isNight);
  const at = lexemes.findIndex((lexeme) => isNight(lexeme) || !can(lexeme, 'filler'));
  const night = lexemes[at];
  if (!night || !isNight(night)) return null;
  const isPair = lexemes[at + 1] !== undefined && can(lexemes[at + 1]!, 'from');
  for (const [left, right] of cuts(lexemes.slice(at + 1), isPair ? ['eve', 'to', 'and'] : ['eve'], 0, true)) {
    const first = left.slice(1);
    if (left.length > 0 !== isPair || (isPair && first.length === 0)) continue;
    const isNamed = right.some((lexeme) => (['month', 'weekday', 'relativeDay', 'date'] as const).some((type) => can(lexeme, type)));
    const last = readDate(right, attempt, options);
    if (last instanceof DateShortcutError || !isNamed || last.start.seconds !== null || last.start.day !== last.end.day) continue;
    const { year, month, day } = fromEpochDay(last.start.day - 1);
    const evening: Lexeme = { ...night, readings: [[{ type: 'date', year, month, day }, night.readings.flat().find((meaning) => meaning.type === 'time')!]] };
    const reading = readDate([evening], attempt, options);
    if (reading instanceof DateShortcutError) return reading;
    if (!isPair) return reading;
    // "la nuit de vendredi à samedi" says twice when it is, "du 3 au 4 juin" with a number alone.
    const names = first.filter((lexeme) => !can(lexeme, 'filler') || can(lexeme, 'number'));
    const [name] = names;
    if (names.length === 1 && isNumber(name!) && hourIn(name!) !== null ? hourIn(name!) !== day : !isSameDay(first, last.start.day - 1, attempt, options)) continue;
    return reading;
  }
  return null;
}

function isSameDay(lexemes: readonly Lexeme[], day: number, { context }: Attempt, options: ReadOptions): boolean {
  // From the week before, "Friday" is this one.
  const reading = readDate(lexemes, { context: { ...context, today: day } }, options);
  return !(reading instanceof DateShortcutError) && reading.start.day === day && reading.start.seconds === null;
}

/** The years that "Okt 25" can be about: this one and the next two, or those of the last five years for a date in the past. */
function yearsNearby({ today, prefer }: Context): number[] {
  const { year } = fromEpochDay(today);
  const [first, last] = prefer === 'future' ? [0, 2] : prefer === 'past' ? [-5, 0] : [-2, 2];
  return Array.from({ length: last - first + 1 }, (_, i) => (year + first + i) % 100);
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
  /** Whether it begins or ends with a period such as "May", which a limit can cut off. */
  startsWhole?: boolean;
  endsWhole?: boolean;
}

/** True for months, weeks and the like, and false for days and times. */
export const isWhole = ({ precision }: Reading): boolean => precision !== 'day' && precision !== 'minute';

/**
 * True for "tomorrow from 9 to 11" and "from tomorrow to the end of the month". In languages where one word means
 * "to" and "at", these could pass for a single date.
 */
export function isSplitRange(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): boolean {
  if (readNight(lexemes, { context }, options)) return false;
  const from = lexemes.findIndex((lexeme) => can(lexeme, 'from'));
  const isFramed = from >= 0 && lexemes.slice(from + 2).some((lexeme) => can(lexeme, 'to') || can(lexeme, 'and'));
  // The Spanish "hoy a mañana" and "sábado 10 a 12".
  const joinsAlike = (left: Lexeme, right: Lexeme | undefined) =>
    right !== undefined && ((can(right, 'time') && can(right, 'relativeDay')) || (can(left, 'time') && can(left, 'relativeDay') && can(right, 'weekday')) || ((hourIn(left) ?? 24) <= 12 && isNumber(right)));
  const isJoined = lexemes.slice(1).some((lexeme, i) => can(lexeme, 'to') && (isAt(lexeme) || joinsAlike(lexemes[i]!, lexemes[i + 2])));
  // "viernes 17 a 19" and the Turkish "9'dan 11'e" and "9 ile 11 arasında" cannot be anything else, but "5'ten 10 dakika önce" is a time.
  const isBetween = lexemes.some((lexeme, i) =>
    i > 0 && can(lexeme, 'to') && !isAt(lexeme) &&
    [lexemes[i - 1], lexemes[i + 1]].every((half) => half && hourIn(half) !== null) && lexemes.slice(i + 2).every((other) => can(other, 'filler')));
  // The Dutch "15 uur voor 1 uur" is an hour from three o'clock on, and not 15 hours before one.
  if (lexemes.some((lexeme) => can(lexeme, 'lasting') && can(lexeme, 'before')) && readLasting(lexemes, context, options)) return true;
  const isElapsed = lexemes.some((lexeme, i) => i > 0 && can(lexeme, 'to') && areElapsed(lexemes.slice(0, i), lexemes.slice(i + 1), lexeme));
  // The Turkish "saat 22'den yarına kadar" lasts until tomorrow.
  const isEnded = can(lexemes.at(-1)!, 'until') && lexemes.slice(1, -1).some((lexeme) => can(lexeme, 'to') && lexeme.readings.some((reading) => reading.some((meaning) => meaning.type === 'filler' && meaning.ending)));
  if (!isFramed && !isJoined && !isBetween && !isElapsed && !isEnded) return false;
  const range = readRange(lexemes, context, { ...options, allowTime: true, budget: { ...options.budget } });
  // What was read as a whole has an expression.
  if (range instanceof DateShortcutError || 'expression' in range) return false;
  // Without a "from", "Friday 17 à 20 h" is a time on that day, but "14 às 16" is not the 14th.
  const isPlain = isNumber(lexemes[0]!) && lexemes[2] !== undefined && isNumber(lexemes[2]) && lexemes.slice(3).every((lexeme) => can(lexeme, 'filler') || can(lexeme, 'time') || can(lexeme, 'hourMark'));
  const isFromNow = can(lexemes[0]!, 'now');
  // "vendredi 9 à 11" is about two hours, unless there is such a Friday soon.
  const [first, , last] = lexemes.slice(-3);
  const isPair = lexemes.length > 3 && !can(lexemes.at(-4)!, 'month') && isNumber(first!) && isNumber(last!) && range.start.seconds !== null && (hourIn(first!) ?? 24) <= 12;
  return range.start.instant !== range.end.instant && (isFramed || isPlain || isPair || isBetween || isElapsed || isFromNow || range.end.seconds === null);
}

/** True for the two halves of the Spanish "30 días atrás a 7 días atrás", which is not 37 days ago. */
function areElapsed(left: readonly Lexeme[], right: readonly Lexeme[], word: Lexeme): boolean {
  const isAgo = (half: readonly Lexeme[]) => half.some((lexeme) => can(lexeme, 'ago')) && half.some((lexeme) => can(lexeme, 'number'));
  // "30 días atrás a hoy".
  const isToday = right.length === 1 && right[0]!.readings.some(([first]) => first?.type === 'now' || (first?.type === 'relativeDay' && first.days <= 0));
  return !isEnding(word) && isAgo(left) && (isAgo(right) || isToday);
}

/** What can be between "from" and "to" in "tomorrow from 9 to 5". */
const HOURS: readonly Meaning['type'][] = ['number', 'clock', 'time', 'date', 'minutes', 'now'];

export function readRange(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): ReadResult<RangeReading> {
  const problems: DateShortcutError[] = [];
  const attempt = (result: ReadResult<RangeReading>): RangeReading | null => {
    if (!(result instanceof DateShortcutError)) return result;
    problems.push(result);
    return null;
  };

  const readWhole = (): ReadResult<Reading> => {
    const reading = readDate(lexemes, { context }, options);
    if (reading instanceof DateShortcutError) return reading;
    // "within this week" is what is left of it.
    const { start, end } = reading;
    if (reading.expression.isUntil && end.seconds === null && start.day < context.today && end.day >= context.today) return { ...reading, start: wholeDay(context) };
    if (!reading.expression.isWithin || reading.isSpan) return reading;
    // "within 3 days" is any time until then.
    const range = ordered(reading.end.seconds === null ? wholeDay(context) : rightNow(context), reading.end, lexemes, options);
    return range instanceof DateShortcutError ? range : { ...reading, ...range, isSpan: true };
  };
  const night = readNight(lexemes, { context }, options);
  if (night) return night;
  const amounts = readAmounts(lexemes, context, options) ?? readLasting(lexemes, context, options) ?? readEnding(lexemes, context, options);
  if (amounts) return amounts;
  const named = readNamedDays(lexemes, context, options);
  if (named) return named;
  // "third to last Friday" is no range from the 3rd on.
  if (can(lexemes[0]!, 'ordinal') && lexemes.length > 2 && can(lexemes[1]!, 'to') && lexemes[2]!.readings.some(([first]) => first?.type === 'relative' && first.value === -1)) return misplaced(lexemes[1]!, options.input);
  const week = readWeekOf(lexemes, context, options);
  if (week) return week;
  // The Dutch "tussen 10-6 en 14-6" is about two days, and neither from ten to six nor from two to six.
  const isDashedDay = (half: readonly Lexeme[]) => half.every((lexeme, i) => (i === half.length - 1 ? lexeme.readings.some(([first]) => first?.type === 'date' && first.dashed) : can(lexeme, 'filler')));
  for (const [left, right] of cuts(can(lexemes[0]!, 'from') ? lexemes.slice(1) : lexemes, ['to', 'and'])) {
    const days = isDashedDay(left) && isDashedDay(right) && readHalves(left, right, context, options);
    if (days && !(days instanceof DateShortcutError) && days.start.seconds === null) return days;
  }
  const daily = dailyHours(lexemes, context, options);
  if (daily > 0) return misplaced(lexemes[daily]!, options.input);

  // "tomorrow from 9 to 5": what is between "from" and "to" can only be hours.
  for (let i = 1; i < lexemes.length - 1; i++) {
    // The Italian "- tra 3 giorni alle 9" is where a range ends, in 3 days.
    if (!can(lexemes[i]!, 'from') || can(lexemes[i - 1]!, 'sign')) continue;
    for (const [left, right] of [...cuts(lexemes, ['to', 'and'], i + 2), ...cuts(lexemes, ['sign'], i + 1)]) {
      // "del 3 al 7 de junio de 2025 a las 12" has a month there, and a year.
      const hour = left.slice(i + 1).find((lexeme) => HOURS.some((type) => can(lexeme, type)) || !can(lexeme, 'filler'));
      const isYear = hour && isYearNumber(hour) && can(lexemes[i]!, 'filler') && left.slice(0, i).some((lexeme) => can(lexeme, 'month'));
      if (!hour || isYear || !HOURS.some((type) => can(hour, type)) || (isAt(lexemes[i]!) && isMinutesOf(left, right))) continue;
      const range = readHours([...left.slice(0, i), ...left.slice(i + 1)], right, context, options);
      if (range) return range;
    }
  }

  if (lexemes.length > 1 && can(lexemes[0]!, 'from')) {
    // "from 9am-5pm" and "from Monday - Friday".
    const body = lexemes.slice(1);
    for (const [left, right] of isAt(lexemes[0]!) ? cuts(body, ['sign']) : []) {
      // The Italian "dalle 9-11" is never about days.
      const hours = readHours(left, right, context, options);
      if (hours) return hours;
    }
    const range = cuts(body, ['sign']).next().value && readRange(body, context, options);
    if (range && !(range instanceof DateShortcutError) && isBefore(range.start, range.end)) return range;
  }

  const separators = lexemes.flatMap(({ separator }, i) => (separator ? [i] : []));
  if (separators.length > 0) {
    if (separators.length > 1) return misplaced(lexemes[separators[1]!]!, options.input);
    return readHalves(lexemes.slice(0, separators[0]), lexemes.slice(separators[0]! + 1), context, options);
  }

  // "Mon 10-11" and "10-11 Monday" are appointments, whether or not some Monday close by is a 10th. Returns the two halves
  // with the day in front, so that "9 to 5 in 3 days" has the same day on both sides.
  const appointment = (left: readonly Lexeme[], half: readonly Lexeme[], word: Lexeme): [Lexeme[], Lexeme[]] | null => {
    // The Turkish "cuma 9-17 arası" ends with a small word.
    const right = half.slice(0, half.findLastIndex((lexeme) => !can(lexeme, 'filler')) + 1);
    if (right.length === 0) return null;
    const [first, last] = [left.at(-1)!, right[0]!];
    const [from, to] = [hourIn(first), hourIn(last)];
    const isMarked = right.length > 2 && can(right[1]!, 'hourMark');
    const names = right.length === 1 ? left.slice(0, -1) : left.length === 1 ? right.slice(isMarked ? 2 : 1) : [];
    if (from === null || to === null || names.length === 0 || (right.length === 1 && can(names.at(-1)!, 'and'))) return null;
    // "vendredi 17 au 19" has an article, which hours do not take.
    if (/^(?:au|al|ao)$/i.test(options.input.slice(word.start, word.end))) return null;
    const named = readDate(names, { context }, options);
    if (named instanceof DateShortcutError || named.start.seconds !== null) return null;
    // "10-12 June 20" is about two hours and not about three days of 2020, but "10-12 June 24" may be about 2024. The 3 in
    // "14-16 June 3" is no year at all.
    const { year } = fromEpochDay(context.today);
    const maybeYear = names.at(-1)!;
    const isDigit = maybeYear.end - maybeYear.start === 1;
    const isFarYear = right.length > 1 && (options.hour12 || options.dayAfterMonth) &&
      (isDigit || (context.prefer !== 'past' && to <= 12 && Math.abs(expandedYear(maybeYear, year) - year) > 2));
    // In the Turkish "17 Mayıs 14'ten 16'ya" the endings go with hours.
    const isDayFirst = right.length > 1 && can(names[0]!, 'unit') && named.expression.month === undefined;
    // In "9-5 Friday, July 5" and "9-5 on July 5", a day of its own comes after the numbers.
    const { day: date, month } = named.expression;
    const isNext = right.length > 1 && date !== undefined && month !== undefined &&
      names.some((lexeme, i) => can(lexeme, 'weekday') || can(lexeme, 'ordinal') || (i === 0 && lexeme.readings.some(([first]) => first?.type === 'filler' && first.on)));
    if (isNext && from <= 24 && to <= 24 && from !== to) return [[...names, { ...word, readings: [[{ type: 'filler', at: true }]] }, first], [last]];
    if (date !== undefined && !isFarYear && !isDayFirst && !(right.length === 1 && isEnding(word))) return null;
    // The 9 in "last day of May 9-17" is no day of May.
    const halves: [Lexeme[], Lexeme[]] = [[...names, { ...word, readings: [[{ type: 'filler', at: true }]] }, first], [last]];
    // "June 9-17" and "next month 9-17" are days, and "first day of next month 9-17" are hours.
    if (!names.some((lexeme) => can(lexeme, 'weekday'))) return !named.isSpan && from <= 24 && to <= 24 && from !== to ? halves : null;
    if (from <= 12 && to <= 12) return halves;
    // Where people use am and pm, "Fri 17-19" are days, unless there is no such Friday soon.
    const day = options.hour12 && readDate(right.length === 1 ? left : [...names, first], { context }, options);
    const isSoon = day && !(day instanceof DateShortcutError) && Math.abs(day.start.day - context.today) <= NEAR_DAYS;
    return !isSoon && from <= 24 && to <= 24 ? halves : null;
  };

  // "lundi 3 à 9h" and "viernes 24 a las 9" are about a time on that day if it is close by, and if it makes no sense that
  // something goes on from three to nine or from midnight on. "vendredi 9 à 11" and "vendredi 22 à 2" are hours.
  const isTimeOnDay = (left: readonly Lexeme[], right: readonly Lexeme[], word: Lexeme): boolean => {
    const from = hourIn(left.at(-1)!);
    if (from === null || !isAt(word) || !left.slice(0, -1).some((lexeme) => can(lexeme, 'weekday'))) return false;
    const to = hourIn(right[0]!) ?? clockIn(right[0]!);
    if (to === null || (from >= 20 && from < 24 && to <= 6)) return false;
    // "vendredi 17 à 20h15", "vendredi 7 à 14h" and "viernes 7 a las 14" say "hour" or "o'clock" only once, unlike "vendredi 9 à 11".
    const isMarked = right.length > 1 || clockIn(right[0]!) !== null || !/^(?:à|às)$/i.test(options.input.slice(word.start, word.end));
    if (from >= 7 && from <= 12 && from < to && !isMarked) return false;
    const day = readDate(left, { context }, options);
    return !(day instanceof DateShortcutError) && day.expression.day === from && Math.abs(day.start.day - context.today) <= NEAR_DAYS;
  };

  // "from Monday to Friday", "between Monday and Friday", "Monday to Friday".
  let whole: ReadResult<Reading> | undefined;
  const wordSplit = (body: readonly Lexeme[], words: Meaning['type'][], hasHours = false): RangeReading | null => {
    const isFramed = words.includes('and');
    for (const [left, rest, word] of cuts(body, words)) {
      // "del 9 al 11 de la mañana" may be about hours, but "del 17 al 20 por la noche" is not.
      const areHours = left.length === 1 && [left, rest].every(([first]) => (hourIn(first!) ?? 24) <= 12) && rest.some((lexeme) => can(lexeme, 'time'));
      const right = areHours ? rest : asDay(word, rest);
      // The dash in "venerdì alle 17 - tra 3 giorni alle 9" is where the range is, and subtracts nothing.
      if (left.some((lexeme, i) => i > 0 && can(lexeme, 'in') && can(left[i - 1]!, 'sign'))) continue;
      // In "del viernes a las 17 al lunes a las 9", the first "a las" says when the first day begins.
      if (left.some(isDayName) && saysWhen(word, right) && goesOn(right)) continue;
      // "entro domani alle 17" and "d'ici vendredi à 12h" last until then.
      if (isAt(word) && can(lexemes[0]!, 'until') && !can(lexemes[0]!, 'from')) continue;
      // The "e" in "tra 2 ore e 15 minuti" adds something up.
      if (can(word, 'and') && !can(word, 'to') && isHourAndMinutes(left, right)) continue;
      // So does the first one in "dalle 8 e 30 alle 9 e 15".
      if (hasHours && can(word, 'and') && !can(word, 'to') && isMinutesOf(left, right)) continue;
      if (areElapsed(left, right, word)) {
        const range = attempt(readHalves(left, right, context, options));
        if (range) return range;
      }
      if (isTimeOnDay(left, right, word)) {
        whole ??= readWhole();
        if (!(whole instanceof DateShortcutError)) return whole;
      }
      // "de lundi au 24" and "de hoy al 20".
      const isUntilDay = right.length === 1 && (isNumber(right[0]!) || can(right[0]!, 'ordinal')) && word.readings.some(([first]) => first?.type === 'to' && first.day);
      if (isUntilDay && left.some((lexeme) => can(lexeme, 'weekday') || can(lexeme, 'relativeDay'))) {
        const range = attempt(readHalves(left, [{ ...word, readings: [[{ type: 'filler', on: true }]] }, ...right], context, options));
        if (range) return range;
      }
      // Some languages have one word for "to" and "at": "9h à 17h" is a range, "ce soir à 20h" is not.
      const hourly = isClockPair(left, right) ? [left, right] as const : (can(word, 'to') || (isFramed && can(word, 'and'))) && appointment(left, right, word);
      if (hourly) {
        const hours = readHours(...hourly, context, options);
        if (hours) return hours;
      }
      // The Spanish "hoy al mediodía" is no way from now to noon, but "hoy a mañana" are two days.
      const isPart = (lexeme: Lexeme) => can(lexeme, 'time') && !can(lexeme, 'relativeDay');
      const isHourly = (lexeme: Lexeme) => isPart(lexeme) || can(lexeme, 'filler') || can(lexeme, 'number') || can(lexeme, 'clock') || can(lexeme, 'hourMark');
      const isMoment = right.every((lexeme) => isPart(lexeme) || can(lexeme, 'filler')) || (isPart(right[0]!) && right.length > 2 && isAt(right[1]!) && right.every(isHourly));
      // The Turkish "cumadan 3 gün önce" is three days before Friday, and "from Friday" as well.
      const isCounted = right.length > 2 && isNumber(right[0]!) && (can(right.at(-1)!, 'ago') || can(right.at(-1)!, 'in'));
      // "1 hazirandan önceki cuma" is the Friday before June 1, and "pazartesiden sonraki cumaya" goes from Monday to Friday.
      const isDayBefore = right.length === 1 && right[0]!.readings.some(([first]) => first?.type === 'relativeDay' && first.days === -2);
      const isNearby = right.length === 2 && right[0]!.readings.some(([first]) => first?.type === 'relative' && first.nearby);
      const isAblative = word.readings.some((reading) => reading.some((meaning) => meaning.type === 'filler' && meaning.ending));
      const isNextTo = isAblative && (isDayBefore || (isNearby && !/(?:y[ae]|ara|güne|yıla)$/iu.test(options.input.slice(right[1]!.start, right[1]!.end))));
      if (!hasHours && !can(word, 'until') && can(word, 'filler') && (isMoment || isCounted || isNextTo)) {
        whole ??= readWhole();
        if (!(whole instanceof DateShortcutError)) return whole;
      }
      // The "dalle" of "dalle 22 a domani" makes an hour of the number, and is not part of the first half.
      const isHour = hasHours && left.length === 1 && hourIn(left[0]!) !== null;
      const begin: readonly Lexeme[] = isHour ? [{ ...left[0]!, readings: [[{ type: 'filler', at: true }]] }, ...left] : left;
      if (hasHours || isAt(word) || isEnding(word)) {
        const hasFiller = left.some((lexeme) => can(lexeme, 'filler') && !isAt(lexeme) && !can(lexeme, 'and'));
        // "segunda 20 a sexta 24" has a day on both sides, so the numbers are no hours.
        const areDays = [left, right].every((half) => half.some((lexeme) => can(lexeme, 'weekday') || can(lexeme, 'month')));
        const hours = readHours(left, right, context, options, !hasFiller && !areDays);
        if (hours) return hours;
        // "de demain à la fin du mois" names two days, and "ce soir à 20 h" a time.
        const halves = isDay(right, context, options) && readHalves(begin, right, context, options);
        if (halves && !(halves instanceof DateShortcutError)) return halves;
        whole ??= readWhole();
        if (!(whole instanceof DateShortcutError)) return whole;
      }
      // "hoy hasta las 18": the number is an hour, and "hasta las" is not there anymore to say so.
      const hour: Lexeme[] = can(word, 'until') && isAt(word) ? [{ ...word, readings: [[{ type: 'filler', at: true }]] }] : [];
      const range = attempt(readHalves(begin, [...hour, ...right], context, options));
      if (range) return range;
    }
    return null;
  };
  const framed = lexemes.length > 0 && can(lexemes[0]!, 'from');
  const bySplit =
    (framed && wordSplit(asDay(lexemes[0]!, lexemes.slice(1)), ['to', 'and'], isAt(lexemes[0]!))) || wordSplit(lexemes, ['to']);
  if (bySplit) return bySplit;

  // The Swedish "för 3 dagar sedan" was three days ago, even though "sedan" alone means "since".
  if (lexemes.length > 1 && can(lexemes.at(-1)!, 'ago') && can(lexemes.at(-1)!, 'since')) {
    whole ??= readWhole();
    if (!(whole instanceof DateShortcutError)) return whole;
  }

  // "since Monday", or with the word at the end, as in Turkish.
  for (const [word, read] of [['since', readSince], ['until', readUntil]] as const) {
    if (lexemes.length < 2) break;
    for (const [marker, body] of [[lexemes[0]!, lexemes.slice(1)], [lexemes.at(-1)!, lexemes.slice(0, -1)]] as const) {
      if (can(marker, 'in')) {
        // The French "d'ici 24h" is within 24 hours, and "d'ici 17h" by five o'clock.
        whole ??= readWhole();
        if (!(whole instanceof DateShortcutError) && whole.isSpan) return whole;
      }
      const range = can(marker, word) && attempt(read(asDay(marker, body), { context, preferHour: isAt(marker) }, options, marker));
      if (range) return range;
    }
  }

  // A minus is a subtraction where it can be one ("t - 3d") and a dash otherwise ("mon - fri"). Between two times it
  // is always a dash, even in "14h - 16h", where "16h" could be sixteen hours.
  // Where a date is written with a dash, the "17-5" in "17-5 10-12" is one.
  const isDate = (word: Lexeme) => word !== lexemes.at(-1) && word.readings.some(([first]) => first?.type === 'date');
  const dashes = [...cuts(lexemes, ['sign'])].sort((a, b) => Number(isDate(a[2])) - Number(isDate(b[2])));
  for (const [left, right, word] of dashes) {
    const isTimed = isTime(readDate(right, { context }, options));
    const named = isClockPair(left, right) ? null : appointment(left, right, word);
    // Where dates are written like that, "Wed 22-5" is one if it can be.
    if (named && word.readings.some(([first]) => first?.type === 'date' && !first.unusual)) {
      whole ??= readWhole();
      if (!(whole instanceof DateShortcutError)) return whole;
    }
    const areHours = isClockPair(left, right) || named !== null;
    const range = (isTimed || areHours) && readHours(...(named ?? [left, right] as const), context, options, !isTimed);
    if (range) return range;
    // "9-5" on its own is a range too, unless dates are written like that.
    const isDashed = lexemes.length === 1 && lexemes[0]!.readings.some(([first]) => first?.type === 'date' && first.dashed && first.unusual);
    const halves = isDashed && attempt(readHalves(left, right, context, options));
    if (halves) return halves;
  }
  whole ??= readWhole();
  // "30 days" are the next ones, or the last ones in a form that asks about the past. "+30d" is a single day.
  if (!(whole instanceof DateShortcutError) && isAmount(whole.expression) && !lexemes.some((lexeme) => can(lexeme, 'sign'))) {
    const value = context.prefer === 'past' ? -1 : 1;
    const span = readDate([{ ...lexemes[0]!, readings: [[{ type: 'relative', value }]] }, ...lexemes], { context }, options);
    if (!(span instanceof DateShortcutError) && span.isSpan) return span;
  }
  if (!(whole instanceof DateShortcutError)) return whole;
  for (const [left, right] of dashes) {
    const range = attempt(readHalves(left, right, context, options));
    if (range) return range;
  }

  const list = readList(lexemes, context, options);
  if (list) return list;

  // A half that names something impossible says more than the complaint about the connecting word.
  return problems.find(({ code }) => code !== 'syntax') ?? (whole.code === 'syntax' ? (problems.at(-1) ?? whole) : whole);
}

/** "week of 21 to 24 May" and "semana del 21 al 24 de mayo" are about these days, and not about the week of the first one. */
function readWeekOf(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): RangeReading | null {
  let i = 0;
  while (i < lexemes.length && can(lexemes[i]!, 'filler') && !can(lexemes[i]!, 'number')) i++;
  if (!lexemes[i]?.readings.some(([first, ...rest]) => first?.type === 'unit' && first.unit === 'week' && !first.plural && rest.length === 0)) return null;
  const from = ++i;
  while (i < lexemes.length && (can(lexemes[i]!, 'filler') || can(lexemes[i]!, 'from')) && !can(lexemes[i]!, 'number')) i++;
  const isDay = i > from && lexemes[i] && ['number', 'ordinal', 'month', 'date'].some((type) => can(lexemes[i]!, type as Meaning['type']));
  if (!isDay || lexemes.slice(i).some((lexeme) => can(lexeme, 'unit') && !can(lexeme, 'to'))) return null;
  const isPair = lexemes.slice(i + 1).some((lexeme) => can(lexeme, 'to') || can(lexeme, 'sign')) || /\d[-–—]\d/.test(options.input);
  if (!isPair) return null;
  const days = readRange(lexemes.slice(i), context, options);
  return days instanceof DateShortcutError || days.start.seconds !== null || days.end.seconds !== null || days.end.day === days.start.day ? null : days;
}

/** "Saturday and Sunday" and "this and next week": two that follow each other are a range. */
function readList(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): RangeReading | null {
  for (const [start, end] of cuts(lexemes, ['and'])) {
    // "1st and 2nd quarter".
    const [left, right] = asParts(start, end, context, options) ?? [start, end];
    // The unit is only said once.
    const isShort = left.length === 1 && right.length > 1 && can(left[0]!, 'relative') && can(right[0]!, 'relative');
    const first = readDate(isShort ? [...left, ...right.slice(1)] : left, { context }, options);
    if (first instanceof DateShortcutError || first.isSpan || first.end.seconds !== null) continue;
    const second = readDate(right, { context: { ...context, prefer: 'future', anchor: first.start } }, options);
    if (second instanceof DateShortcutError || second.isSpan || second.end.seconds !== null) continue;
    if (second.start.day !== first.end.day + 1) continue;
    // In May, "Q1 and Q2" have already begun.
    const joined = isShort ? null : readHalves(left, right, context, options);
    const isSame = joined && !(joined instanceof DateShortcutError) && Math.abs(joined.end.day - joined.start.day - (second.end.day - first.start.day)) <= 1;
    return isSame ? joined : { start: first.start, end: second.end };
  }
  return null;
}

/** The hour that a number on its own can be, or null. */
function hourIn({ readings }: Lexeme): number | null {
  const [first, ...rest] = readings.length === 1 ? readings[0]! : [];
  return first?.type === 'number' && rest.length === 0 && first.digits.length > 0 && first.digits.length <= 2 && first.value > 0 ? first.value : null;
}

/** The year that "20" stands for, or the current one for anything else. */
function expandedYear({ readings }: Lexeme, current: number): number {
  const [first] = readings.length === 1 ? readings[0]! : [];
  return first?.type === 'number' && first.digits.length === 2 ? current - (current % 100) + first.value : current;
}

function isYearNumber({ readings }: Lexeme): boolean {
  return readings.some(([first]) => first?.type === 'number' && first.digits.length === 4 && isPlausibleYear(first.value));
}

/** The hour of a time such as "9:30", or null. */
function clockIn({ readings }: Lexeme): number | null {
  const clock = readings.map(([first]) => first).find((first) => first?.type === 'clock');
  return clock?.type === 'clock' ? clock.hour : null;
}

function can({ readings }: Lexeme, type: Meaning['type']): boolean {
  return readings.some(([first]) => first?.type === type);
}

function isAt({ readings }: Lexeme): boolean {
  return readings.some(([first]) => (first?.type === 'filler' || first?.type === 'until') && first.at);
}

/** The "20 au soir" after "au", which is a day and no hour. The article is a part of the word before it. */
function asDay(word: Lexeme, lexemes: readonly Lexeme[]): Lexeme[] {
  const isMarked = word.readings.some((reading) => reading.some((meaning) => 'onDay' in meaning && meaning.onDay));
  const next = lexemes.findIndex((lexeme, i) => i > 0 && !can(lexeme, 'filler'));
  if (!isMarked || next < 0 || !isNumber(lexemes[0]!)) return [...lexemes];
  const isDay = can(lexemes[next]!, 'time') || (isAt(lexemes[next - 1]!) && (can(word, 'to') || (hourIn(lexemes[0]!) ?? 0) > 12));
  return isDay ? [{ ...word, readings: [[{ type: 'filler', onDay: true }]] }, ...lexemes] : [...lexemes];
}

/** True for "Friday", "tomorrow", "June" and "24/5". */
function isDayName(lexeme: Lexeme): boolean {
  return (['weekday', 'relativeDay', 'month', 'date'] as const).some((type) => can(lexeme, type));
}

/** True for the "a las 17" and "à noite" after a day, even though "a las" and "à" also mean "to". */
function saysWhen(word: Lexeme, [first]: readonly Lexeme[]): boolean {
  return (can(first!, 'time') && !can(first!, 'relativeDay')) || (isAt(word) && (can(first!, 'number') || can(first!, 'clock')));
}

/** True for the "17 al lunes a las 9" that is left of "viernes a las 17 al lunes a las 9": the range ends further on. */
function goesOn(lexemes: readonly Lexeme[]): boolean {
  return lexemes.some((word, i) => {
    const next = lexemes[i + 1];
    if (i === 0 || !next) return false;
    if (can(word, 'to')) return isDayName(next) || isNumber(next) || can(next, 'ordinal') || saysWhen(word, [next]);
    return can(word, 'sign') && !isNumber(next) && clockIn(next) === null;
  });
}

function isEnding({ readings }: Lexeme): boolean {
  return readings.some((reading) => reading.some((meaning) => meaning.type === 'to' && meaning.isEnding));
}

/** True for "2 hours" and "15 minutes". */
function isHourAndMinutes(left: readonly Lexeme[], right: readonly Lexeme[]): boolean {
  const is = (lexeme: Lexeme | undefined, unit: string) =>
    lexeme?.readings.some(([first]) => first?.type === 'unit' && first.unit === unit) ?? false;
  return is(left.at(-1), 'hour') && right.length > 1 && isNumber(right[0]!) && is(right[1], 'minute');
}

/** True for the "8" and the "30 alle 9" of "dalle 8 e 30 alle 9". */
function isMinutesOf(left: readonly Lexeme[], right: readonly Lexeme[]): boolean {
  if (hourIn(left.at(-1)!) === null || right.length < 3 || !(can(right[1]!, 'to') || can(right[1]!, 'and'))) return false;
  return right[0]!.readings.some(([first]) => first?.type === 'number' && first.digits.length === 2 && first.value < 60);
}

/** True for something that says a day in words: "the end of the month", but not "20", "20 hours" or "8 in the evening". */
function isDay(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): boolean {
  const reading = readDate(lexemes, { context }, options);
  if (reading instanceof DateShortcutError || reading.isSpan || reading.start.seconds !== null) return false;
  return !isBareDay(reading.expression) && !isCount(reading.expression);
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
  isOpen = false,
): Generator<[left: Lexeme[], right: Lexeme[], word: Lexeme]> {
  const matches = (meaning: Meaning) => types.includes(meaning.type) && !(meaning.type === 'sign' && meaning.value === 1);
  for (let i = from; i < lexemes.length; i++) {
    const lexeme = lexemes[i]!;
    if (lexeme.separator && types.includes('sign') && i > 0 && i < lexemes.length - 1) {
      yield [lexemes.slice(0, i), lexemes.slice(i + 1), lexeme];
    }
    for (const reading of lexeme.readings) {
      const at = reading.findIndex(matches);
      if (at < 0) continue;
      const part = (meanings: Meaning[]): Lexeme[] => (meanings.length > 0 ? [{ ...lexeme, readings: [meanings] }] : []);
      const left = [...lexemes.slice(0, i), ...part(reading.slice(0, at))];
      const right = [...part(reading.slice(at + 1)), ...lexemes.slice(i + 1)];
      if ((left.length > 0 || isOpen) && right.length > 0) yield [left, right, lexeme];
      break;
    }
  }
}

/** "3-5 days", "in 2 to 3 weeks" and "3-5 days ago": the unit stands only at the end. */
function readAmounts(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): RangeReading | null {
  for (const [left, right, word] of cuts(lexemes, ['to', 'and', 'sign'])) {
    const first = left.at(-1)!;
    const [last, unit] = right;
    if (!isNumber(first) || !last || !isNumber(last) || !unit || !can(unit, 'unit') || can(unit, 'hourMark')) continue;
    const prefix = left.slice(0, -1);
    const isFramed = prefix.length > 0 && can(prefix[0]!, 'from');
    if (can(word, 'and') && !can(word, 'to') && !isFramed) continue;
    const small = isFramed ? prefix.slice(1) : prefix;
    // "de 9 a 17 horas" and "9 - 17 Stunden" are times.
    const hours = unit.readings.some(([meaning]) => meaning?.type === 'unit' && meaning.unit === 'hour');
    if (hours && small.length === 0 && (isFramed ? !can(word, 'and') : isAt(word) || (!options.hour12 && isWorkingDay(first, last)))) {
      return readHours([first], right, context, options);
    }
    if (!small.every((lexeme) => can(lexeme, 'in') || can(lexeme, 'ago') || can(lexeme, 'filler'))) continue;
    // The Portuguese "das 9 às 11 dia 17" are two hours of the 17th.
    if (right.length === 3 && isNumber(right[2]!) && unit.readings.some(([meaning]) => meaning?.type === 'unit' && meaning.unit === 'day')) continue;
    const from = readDate([...small, first, ...right.slice(1)], { context }, options);
    const to = readDate([...small, ...right], { context }, options);
    if (from instanceof DateShortcutError || to instanceof DateShortcutError || from.isSpan || to.isSpan) continue;
    if (![from, to].every(({ expression: e }) => [...e.operations, ...e.deferred].some(({ type }) => type === 'shift'))) continue;
    if (!isBefore(to.end, from.start)) return { start: from.start, end: to.end };
    // "3-5 days ago" begins five days ago.
    if (first.readings[0]![0]!.type === 'number' && last.readings[0]![0]!.type === 'number') {
      if (first.readings[0]![0].value < last.readings[0]![0].value) return { start: to.start, end: from.end };
    }
  }
  return null;
}

/** "June 3 for 2 weeks" and "for 2 weeks from June 3" are "2 weeks starting June 3". */
function readLasting(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): RangeReading | null {
  // The Dutch "3 dagen voor maandag" counts back from Monday, and "maandag voor 3 dagen" lasts three days.
  const at = lexemes.findIndex((lexeme, i) => {
    if (!can(lexeme, 'lasting')) return false;
    const [amount, unit] = [lexemes[i + 1], lexemes[i + 2]];
    // "voor 9 uur" and the French "pour 17h" are about a time, unless there is one already: "morgen 15 uur voor 1 uur".
    const isTimed = lexemes.slice(0, i).some((other) => can(other, 'clock') || can(other, 'hourMark'));
    if (amount && unit && !isTimed && can(unit, 'hourMark') && (can(lexeme, 'before') || (hourIn(amount) ?? 0) > 12)) return false;
    return !can(lexeme, 'before') || (unit !== undefined && can(unit, 'unit'));
  });
  const [first, number, unit] = [lexemes[0]!, lexemes.at(-2), lexemes.at(-1)!];
  const isFrom = can(first, 'from') || first.readings.some(([meaning]) => meaning?.type === 'since' && meaning.orFrom);
  if (at < 0 && lexemes.length > 3 && isFrom && !lexemes.slice(1, -2).some((lexeme) => can(lexeme, 'to') || can(lexeme, 'and')) && number && isNumber(number) && can(unit, 'unit') && !can(unit, 'hourMark')) {
    // The German "ab Montag 2 Wochen" needs no other word.
    const start = readDate(lexemes.slice(1, -2), { context }, options);
    if (start instanceof DateShortcutError || start.isSpan || start.precision === 'month' || isBareDay(start.expression)) return null;
    const reading = readDate([number, unit, { ...first, readings: [[{ type: 'starting' }]] }, ...lexemes.slice(1, -2)], { context }, options);
    return reading instanceof DateShortcutError || !reading.expression.lasting ? null : { start: reading.start, end: reading.end };
  }
  if (at < 0 || at === lexemes.length - 1) return null;
  const starting = (lexeme: Lexeme): Lexeme => ({ ...lexeme, readings: [[{ type: 'starting' }]] });
  const rest = lexemes.slice(at + 1);
  if (at === 0 && can(rest.at(-1)!, 'unit')) {
    // "for 3 days" begins now.
    const isTimed = rest.at(-1)!.readings.some(([first]) => first?.type === 'unit' && (first.unit === 'hour' || first.unit === 'minute'));
    const now: Meaning = isTimed ? { type: 'now' } : { type: 'relativeDay', days: 0 };
    return readLasting([{ ...rest[0]!, readings: [[now]] }, ...lexemes], context, options);
  }
  const from = at > 0 ? -1 : rest.findIndex((lexeme) => can(lexeme, 'from') || can(lexeme, 'starting'));
  if (at === 0 && (from < 1 || from === rest.length - 1)) return null;
  // "starting tomorrow for 2 weeks".
  const begin = at > 1 && (can(lexemes[0]!, 'from') || can(lexemes[0]!, 'starting')) ? 1 : 0;
  const turned = at > 0
    ? [...rest, starting(lexemes[at]!), ...lexemes.slice(begin, at)]
    : [...rest.slice(0, from), starting(rest[from]!), ...rest.slice(from + 1)];
  const reading = readDate(turned, { context }, options);
  return reading instanceof DateShortcutError || !reading.expression.lasting ? null : { start: reading.start, end: reading.end };
}

/** "week ending Friday" and "30 days ending May 31": the last day is one of them. */
function readEnding(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): RangeReading | null {
  // "30 days ending today" and "30 days to today".
  const isTo = lexemes.length > 3 && isNumber(lexemes[0]!) && can(lexemes[1]!, 'unit') && ['to', 'until'].some((type) => can(lexemes[2]!, type as Meaning['type']));
  const at = isTo ? 2 : lexemes.findIndex((lexeme) => can(lexeme, 'ending'));
  if (at < 1) return null;
  const length = lexemes.slice(0, at).filter((lexeme) => !can(lexeme, 'filler') || can(lexeme, 'number'));
  const [first, unit = first] = length;
  if (length.length === 0 || length.length > 2 || !can(unit!, 'unit') || (length.length === 2 && !can(first!, 'number'))) return null;
  const amount: Lexeme[] = length.length === 2 ? length : [{ ...first!, readings: [[{ type: 'number', value: 1, digits: '' }]] }, unit!];
  const end = readDate(lexemes.slice(at + 1), { context }, options);
  if (end instanceof DateShortcutError || end.isSpan || end.end.seconds !== null) return null;
  // "2 weeks to 3 weeks" is no length.
  if (isTo && (isCount(end.expression) || isBareDay(end.expression))) return null;
  // The quarter ending June 30 begins three months before July 1.
  const word = (meaning: Meaning): Lexeme => ({ ...lexemes[at]!, readings: [[meaning]] });
  const next = fromEpochDay(end.end.day + 1);
  const start = readDate([...amount, word({ type: 'before' }), word({ type: 'date', year: next.year, month: next.month, day: next.day })], { context }, options);
  return start instanceof DateShortcutError || start.start.seconds !== null ? null : { start: start.start, end: end.end };
}

/** True for 9 and 17, but not for 24 and 48. */
function isWorkingDay(first: Lexeme, last: Lexeme): boolean {
  const [from, to] = [first, last].map((lexeme) => {
    const meaning = lexeme.readings[0]![0]!;
    return meaning.type === 'number' ? meaning.value : 0;
  }) as [number, number];
  return from <= 12 && to > 12 && to < 24;
}

function readSince(lexemes: readonly Lexeme[], attempt: Attempt, options: ReadOptions, marker: Lexeme): ReadResult<RangeReading> {
  const context: Context = { ...attempt.context, prefer: 'past' };
  if (!attempt.preferHour) lexemes = asDuration(lexemes, context);
  // "since 9" is since nine o'clock where people say it like that, as in "until 9".
  const isShort = options.hour12 && lexemes.length === 1 && (hourIn(lexemes[0]!) ?? 24) <= 12;
  let from = readDate(lexemes, { ...attempt, context, preferHour: attempt.preferHour || isShort }, options);
  if (from instanceof DateShortcutError) return from;
  const isLength = isAmount(from.expression);
  if (isLength) {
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
  if (!options.isPast && !options.isOver && !isLength && marker.readings.some(([first]) => first?.type === 'since' && first.orFrom)) {
    // In May, the Italian "dal 1 giugno" does not mean since last June, and "da oggi" is from now on.
    const nearest = readDate(lexemes, { ...attempt, context: { ...context, prefer: 'nearest' } }, options);
    const isAhead = ({ day, seconds, instant }: Point) => (seconds === null ? day >= context.today : instant >= context.now);
    if (isAhead(start) || (!(nearest instanceof DateShortcutError) && isAhead(nearest.start))) return misplaced(marker, options.input);
  }
  // At 10 am, "since 5" is since five in the morning.
  if (isShort && start.instant > context.now && start.seconds! >= 12 * 3600) start = pointOn(start.day, start.seconds! - 12 * 3600, context);
  // At 10 pm, "since 11pm" began yesterday.
  if (isTimeOnly(from.expression) && start.instant > context.now) start = pointOn(start.day - 1, start.seconds, context);
  const end = start.seconds === null ? wholeDay(context) : rightNow(context);
  return ordered(from.isSpan ? null : start, end, lexemes, options);
}

/**
 * The French "depuis 24 heures" is about a duration, but "depuis 9 heures" about nine o'clock: a time that has just
 * been, and no hour of the night.
 */
function asDuration(lexemes: readonly Lexeme[], context: Context): readonly Lexeme[] {
  const [number, unit] = lexemes;
  if (lexemes.length !== 2 || !isNumber(number!) || !can(unit!, 'unit') || !can(unit!, 'hourMark')) return lexemes;
  const hour = number!.readings[0]![0] as Extract<Meaning, { type: 'number' }>;
  if (hour.value >= 6 && hour.value * 3600 <= context.nowSeconds) return lexemes;
  const readings = unit!.readings.flatMap(([first]): Meaning[][] => {
    if (first?.type !== 'unit') return [];
    const { mark, ...plain } = first;
    return [[plain]];
  });
  return [number!, { ...unit!, readings }];
}

/** The Turkish "5'e kadar" and "cuma 5'e kadar" are about an hour, "28'e kadar" and "3 Haziran'a kadar" are not. */
function isDativeHour(lexemes: readonly Lexeme[], marker: Lexeme): boolean {
  const isDative = (lexeme: Lexeme) => lexeme.readings.some(([first]) => (first?.type === 'until' || first?.type === 'filler') && first.dative);
  const last = lexemes.at(-1)!;
  const rest = isDative(marker) ? lexemes : isDative(last) ? lexemes.slice(0, -1) : [];
  return rest.length > 0 && (hourIn(rest.at(-1)!) ?? 25) <= 24 && rest.slice(0, -1).every((lexeme) => can(lexeme, 'weekday') || can(lexeme, 'relativeDay') || can(lexeme, 'filler'));
}

function readUntil(lexemes: readonly Lexeme[], attempt: Attempt, options: ReadOptions, marker: Lexeme): ReadResult<RangeReading> {
  const context: Context = { ...attempt.context, prefer: 'future' };
  // "until 5" is until five o'clock where people say it like that, and "until 17" until the 17th.
  const isShort = options.hour12 && lexemes.length === 1 && (hourIn(lexemes[0]!) ?? 24) <= 12;
  const preferHour = attempt.preferHour || isShort || isDativeHour(lexemes, marker);
  const to = readDate(lexemes, { ...attempt, context, preferHour }, options);
  if (to instanceof DateShortcutError) return to;
  // "by June" is over when June begins, but this week has begun.
  const isBy = marker.readings.some(([first]) => first?.type === 'until' && first.by);
  let end = isBy && !to.expression.isUntil ? to.start : to.end;
  // "until 9" in the evening is until 9 pm, and "until midnight" until the next one.
  const isOver = isTimeOnly(to.expression) && end.instant < context.now;
  // "bis 9" may be in the evening, but "bis 9 Uhr" and "bis 9:00" are not, where hours go up to 24.
  const isOpen = to.expression.time?.style === 'open' || (to.expression.time?.isLoose && to.expression.time.bare !== undefined);
  const tonight = isOver && isOpen && end.seconds !== null && end.seconds < 12 * 3600 ? pointOn(end.day, end.seconds + 12 * 3600, context) : null;
  if (tonight && tonight.instant > context.now) end = tonight;
  else if (isOver) end = pointOn(end.day + 1, end.seconds, context);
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
  isCount(e) && !e.isFromToday && e.operations.every((operation) => operation.type === 'shift' && operation.amount > 0);

/** True for "+3d", "3 days" and "2 weeks ago": nothing but amounts. */
const isCount = (e: Expression): boolean =>
  Object.keys(e).every((key) => key === 'operations' || key === 'isFromToday' || key === 'isElapsed' || (key === 'deferred' && e.deferred.length === 0)) &&
  e.operations.length > 0 && e.operations.every(({ type }) => type === 'shift');

/** True for dates like "13", "May 13", "Q3" and "H1", whose month or year is left open. */
const isOpenDate = (e: Expression): boolean =>
  (e.day !== undefined || e.month !== undefined || e.quarter !== undefined || e.week !== undefined || (e.half?.unit === 'year' && e.half.relative === undefined)) &&
  e.year === undefined && !e.period && e.yearly === undefined;

/** True for dates that more than one day could be: "13", "May 13", "March", "Friday". */
const isOpen = (e: Expression): boolean => isOpenDate(e) || (e.weekday !== undefined && e.weekdayRelative === undefined);

/** True for "Friday" without anything else. */
const isNakedWeekday = (e: Expression): boolean =>
  e.weekday !== undefined && Object.keys(e).every((key) => ['weekday', 'operations', 'deferred'].includes(key)) &&
  e.operations.length + e.deferred.length === 0;

/** True for "Friday" and "Friday 5pm". */
/** True for "end of month" and "3 days before end of month", where nothing says which month. */
const isPeriodEdge = (e: Expression): boolean =>
  (e.period === undefined || e.period.bare === true) && [...e.operations, ...e.deferred].some((operation) => operation.type === 'edge' && operation.unit !== undefined) &&
  Object.keys(e).every((key) => ['period', 'operations', 'deferred'].includes(key));

const isPlainWeekday = (e: Expression): boolean =>
  e.weekday !== undefined && Object.keys(e).every((key) => ['weekday', 'time', 'operations', 'deferred'].includes(key)) &&
  e.operations.length + e.deferred.length === 0;

/** True for a number that is just a day: "13". */
const isBareDay = (e: Expression): boolean => isDayAlone(e) && e.time === undefined;

/** True for "13" and "the 13th at 9am". */
const isDayAlone = (e: Expression): boolean =>
  e.day !== undefined && e.month === undefined && e.weekday === undefined && e.year === undefined && !e.period && e.operations.length === 0;

function isNumber({ readings }: Lexeme): boolean {
  return readings.some(([first, ...rest]) => first?.type === 'number' && rest.length === 0);
}

/** True for "nine". */
function isNumberWord({ readings }: Lexeme): boolean {
  return readings.some(([first, ...rest]) => first?.type === 'number' && !first.digits && Number.isInteger(first.value) && rest.length === 0);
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

/** The day in "Fri 5" and "Sun, 7 July", and what comes after it. */
function namedDay(half: readonly Lexeme[]): { weekday: number; day: number; rest: readonly Lexeme[] } | null {
  const [name, number, ...rest] = half.filter((lexeme) => !can(lexeme, 'filler') || can(lexeme, 'weekday') || isAt(lexeme));
  const weekday = name?.readings.find((reading) => reading.length === 1 && reading[0]!.type === 'weekday')?.[0];
  const day = number?.readings.find((reading) => reading.length === 1 && (reading[0]!.type === 'number' || reading[0]!.type === 'ordinal'))?.[0];
  if (weekday?.type !== 'weekday' || (day?.type !== 'number' && day?.type !== 'ordinal') || !(day.value >= 1 && day.value <= 31)) return null;
  return { weekday: weekday.weekday, day: day.value, rest };
}

/** "Fri 5 - Sun 7 July" and "Mon 13 - Fri 17": where both days of the week are right, the numbers are no hours. */
function readNamedDays(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): RangeReading | null {
  const isFramed = lexemes.length > 0 && can(lexemes[0]!, 'from');
  for (const [left, right] of cuts(isFramed ? lexemes.slice(1) : lexemes, isFramed ? ['to', 'and', 'sign'] : ['to', 'sign'])) {
    const [from, to] = [namedDay(left), namedDay(right)];
    if (!from || !to || from.rest.length > 0) continue;
    // "Fri 10 to Mon 10" is no whole month.
    if (from.day === to.day && to.day <= 24 && to.rest.length === 0) continue;
    /** The first day, which is less than a month before the last one. */
    const startOf = (last: number): number | null => {
      const first = Array.from({ length: 31 }, (_, i) => last - i - 1).find((day) => fromEpochDay(day).day === from.day);
      return first !== undefined && weekdayOf(first) === from.weekday ? first : null;
    };
    const range = (last: number): RangeReading | null => {
      const first = startOf(last);
      return first === null ? null : { start: pointOn(first, context.defaultTime, context), end: pointOn(last, context.defaultTime, context) };
    };
    if (to.rest.length > 0) {
      const end = readDate(right, { context }, options);
      if (end instanceof DateShortcutError || end.isSpan || end.expression.time || end.expression.day !== to.day || end.expression.month === undefined) continue;
      return range(end.start.day);
    }
    const today = context.anchor?.day ?? context.today;
    const days = Array.from({ length: 2 * NEAR_DAYS + 1 }, (_, i) => today + i - NEAR_DAYS)
      .filter((day) => fromEpochDay(day).day === to.day && weekdayOf(day) === to.weekday && startOf(day) !== null);
    const last = context.prefer === 'past' ? days.findLast((day) => startOf(day)! <= today) : days.find((day) => day >= today) ?? days.at(-1);
    if (last !== undefined) return range(last);
  }
  return null;
}

/** True for the 3 in "3 to 7 June at noon", which is a day like the 7. */
function isDayBefore(left: readonly Lexeme[], right: readonly Lexeme[], context: Context, options: ReadOptions): boolean {
  const last = left.at(-1)!;
  // "del 17 al 20 por la noche".
  if (left.length === 1 && isNumber(last) && right[0]!.readings.some(([first]) => first?.type === 'filler' && first.onDay) && isNumber(right[1] ?? last)) return true;
  // In "2-3pm June 3", the first 3 is an hour.
  const next = right.slice(1).find((lexeme) => !can(lexeme, 'filler'));
  const isNoon = next && isAt(right[1]!) && next.readings.some(([first]) => first?.type === 'time' && first.twelve);
  if (!next || can(next, 'meridiem') || can(next, 'hourMark') || (can(next, 'time') && !isNoon)) return false;
  if (!isNumber(last) || !(isNumber(right[0]!) || can(right[0]!, 'ordinal')) || !right.some((lexeme, i) => can(lexeme, 'month') || can(lexeme, 'relative') || (i === 1 && isAt(lexeme)))) return false;
  if (!left.slice(0, -1).every((lexeme) => can(lexeme, 'weekday') || can(lexeme, 'filler'))) return false;
  const end = readDate(right, { context }, options);
  const isDated = !(end instanceof DateShortcutError) && (end.expression.month !== undefined || end.expression.period?.unit === 'month' || isAt(right[1]!));
  if (end instanceof DateShortcutError || end.start.seconds === null || !isDated || end.expression.time?.bare === 'alone') return false;
  return right[0]!.readings.some(([first]) => (first?.type === 'number' || first?.type === 'ordinal') && first.value === end.expression.day);
}

/**
 * Where the hours begin in "Monday to Friday from 9 to 17", or -1. They are those of every day, which is no range, and
 * must not pass for anything else.
 */
function dailyHours(lexemes: readonly Lexeme[], context: Context, options: ReadOptions): number {
  for (let i = 2; i < lexemes.length - 1; i++) {
    const first = can(lexemes[i]!, 'from') ? i + 1 : i;
    const [from, word, to, ...rest] = lexemes.slice(first);
    if (!from || !word || !to || (hourIn(from) ?? 25) > 24 || (hourIn(to) ?? 25) > 24 || !can(word, 'to')) continue;
    if (!rest.every((lexeme) => can(lexeme, 'hourMark') || can(lexeme, 'filler'))) continue;
    const head = lexemes.slice(0, i);
    if (cuts(head, ['to', 'sign']).next().done) continue;
    const days = readRange(head, context, options);
    if (days instanceof DateShortcutError || 'expression' in days || days.start.day === days.end.day || days.end.seconds !== null) continue;
    // "hasta viernes 24 a las 17" is about one time, on Friday the 24th.
    const dated = isAt(word) && first === i && can(lexemes[i - 1]!, 'weekday') ? readDate([lexemes[i - 1]!, from], { context }, options) : null;
    if (dated && !(dated instanceof DateShortcutError) && dated.expression.day === hourIn(from) && Math.abs(dated.start.day - context.today) <= NEAR_DAYS) continue;
    return i;
  }
  return -1;
}

const isDotted = ({ readings }: Lexeme): boolean => readings.some(([first]) => first?.type === 'date' && first.dotted);

/** Two halves with a time each. Numbers are hours wherever they can be. */
function readHours(
  left: readonly Lexeme[],
  right: readonly Lexeme[],
  context: Context,
  options: ReadOptions,
  preferHour = true,
): RangeReading | null {
  // "9.30 - 11am" are two times, and so is "9.30 to 11:00".
  const preferClock = isDotted(left.at(-1)!) && isTime(readDate(right, { context }, options));
  if (isDayBefore(left, right, context, options)) return null;
  const start = readDate(left, { context, preferHour, preferClock }, options);
  if (start instanceof DateShortcutError || start.start.seconds === null) return null;
  if (!start.expression.now && (!start.expression.time || start.expression.time.part)) return null;
  const range = joinHalves(left, right, start, preferHour, context, options);
  return range instanceof DateShortcutError || range.end.seconds === null ? null : range;
}

/** "1st to 3rd quarter", "22.-24. KW" and "first to third week of June": the first number is no day of a month either. */
function asParts(left: readonly Lexeme[], right: readonly Lexeme[], context: Context, options: ReadOptions): [Lexeme[], Lexeme[]] | null {
  const isCount = (lexeme: Lexeme | undefined) => lexeme !== undefined && (isNumber(lexeme) || can(lexeme, 'ordinal'));
  const from = left.at(-1);
  const at = right.findIndex((lexeme) => !can(lexeme, 'filler') || isCount(lexeme));
  const unit = right[at + 1];
  if (!isCount(from) || !left.slice(0, -1).every((lexeme) => can(lexeme, 'filler')) || !isCount(right[at]) || !unit || !can(unit, 'unit')) return null;
  const [first, last] = [[...left, ...right.slice(at + 1)], [...right]];
  const isPart = (half: Lexeme[]) => {
    const reading = readDate(half, { context }, options);
    if (reading instanceof DateShortcutError) return false;
    const { week, quarter, slice, day, operations } = reading.expression;
    return day === undefined && operations.length === 0 && (week ?? quarter ?? slice) !== undefined;
  };
  return isPart(first) && isPart(last) ? [first, last] : null;
}

function readHalves(
  left: readonly Lexeme[],
  right: readonly Lexeme[],
  context: Context,
  options: ReadOptions,
  isMoved = false,
): ReadResult<RangeReading> {
  if (left.length === 0 || right.length === 0) {
    return new DateShortcutError('syntax', 'A range needs a start and an end.', options.input);
  }
  const [mark, first] = left;
  if (left.length === 2 && isNumber(first!) && isNumber(right[0]!) && isMark(mark!)) {
    // "week 20 - 22", "Q1 - 3" and "week 5 - 10 next year".
    const last = readDate([mark!, ...right], { context }, options);
    if (!(last instanceof DateShortcutError) && (last.expression.week ?? last.expression.quarter) !== undefined) right = [mark!, ...right];
  }
  const parts = asParts(left, right, context, options);
  if (parts) return readHalves(...parts, context, options);
  const years = asMonthYears(left, right, context, options);
  if (years) return readHalves(...years, context, options);
  let start = readDate(left, { context }, options);
  const named = namedDay(left);
  if (named && named.rest.length === 0 && right.length === 1 && can(right[0]!, 'now')) {
    // "Mon 6 to now" begins on the 6th, if that was a Monday, and not at six.
    const begun = readDate(left, { context: { ...context, prefer: 'past' } }, options);
    if (!(begun instanceof DateShortcutError) && fromEpochDay(begun.start.day).day === named.day) return joinHalves(left, right, begun, false, context, options);
  }
  const isAfterComma = left.length > 2 && isNumber(left.at(-1)!) && left.at(-2)!.readings.some(([first]) => first?.type === 'filler' && first.mark);
  if (start instanceof DateShortcutError && (isNumberWord(left.at(-1)!) || isAfterComma)) {
    // "nine to five", "Monday from nine to eleven" and "June 3, 2-4pm".
    const hours = readHours(left, right, context, options);
    if (hours) return hours;
  }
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
      // The 1724 in "Sun, Oct 1 – Tue, Oct 31, 1724" was the year for the weekdays to be right, so it is no time either.
      const { year } = last.expression;
      const isYear = ({ readings: [[first] = [] as Meaning[]] }: Lexeme) => first?.type === 'number' && first.digits === String(year);
      if (year !== undefined && year > 999) right = right.map((lexeme) => (isYear(lexeme) ? { ...lexeme, readings: [[{ type: 'shortYear', year }]] } : lexeme));
    }
  }
  if (start instanceof DateShortcutError) return start;
  const range = joinHalves(left, right, start, false, context, options);
  // "9 - 5pm", "Friday 9 - 5" and "9 - 5 on Friday": when a number makes no sense as a day, it is an hour.
  const isDay = start.start.seconds === null && !(range instanceof DateShortcutError) && range.end.seconds === null;
  if (isDay && !isOfficeHours(start.expression, right)) return range;
  // "Mon 20 to Fri 24 at 17" has a day on both sides, and Monday the 20th is one.
  const [from, to] = [namedDay(left), namedDay(right)];
  const areNamed = from && to && from.rest.length === 0 && start.start.seconds === null && fromEpochDay(start.start.day).day === from.day;
  if (areNamed && !(range instanceof DateShortcutError) && fromEpochDay(range.end.day).day === to.day) return range;
  const hours = readHours(left, right, context, options);
  if (hours || !(range instanceof DateShortcutError) || isMoved) return hours ?? range;
  // "Monday 9am - 5pm next week" and "July 1 - 5 next year": the end says it for the start.
  for (let i = 1; i < right.length; i++) {
    const period = readDate(right.slice(i), { context }, options);
    if (period instanceof DateShortcutError || !period.expression.period || period.isSpan || !isWholePeriod(period.expression)) continue;
    const moved = readHalves([...left, ...right.slice(i)], right.slice(0, i), context, options, true);
    if (!(moved instanceof DateShortcutError)) return moved;
  }
  return range;
}

/** True for "next week" without anything else. */
const isWholePeriod = (e: Expression): boolean =>
  Object.keys(e).every((key) => ['period', 'operations', 'deferred'].includes(key)) && e.operations.length + e.deferred.length === 0;

/**
 * "Jan 25 - Mär 25" is about months where people write the day first, as long as the numbers can be the years of
 * one range: the same one or the next one, close to today.
 */
function asMonthYears(
  left: readonly Lexeme[], right: readonly Lexeme[], context: Context, options: ReadOptions,
): [Lexeme[], Lexeme[]] | null {
  if (options.shortOrder !== 'dmy' || options.hour12 || options.dayAfterMonth) return null;
  const parts = [left, right].map(([month, number, ...rest]) => {
    const name = month?.readings.find(([first]) => first?.type === 'month');
    const year = number?.readings.length === 1 && rest.length === 0 ? number.readings[0]![0] : undefined;
    if (!name || year?.type !== 'number' || year.digits.length !== 2) return null;
    const lexemes: Lexeme[] = [{ ...month!, readings: [name] }, { ...number!, readings: [[{ type: 'shortYear', year: year.value }]] }];
    return { lexemes, year: year.value, name: JSON.stringify(name) };
  });
  const [from, to] = parts;
  const current = fromEpochDay(context.today).year % 100;
  if (!from || !to || from.name === to.name || ![0, 1].includes(to.year - from.year) || Math.abs(from.year - current) > 5) return null;
  return [from.lexemes, to.lexemes];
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

/** "9 to 5", which would end in another month as days, and "9 to 5 Friday". */
function isOfficeHours(from: Expression, [first, ...rest]: readonly Lexeme[]): boolean {
  // The Turkish "9 ile 5 arası" ends with a small word.
  rest = rest.slice(0, rest.findLastIndex((lexeme) => !can(lexeme, 'filler')) + 1);
  const number = first?.readings.length === 1 ? first.readings[0]![0] : undefined;
  if (number?.type !== 'number' || from.day === undefined || from.month !== undefined || from.day > 12) return false;
  if (rest.length === 0) return number.value <= from.day;
  if (from.weekday !== undefined) return false;
  // "9 to 5 May 17" does not go back from the 9th to the 5th of May 2017.
  const isDate = rest.length === 2 && can(rest[0]!, 'month') && isNumber(rest[1]!);
  return rest.every((lexeme) => can(lexeme, 'weekday')) || (isDate && number.value <= from.day);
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
  // "June 3 to the following Friday" counts from June 3, unlike "June 3 to next Friday".
  const isFollowing = ({ readings }: Lexeme) => readings.some(([first]) => first?.type === 'relative' && first.following);
  const isLater = right.some(isFollowing);
  const asComing = (lexeme: Lexeme): Lexeme => (isFollowing(lexeme) ? { ...lexeme, readings: [[{ type: 'relative', value: 1, coming: true }]] } : lexeme);
  // The end is looked for from the start on: "Dec 20 - Jan 5", "mon - fri", "Mar 1 .. +2w".
  const readEnd = (from: Reading, anchor = from.start) => {
    // "in 2 hours to 4 hours" and "now to 4 hours" do not end at four.
    const isAhead = (isCount(from.expression) || from.expression.now === true) && right.length === 2 && isNumber(right[0]!) &&
      right[1]!.readings.some(([first]) => first?.type === 'unit' && (first.unit === 'hour' || first.unit === 'minute') && !first.clock);
    const preferHour = from.start.seconds !== null && !isAhead;
    // In "9.30 - 11.10", both are times if one is.
    const preferClock = preferHour && isDotted(left.at(-1)!) && isDotted(right[0]!);
    // "jun 1 .. +2w" lasts two weeks, but "-7d .. +7d" is a week in both directions.
    const countsFromToday = isCount(from.expression);
    const anchored = { ...context, prefer: 'future' as const, anchor, countsFromToday, ...(isLater && { today: from.start.day }) };
    const half = isLater ? right.map(asComing) : right;
    if (preferHour) {
      // "now until Fri 24" ends on the 24th if that is a Friday soon, and "June 3 24 5pm - June 5 24" in 2024.
      const day = readDate(half, { context: anchored }, options);
      const named = namedDay(half);
      const { weekday, weekdayRelative, day: date } = from.expression;
      // "Monday 9:00 - Friday 14" is over in the same week.
      const isPlain = weekday !== undefined && weekdayRelative === undefined && date === undefined;
      if (!(day instanceof DateShortcutError)) {
        const isNamed = named && fromEpochDay(day.start.day).day === named.day && day.start.day - from.start.day <= (isPlain ? 7 : NEAR_DAYS) && day.start.day >= from.start.day;
        const isSameYear = day.expression.twoDigitYear && from.expression.twoDigitYear && day.expression.year === from.expression.year;
        if (isNamed || isSameYear) return day;
      }
    }
    return readDate(half, { context: anchored, preferHour, isBeforeDay: isTimeOnly(from.expression), preferClock }, options);
  };
  const readStart = (anchor: Point) =>
    readDate(left, { context: { ...context, prefer: 'past', anchor }, preferHour: isHour }, options);

  // Within limits that are far away, everything counts from there.
  const today = context.anchor?.day ?? context.today;
  let end = readEnd(start);
  if (end instanceof DateShortcutError && end.code === 'weekday_mismatch' && isOpenDate(start.expression) && start.expression.weekday === undefined) {
    // "May 13 - Fri May 17": the day of the week says which year it is.
    const last = readDate(right, { context }, options);
    const first = last instanceof DateShortcutError ? last : readStart(last.end);
    if (!(last instanceof DateShortcutError) && !(first instanceof DateShortcutError)) [start, end] = [first, last];
  }
  if (end instanceof DateShortcutError) return end;
  // "last 3 days to Friday" is no range, but "H1 2024 to H2 2025" is.
  if (start.isSpan && !start.expression.half) return misplaced(left[0]!, options.input);
  if (end.isSpan && !end.expression.half) return misplaced(right[0]!, options.input);

  const areWeekdays = [start, end].every(({ expression }) => isOpen(expression) && !isOpenDate(expression));
  if (context.prefer === 'past' && areWeekdays && start.start.day <= context.today && end.start.day > context.today) {
    // On a Wednesday, the last "Mon - Fri" is that of last week.
    const earlier = readStart(onDay(start.start, start.start.day - 1, context));
    const rest = earlier instanceof DateShortcutError ? earlier : readEnd(earlier);
    if (!(earlier instanceof DateShortcutError) && !(rest instanceof DateShortcutError) && rest.start.day <= context.today) [start, end] = [earlier, rest];
  }

  const from = start.expression;
  const to = end.expression;
  const whole = { startsWhole: isWhole(start), endsWhole: isWhole(end) };
  if (isTimeOnly(to)) {
    if (start.start.seconds === null) {
      // "heute bis 18 Uhr" starts now.
      const isToday = from.relativeDay === 0 && start.start.day === context.today && start.expression.operations.length === 0;
      return isToday ? ordered(rightNow(context), end.end, [...left, ...right], options) : misplaced(right[0]!, options.input);
    }
    return readTimes(start, end, context);
  }
  // A number on its own only continues another day of the month, unless it can be no hour: "Mar 1 - 15" and "mon - 24",
  // but not "mon - 15". "today-20" may be the attempt to go back 20 days.
  if (right.length === 1 && to.day !== undefined && to.month === undefined && from.day === undefined) {
    const between = options.input.slice(left.at(-1)!.end, right[0]!.start);
    const isHour = to.day <= (options.hour12 ? 12 : 23) || (from.relativeDay !== undefined && /^\s*[-–—]\s*$/.test(between));
    if (isHour && /^\d+$/.test(options.input.slice(right[0]!.start, right[0]!.end))) return misplaced(right[0]!, options.input);
  }
  // On a Wednesday the 15th, "Monday to the 16th" and "Monday to May 16" have begun, and do not last until next month or year.
  const isWeekdayOnly = from.weekday !== undefined && isOpen(from) && !isOpenDate(from) && start.start.day > context.today;
  if (isWeekdayOnly && to.day !== undefined && to.year === undefined && end.start.day - start.start.day > 21) {
    const begun = { ...start, start: onDay(start.start, start.start.day - 7, context), end: onDay(start.end, start.end.day - 7, context) };
    const rest = readEnd(begun);
    if (!(rest instanceof DateShortcutError) && rest.start.day > begun.start.day && rest.start.day - begun.start.day < 7) [start, end] = [begun, rest];
  }

  const isAboutDays = (operation: Operation) => operation.type !== 'snap' && (operation.type !== 'shift' || !(operation.unit === 'hour' || operation.unit === 'minute'));
  if (isTimeOnly(from) && to.operations.every(isAboutDays) && end.start.seconds !== null && to.time?.isFirst) {
    // "9 - 5pm tomorrow" is all on that day, and "5pm - 9am tomorrow" ends on it. In "9am - tomorrow 5pm" and
    // "5pm - Friday", the start is today.
    const onSameDay = readStart(end.start);
    if (onSameDay instanceof DateShortcutError) return onSameDay;
    if (to.time.hour === 24) return readTimes({ ...onSameDay, start: onDay(onSameDay.start, end.start.day - 1, context) }, end, context);
    if (to.time.isNextDay) {
      // The night in "10pm - 2am Friday night" begins on Friday, and that in "1 - 2 Friday night" is over on Saturday.
      const { hour, minute } = from.time ?? { hour: 0, minute: 0 };
      const isLate = !from.time || hour * 60 + minute < to.time.hour * 60 + to.time.minute || (from.time.style === 'open' && hour === 12);
      if (!isLate) return readTimes({ ...onSameDay, start: onDay(onSameDay.start, end.start.day - 1, context) }, end, context);
    }
    const times = readTimes(onSameDay, end, context);
    if (times.end.day === times.start.day && times.start.instant < times.end.instant) return times;
    // "10pm - 6am Friday" is the night that begins on Friday, and so is "5pm - 1am Friday", but "5pm - 9am Friday" is over
    // on that day.
    const isNight = times.start.seconds! >= 20 * 3600 ? times.end.seconds! <= 12 * 3600 : times.start.seconds! >= 12 * 3600 && times.end.seconds! < 6 * 3600;
    if (isNight && !(to.relativeDay === 0 && context.prefer === 'past')) return times;
    return { start: pointOn(times.start.day - 1, times.start.seconds, context), end: onDay(times.end, end.end.day, context) };
  }

  const findBegun = (later: Reading, laterEnd: Reading): RangeReading | null => {
    const begun = readStart(context.anchor ?? wholeDay(context));
    // "Mon 20 to Fri 24" is not "Mon 20:00 to Fri 24:00" just because last Monday was no 20th.
    if (begun instanceof DateShortcutError || begun.start.seconds !== later.start.seconds) return null;
    const isUnderWay = (rest: ReadResult<Reading>): rest is Reading =>
      !(rest instanceof DateShortcutError) && rest.end.seconds === laterEnd.end.seconds &&
      rest.end.day >= today && !isSplit(begun, rest) && !isOverflow(begun, rest);
    const rest = readEnd(begun);
    // On May 15, "end of May" has not begun.
    if (!(rest instanceof DateShortcutError) && isBefore(rest.end, begun.start)) return null;
    // "June 3 - Fri June 7" is not a year longer than it has to be.
    if (isUnderWay(rest) && rest.end.day === laterEnd.end.day && !isBefore(laterEnd.end, later.start)) return null;
    if (isOpenDate(to)) {
      return isUnderWay(rest) && (from.month !== undefined || to.month === undefined) ? { start: begun.start, end: rest.end } : null;
    }
    // In May, "June 1 to end of year" is still ahead.
    const isThisYear = fromEpochDay(begun.start.day).year === fromEpochDay(today).year;
    if ((!isThisYear || isDayAlone(from)) && today - begun.start.day > later.start.day - today) return null;
    if (isUnderWay(rest)) return { start: begun.start, end: rest.end };
    if (isCount(to)) return null;
    // "January 1 to Friday" ends on the next one, not in January.
    const fromToday = readEnd(begun, wholeDay(context));
    const isNew = isUnderWay(fromToday) && fromToday.end.day !== laterEnd.end.day;
    return isNew ? { start: begun.start, end: fromToday.end } : null;
  };

  const shared = sharedPeriod(from, to);
  const together = shared && readDateAgain({ ...from, ...shared }, context);
  if (together) {
    if (!isBefore(end.end, together.start)) return { ...whole, start: together.start, end: end.end };
    // Next week, Sunday is before Monday in some countries, but nobody means that with "Mon - Sun next week".
    const [first, last] = [from, to].map(({ weekday }) => mod((weekday ?? 0) - 1, 7)) as [number, number];
    if (shared.period?.unit === 'week' && first < last) return { ...whole, start: together.start, end: onDay(end.end, end.end.day + 7, context) };
  }

  let begin: ReadResult<Reading> = start;
  if (isBareDay(from) && to.month !== undefined && to.year === undefined) {
    // "13 - 17 May": the end says which month the start is in.
    end = readDate(right, { context }, options);
    if (end instanceof DateShortcutError) return end;
    begin = readStart(end.end);
    if (context.isAhead && !(begin instanceof DateShortcutError) && begin.start.day < today) {
      // Where the past is not allowed, "10 - 20 May" is next year's, like "May 10 - 20".
      const later = readDate(right, { context: { ...context, anchor: onDay(end.start, end.start.day + 1, context) } }, options);
      if (!(later instanceof DateShortcutError)) [end, begin] = [later, readStart(later.end)];
    }
  } else if (isOpenDate(from) && to.year !== undefined) {
    // "May 13 - May 17, 2024": the same for the year.
    begin = readStart(end.end);
  }
  if (begin instanceof DateShortcutError) return begin;
  if (isBefore(end.end, begin.start) && from.weekdayRelative === -1 && to.weekdayRelative === -1) {
    // On a Tuesday, "last Monday - last Friday" is not yesterday until last week.
    return { start: onDay(begin.start, begin.start.day - 7, context), end: end.end };
  }
  if (isBefore(end.end, begin.start) && from.weekdayRelative === 0 && to.weekdayRelative === 0 && begin.start.day - 7 <= today) {
    // On a Wednesday, "this Monday to this Friday" is the week that has begun.
    return { start: onDay(begin.start, begin.start.day - 7, context), end: end.end };
  }
  if (isBefore(end.end, begin.start) && from.weekdayRelative === 1 && to.weekdayRelative === 1) {
    // "next Friday to next Sunday" is one weekend, even where the week begins on Sunday.
    return { start: begin.start, end: onDay(end.end, end.end.day + 7, context) };
  }
  if (from.weekday !== undefined && from.weekday === to.weekday && to.weekdayRelative === 1 && end.end.day === begin.start.day) {
    // "Monday to next Monday".
    return { start: begin.start, end: onDay(end.end, end.end.day + 7, context) };
  }
  if (isNakedWeekday(from) && from.weekday === to.weekday && to.period?.unit === 'week' && end.end.day === begin.start.day) {
    // On a Wednesday, "Monday to Monday next week" began this Monday.
    return { start: onDay(begin.start, begin.start.day - 7, context), end: end.end };
  }
  if (from.weekday === undefined && !isOpen(from) && isPlainWeekday(to) && begin.start.day < today && end.end.day < today) {
    // "last month to Friday" ends on the next one, and not on the first one of last month.
    const coming = readEnd(begin, wholeDay(context));
    if (!(coming instanceof DateShortcutError)) end = coming;
  }
  if (!context.anchor && !isLater && begin.start.day < today && end.end.day <= today && from.year === undefined && !isOpenDate(from) && isPeriodEdge(to)) {
    // "start of year to end of month" and "last month to end of month" end with this month, and not with January or the last one.
    const current = readEnd(begin, wholeDay(context));
    if (!(current instanceof DateShortcutError)) end = current;
  }
  const areTimes = begin.start.seconds !== null && end.end.seconds !== null;
  if (isPlainWeekday(to) && end.end.day === begin.start.day && (!areTimes || isBefore(end.end, begin.start))) {
    // "Saturday to Saturday", "next Saturday to Saturday" and "Sat 3pm to Sat 11am" last a week, but "Sat 9am to Sat 11am" two hours.
    return { start: begin.start, end: onDay(end.end, end.end.day + 7, context) };
  }
  // "June 5 - June 3" is a mistake and no year without a day, but "April 6 - April 5" is one.
  const isSameMonth = from.month !== undefined && from.month === to.month && from.year === undefined && to.year === undefined;
  if (isSameMonth && from.day !== undefined && to.day !== undefined && to.day < from.day - 1 && !from.period && !to.period && from.yearly === undefined && to.yearly === undefined) {
    return failure('reversed_range', 'The range ends before it starts.', [...left, ...right], options.input);
  }
  const isAboutNow = isOpenDate(from) && !isOpenDate(to) && (to.period?.bare === true || to.operations.some((operation) => operation.type === 'edge' && operation.unit !== undefined));
  if (isBefore(end.end, begin.start) && isAboutNow && !context.anchor) {
    // "May 1 to start of the week" is about this week, and not about the one of May 1.
    const current = readEnd(begin, wholeDay(context));
    if (!(current instanceof DateShortcutError)) end = current;
  }
  if (isBefore(end.end, begin.start) && isOpen(from)) {
    // "mon - today" can only be the last Monday, and "end of May to today" that of last year. In "June 3 to next Friday",
    // nobody means the last June.
    const { start: ahead } = begin;
    begin = readStart(end.end);
    if (!(begin instanceof DateShortcutError) && end.end.day > today && from.month !== undefined && today - begin.start.day > ahead.day - today) {
      return failure('reversed_range', 'The range ends before it starts.', [...left, ...right], options.input);
    }
    if (!(begin instanceof DateShortcutError) && isBefore(end.end, begin.start) && end.end.day <= today && from.month !== undefined && from.weekday === undefined) {
      begin = readStart(onDay(end.end, begin.start.day - 31, context));
    }
    if (begin instanceof DateShortcutError) return begin;
    // "June 3 to start of the week" is not about last year, unlike "Q4 to start of the year".
    const isShort = to.period?.unit === 'week' || to.period?.unit === 'month' || to.operations.some((operation) => operation.type === 'edge' && (operation.unit === 'week' || operation.unit === 'month'));
    if (isAboutNow && isShort && today - begin.start.day > 183) return failure('reversed_range', 'The range ends before it starts.', [...left, ...right], options.input);
  }

  // "29 - 31" is within one month, even if the month in between has no 31st.
  // "June 1 - 31" does not end in July.
  const isOverflow = (a: Reading, b: Reading) => isBareDay(to) && from.month !== undefined && from.day !== undefined &&
    to.day! >= from.day && fromEpochDay(a.start.day).month !== fromEpochDay(b.end.day).month;
  const isSplit = (a: Reading, b: Reading) => isBareDay(from) && isBareDay(to) && to.day! > from.day! && b.end.day - a.start.day > 30;
  if (isOpenDate(from) && to.year === undefined && context.prefer === 'future' && !context.isAhead && begin.start.day > today) {
    // On May 15, "May 13 - 17" and "May 1 to Friday" have already begun, and are not the ones next year.
    const begun = findBegun(begin, end);
    if (begun) return { ...begun, ...whole };
  }
  if (isSplit(begin, end)) {
    begin = readStart(end.end);
    if (begin instanceof DateShortcutError) return begin;
  }
  if (isOverflow(begin, end)) return failure('invalid_date', 'This date does not exist.', right, options.input);
  const range = ordered(begin.start, end.end, [...left, ...right], options);
  return range instanceof DateShortcutError ? range : { ...range, ...whole };
}

/**
 * What only the end says, although it is about both: "next week" in "Mon - Fri next week", "next month" in "the 5th to
 * the 10th of next month" and "week 22" in "Mon - Fri week 22".
 */
function sharedPeriod(from: Expression, to: Expression): Partial<Expression> | null {
  const { period, week, year, twoDigitYear, yearly, operations, isFromToday } = to;
  if (!isOpen(from) || from.year !== undefined || from.period || from.yearly !== undefined) return null;
  if (from.operations.length + from.deferred.length > 0) return null;
  const has = (e: Expression, ...keys: (keyof Expression)[]) => keys.some((key) => e[key] !== undefined);
  const areWeekdays = [from, to].every((e) => has(e, 'weekday') && !has(e, 'day', 'month', 'quarter'));
  if (areWeekdays && from.week === undefined && week !== undefined) {
    return { week, ...(year !== undefined && { year }), ...(twoDigitYear && { twoDigitYear }), ...(period && { period }), ...(yearly !== undefined && { yearly }) };
  }
  // "Friday to Friday next week" begins this Friday.
  if (from.weekday !== undefined && from.weekday === to.weekday) return null;
  if (areWeekdays && isFromToday && from.week === undefined && !period && operations.every((operation) => operation.type === 'shift' && operation.unit === 'week')) {
    // "Mon - Fri in 2 weeks".
    return { operations, isFromToday };
  }
  if (!period || period.bare) return null;
  const fits = {
    week: areWeekdays && from.week === undefined,
    month: from.day !== undefined && to.day !== undefined && from.month === undefined && from.day !== to.day,
    year: [from, to].every((e) => has(e, 'month', 'quarter', 'week')) && (from.day !== undefined || from.month === undefined || from.month !== to.month),
    weekend: false,
    quarter: false,
  };
  return fits[period.unit] ? { period } : null;
}

function readDateAgain(expression: Expression, context: Context): Reading | null {
  try {
    const evaluation = evaluate(expression, context);
    return evaluation && { ...evaluation, expression };
  } catch (error) {
    if (error instanceof EvaluationError) return null;
    throw error;
  }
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
  // "tomorrow evening from 8 to 10" and "from 2 to 5 in the afternoon" say it once for both, even where people
  // count to 24.
  const isExact = (time: Time | undefined) => time !== undefined && time.style === undefined;
  const isOpen = (time: Time | undefined, other: Time | undefined) =>
    time?.style === 'open' || (time?.isLoose === true && isExact(other));

  if (first && isOpen(first, last) && !isOpen(last, first)) {
    const hours = last?.style === 'literal' ? [first.hour] : [morning(first) + 12, morning(first)];
    const options = hours.map((hour) => at(start.day, first, hour));
    // "10 - 2am" and "8 to midnight" begin in the evening before.
    start = options.find((option) => isBefore(option, end)) ?? options[0]!;
  }
  if (last && isOpen(last, first)) {
    const hours = first?.style === 'literal' ? [last.hour] : [morning(last), morning(last) + 12];
    const options = hours.map((hour) => at(end.day, last, hour));
    end = options.find((option) => isBefore(start, option)) ?? options[0]!;
  }
  if (first?.isLoose && last?.isLoose && !isBefore(start, end)) {
    // Nobody means the next morning with "9 to 5" and no time at all with "8 to 8", not even where people count to 24.
    const afternoon = at(end.day, last, morning(last) + 12);
    if (isBefore(start, afternoon)) end = afternoon;
  }
  // "22:00 - 2:00" ends on the next day.
  // So does "noon to noon", as "8 to 8" is as long as it can be.
  // "in 30 hours to 9am" begins tomorrow already.
  if (end.day < start.day) end = pointOn(start.day, end.seconds, context);
  // Where the clock skips an hour, 2:00 is as good as 3:00, but that is not "3 to 3".
  const isSame = first !== undefined && last !== undefined && first.hour % 12 === last.hour % 12 && first.minute === last.minute;
  const isWhole = isSame && end.instant === start.instant;
  return { start, end: isWhole || isBefore(end, start) ? pointOn(end.day + 1, end.seconds, context) : end };
}
