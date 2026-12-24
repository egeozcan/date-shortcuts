/** Splits input into lexemes. Every lexeme has one or more readings; the grammar decides between them. */

import { isValidDate } from './calendar';
import { DateShortcutError } from './errors';
import type { DateOrder } from './locale';
import { foldWithMap, isDigit, isLetter, spell } from './text';
import type { Meaning, Shortcut, Vocabulary } from './vocabulary';

export interface Token {
  meaning: Meaning;
  /** Position in the original input. */
  start: number;
  end: number;
  /** Whether white space comes before the token. */
  spaced: boolean;
}

export interface Lexeme {
  readings: Meaning[][];
  start: number;
  end: number;
  spaced: boolean;
  /** A separator that can only stand between the halves of a range: ".." or a dash. */
  separator?: boolean;
}

export const MAX_INPUT_LENGTH = 200;
const MAX_SHORTCUT_DEPTH = 8;

const ISO_DATE_TIME = /^(\d{4}-\d{2}-\d{2})t(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(z|[+-]\d{2}(?::?\d{2})?)?(?![\d\p{L}])/u;
/** Logs and databases write a space instead of the "T". */
const ISO_UTC = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(z)(?![\d\p{L}])/u;
/** PostgreSQL: "2024-05-16 10:00:00+02". Without seconds, "10:00-12:00" is a range. */
const SQL_OFFSET = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):(\d{2})(?:\.\d+)?([+-]\d{2}(?::?\d{2})?)(?![\d\p{L}:])/u;
const ISO_WEEK = /^(\d{4})-?w(\d{2})(?:-?([1-7]))?(?![\d\p{L}])/u;
/** The same without separators, as in calendar files: "20240515T100000Z". */
const ISO_BASIC = /^(\d{4})(\d{2})(\d{2})t(\d{2})(\d{2})(\d{2})?(z?)(?![\d\p{L}])/u;
const CLOCK = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?![\d:])/;
const YEAR_FIRST = /^(\d{4})([./-])(\d{1,2})\2(\d{1,2})(?!\d)/;
/** "2024. 5. 17.", as in Hungarian and Korean. */
const SPACED_YEAR_FIRST = /^(\d{4})\. (\d{1,2})\. (\d{1,2})(?!\d)/;
const YEAR_MONTH = /^(\d{4})[-/](\d{1,2})(?!\d)/;
const MONTH_YEAR = /^(\d{1,2})([./-])(\d{4})(?!\d)/;
/** The 13 in "13-17/5" and in "13-17th", where the dash joins two days. */
const FIRST_DAY = /^(\d{1,2})-\d{1,2}(?:([./])\d|(\p{L}+))/u;
const FULL_DATE = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/;
/** "3. 6. 2024" and "3. 6. 24", but the 18 in "3. 6. 18" can be an hour. */
const DOTTED_DATE = /^(\d{1,2})\. ?(\d{1,2})\. ?(\d{4}(?!\d)|(?:2[4-9]|[3-9]\d)(?=$|[,)]| [-\u2013\d]))/;
/** "17. 5." and "1. 6." */
const SPACED_DATE = /^(\d{1,2})\. (\d{1,2})(?=\.(?!\d))/;
/** In "9-10:30" the 10 belongs to the time. */
const SHORT_DATE = /^(\d{1,2})([./-])(\d{1,2})(?!\d|:\d)/;
const SHORT_YEAR = /^'(\d{2})(?!\d)/;
/** In "23.3." the last dot belongs to the date, unless it starts the ".." of a range. */
const CLOSING_DOT = /^\.(?!\.\s*\S)/;
/** ".." and the dashes that word processors write; "/" only in ISO 8601 intervals. */
const SEPARATOR = /^(?:\.\.|[\u2026\u2013\u2014\u2192]|\/ ?\d{4}-)/;
/** The dot that moves to a workday stands at the end, or at the end of the first half of a range. */
const SNAP = /^\. ?(?:$|\.\.|[\u2026\u2013\u2014\u2192])/;
/** "17,30", as some write the time in Italian. */
const COMMA_CLOCK = /^(\d{1,2}),([0-5]\d)(?![\d,])/;
/** Commas of several scripts, and the brackets around weekdays. */
const COMMAS = ',\u060c\u3001\uff0c\u1363()!?;\u00a1\u00bf';
const DECIMAL = /^(\d{1,3})[.,](\d{1,2})(?= ?\p{L})/u;

/** "1,000 days" and "1.500 Tage". What the comma and the dot stand for depends on the language. */
const GROUPED = /^(\d{1,3})([., ])(\d{3})(?= ?\p{L})/u;
/** "in .5 hours". */
const FRACTION = /^\.\d{1,2}(?= ?\p{L})/u;
/** "2 1/2 hours" and "3/4 hour". */
const HALVES = /^(?:(\d{1,3}) )?([13])\/([24])(?= ?\p{L})/u;

function number(digits: string): Meaning {
  return { type: 'number', value: Number(digits), digits };
}

function shortDate(first: string, second: string, order: DateOrder, year?: string): Meaning {
  const dayFirst = order === 'dmy';
  const meaning: Meaning = {
    type: 'date',
    day: Number(dayFirst ? first : second),
    month: Number(dayFirst ? second : first),
  };
  if (year !== undefined) {
    meaning.year = Number(year);
    if (year.length === 2) meaning.twoDigitYear = true;
  }
  return meaning;
}

function clock(hour: string, minute: string, second = '0'): Meaning & { type: 'clock' } {
  return { type: 'clock', hour: Number(hour), minute: Number(minute), second: Number(second), padded: hour[0] === '0' };
}

/**
 * "9 30" is a time where the second number can be neither an hour nor a day of a month. In "May 9 30" and "9 30 May",
 * something else says what it is, and in "last 9 30" nobody knows.
 */
function joinClocks(lexemes: Lexeme[]): void {
  const digitsOf = (lexeme: Lexeme | undefined) => {
    const [first, ...rest] = lexeme?.readings.length === 1 ? lexeme.readings[0]! : [];
    return first?.type === 'number' && rest.length === 0 ? first.digits : '';
  };
  const is = (lexeme: Lexeme | undefined, ...types: Meaning['type'][]) =>
    lexeme?.readings.some(([first]) => first !== undefined && types.includes(first.type) && !(first.type === 'filler' && first.at)) ?? false;
  for (let i = lexemes.length - 2; i >= 0; i--) {
    const [hour, minute] = [digitsOf(lexemes[i]), digitsOf(lexemes[i + 1])];
    if (!/^\d{1,2}$/.test(hour) || !/^(?:00|[345]\d)$/.test(minute) || Number(hour) > 24 || !lexemes[i + 1]!.spaced) continue;
    const next = lexemes.slice(i + 2).find((lexeme) => !is(lexeme, 'filler'));
    if (is(lexemes[i - 1], 'month', 'unit', 'quarterMark', 'relative', 'sign', 'half', 'in') && !is(lexemes[i - 1], 'to')) continue;
    if (is(next, 'month', 'unit', 'number', 'date', 'clock', 'ordinal', 'minutes')) continue;
    lexemes.splice(i, 2, { ...lexemes[i]!, readings: [[clock(hour, minute)]], end: lexemes[i + 1]!.end });
  }
}

/** Reads "HHMM" and "HMM" as a time. */
export function compactClock(digits: string): Meaning {
  return clock(digits.slice(0, -2), digits.slice(-2));
}

/** Reads dates typed without separators: 2512, 251224, 25122024 and 20241225, in the order of the locale. */
export function compactDates(digits: string, order: DateOrder, shortOrder: DateOrder): Meaning[] {
  if (digits.length === 4) return [shortDate(digits.slice(0, 2), digits.slice(2), shortOrder)];
  if (digits.length === 6) {
    const [a, b, c] = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)];
    return [order === 'ymd' ? shortDate(b, c, 'mdy', a) : shortDate(a, b, order, c)];
  }
  if (digits.length !== 8) return [];
  const yearLast = shortDate(digits.slice(0, 2), digits.slice(2, 4), shortOrder, digits.slice(4));
  const yearFirst = shortDate(digits.slice(4, 6), digits.slice(6), 'mdy', digits.slice(0, 4));
  return (order === 'ymd' ? [yearFirst, yearLast] : [yearLast, yearFirst]).filter(
    (date) =>
      date.type === 'date' &&
      isPlausibleYear(date.year!) &&
      isValidDate(date.year!, date.month, date.day!),
  );
}

/** Four digits on their own only count as a year in this span. */
export function isPlausibleYear(year: number): boolean {
  return year >= 1900 && year <= 2199;
}

/** Matches everything that starts with a digit. */
function readDigits(rest: string, vocabulary: Vocabulary): { length: number; readings: Meaning[][] } {
  const { order, shortOrder } = vocabulary;
  const basic = ISO_BASIC.exec(rest);
  if (basic) {
    const [text, year, month, day, hour, minute, second = '00', zone] = basic;
    return { ...readDigits(`${year}-${month}-${day}t${hour}:${minute}:${second}${zone}`, vocabulary), length: text.length };
  }
  let match = ISO_DATE_TIME.exec(rest) ?? ISO_UTC.exec(rest) ?? SQL_OFFSET.exec(rest);
  if (match) {
    const [text, date, hour, minute, second = '00', offset] = match;
    // ISO 8601 has no am and pm, so this is as unmistakable as a leading zero.
    const time = { ...clock(hour!, minute!, second), padded: true };
    const [year, month, day] = date!.split('-').map(Number) as [number, number, number];
    if (offset === undefined || !isValidDate(year, month, day) || time.hour > 23) {
      return { length: text.length, readings: [[{ type: 'date', year, month, day }, time]] };
    }
    const zone = offset === 'z' ? 'Z' : offset.replace(/^(...):?(\d\d)?$/, (_, h, m = '00') => `${h}:${m}`);
    const instant = Date.parse(`${date}T${hour}:${minute}:${second}${zone}`);
    return { length: text.length, readings: [[{ type: 'instant', instant }]] };
  }
  match = ISO_WEEK.exec(rest);
  if (match) {
    const meaning: Meaning = { type: 'isoWeek', year: Number(match[1]), week: Number(match[2]) };
    if (match[3]) meaning.weekday = Number(match[3]) % 7;
    return { length: match[0].length, readings: [[meaning]] };
  }
  match = CLOCK.exec(rest);
  if (match) {
    const [text, hour, minute, second] = match;
    return { length: text.length, readings: [[clock(hour!, minute!, second)]] };
  }
  // "1.6.2024." is written like that in some languages, and says nothing about workdays there.
  const yearDot = (text: string) =>
    vocabulary.yearDot && !/[/-]/.test(text) && CLOSING_DOT.test(rest.slice(text.length)) ? text.length + 1 : text.length;
  match = YEAR_FIRST.exec(rest);
  if (match) return { length: yearDot(match[0]), readings: [[shortDate(match[3]!, match[4]!, 'mdy', match[1])]] };
  match = SPACED_YEAR_FIRST.exec(rest);
  if (match) {
    const length = match[0].length + (CLOSING_DOT.test(rest.slice(match[0].length)) ? 1 : 0);
    return { length, readings: [[shortDate(match[2]!, match[3]!, 'mdy', match[1])]] };
  }
  match = YEAR_MONTH.exec(rest);
  if (match) {
    return {
      length: match[0].length,
      readings: [[{ type: 'date', year: Number(match[1]), month: Number(match[2]) }]],
    };
  }
  match = DOTTED_DATE.exec(rest);
  if (match) {
    return { length: yearDot(match[0]), readings: [[shortDate(match[1]!, match[2]!, shortOrder, match[3])]] };
  }
  match = vocabulary.separator === '.' ? SPACED_DATE.exec(rest) : null;
  if (match && CLOSING_DOT.test(rest.slice(match[0].length))) {
    return { length: match[0].length + 1, readings: [[shortDate(match[1]!, match[2]!, shortOrder)]] };
  }
  match = FULL_DATE.exec(rest);
  if (match) {
    const [text, a, , b, c] = match;
    if (order === 'ymd' && c!.length === 2) {
      return { length: text.length, readings: [[shortDate(b!, c!, 'mdy', a!.padStart(2, '0'))]] };
    }
    return { length: yearDot(text), readings: [[shortDate(a!, b!, shortOrder, c)]] };
  }
  match = MONTH_YEAR.exec(rest);
  // "10-1130" are two times.
  if (match && (match[2] !== '-' || (isPlausibleYear(Number(match[3])) && Number(match[1]) <= 12))) {
    const [text, month, separator, year] = match;
    return {
      length: text.length,
      readings: [
        [{ type: 'date', year: Number(year), month: Number(month) }],
        ...(separator === '-' ? [[number(month!), { type: 'sign' as const, value: -1 as const }, number(year!)]] : []),
        // "Q3/2025" and "W12/2025".
        [number(month!), number(year!)],
      ],
    };
  }
  match = HALVES.exec(rest);
  if (match && isUnit(wordAfter(rest, match[0].length), vocabulary)) {
    const [text, whole = '0', above, below] = match;
    return { length: text.length, readings: [[{ type: 'number', value: Number(whole) + Number(above) / Number(below), digits: '' }]] };
  }
  match = FIRST_DAY.exec(rest);
  if (match && (match[2] ? match[2] === vocabulary.separator : isOrdinalSuffix(match[3]!, vocabulary))) {
    return { length: match[1]!.length, readings: [[number(match[1]!)]] };
  }
  match = SHORT_DATE.exec(rest);
  if (match) {
    const [text, a, separator, b] = match;
    const dotted = separator === '.' && CLOSING_DOT.test(rest.slice(text.length));
    const date = shortDate(a!, b!, shortOrder) as Extract<Meaning, { type: 'date' }>;
    // Where dates are written like that, there is nothing else that it could be. In Canada, where they are taken from
    // "2024-05-09", they have two digits.
    const isUsual = separator === vocabulary.separator && !(vocabulary.hour12 && separator === '-' && a!.length + b!.length < 4);
    if (separator === '.' && !dotted) date.dotted = true;
    if (separator === '-') date.dashed = true;
    if (!isUsual && !dotted && separator !== '/') date.unusual = true;
    const readings: Meaning[][] = [[date]];
    if (separator === '-') readings.push([number(a!), { type: 'sign', value: -1 }, number(b!)]);
    if (separator === '.' && !dotted) {
      if (b!.length === 2) readings.push([compactClock(a! + b)]);
      readings.push([{ type: 'number', value: Number(`${a}.${b}`), digits: '' }]);
    }
    return { length: text.length + (dotted ? 1 : 0), readings };
  }
  // The comma in "dec 25,5pm" only separates.
  const split = (match: RegExpExecArray): Meaning[] => [number(match[1]!), number(match[2]!)];
  match = GROUPED.exec(rest);
  if (match && isUnit(wordAfter(rest, match[0].length), vocabulary)) {
    const [text, thousands, separator, hundreds] = match as unknown as [string, string, string, string];
    if (separator === ' ' ? vocabulary.decimal === ',' : true) {
      const value = Number(separator === vocabulary.decimal ? `${thousands}.${hundreds}` : thousands + hundreds);
      return { length: text.length, readings: [[{ type: 'number', value, digits: '' }]] };
    }
  }
  match = DECIMAL.exec(rest);
  const time = COMMA_CLOCK.exec(rest);
  const clocks: Meaning[][] = time ? [[{ ...clock(time[1]!, time[2]!), comma: true }]] : [];
  if (match) {
    const value = Number(`${match[1]}.${match[2]}`);
    return { length: match[0].length, readings: [...clocks, [{ type: 'number', value, digits: '' }], split(match)] };
  }
  if (time) return { length: time[0].length, readings: [...clocks, split(time)] };

  const digits = /^\d+/.exec(rest)![0];
  const after = rest.slice(digits.length);
  if (digits.length <= 2) {
    // The Spanish "1.º" has a dot.
    const dot = /^\.\p{L}/u.test(after) ? 1 : 0;
    const suffix = vocabulary.ordinalSuffixes.find((s) => after.startsWith(s, dot) && !isLetter(after[dot + s.length]));
    const ordinal: Meaning = { type: 'ordinal', value: Number(digits), digits: true };
    // "2d" is two days in Portuguese and "2e" an ordinal in French: units win over ordinal endings, except in the
    // Italian "la 2a domenica".
    const isCounted = () => vocabulary.phrases.get(/^ ?(\p{L}+)/u.exec(after.slice(dot + suffix!.length))?.[1] ?? '')?.[0]?.type === 'weekday';
    if (suffix !== undefined && (!isUnit(suffix, vocabulary) || isCounted())) {
      // The Turkish "20'sinden" says "from" at its end, which is a word of its own here.
      const from = /\p{L}{3}$/u.exec(suffix)?.[0] ?? '';
      const hasEnding = suffix !== from && vocabulary.phrases.get(from)?.some((meaning) => meaning.type === 'filler' && meaning.ending);
      return { length: digits.length + dot + suffix.length - (hasEnding ? from.length : 0), readings: [[ordinal]] };
    }
    if (vocabulary.ordinalDot && CLOSING_DOT.test(after)) {
      return { length: digits.length + 1, readings: [[ordinal]] };
    }
  }
  return { length: digits.length === 4 ? yearDot(digits) : digits.length, readings: [[number(digits)]] };
}

/** The word at a position, or after a space there. */
function wordAfter(text: string, position: number): string {
  return /^ ?(\p{L}+)/u.exec(text.slice(position))?.[1] ?? '';
}

function isOrdinalSuffix(word: string, vocabulary: Vocabulary): boolean {
  return vocabulary.ordinalSuffixes.includes(word) && !isUnit(word, vocabulary);
}

function isUnit(word: string, vocabulary: Vocabulary): boolean {
  return vocabulary.phrases.get(word)?.some((meaning) => meaning.type === 'unit') ?? false;
}

export interface LexOptions {
  vocabulary: Vocabulary;
  /** Today's date in ISO form, for shortcuts that are functions. */
  today: () => string;
}

export function lex(input: string, options: LexOptions, depth = 0): Lexeme[] {
  if (input.length > MAX_INPUT_LENGTH) {
    throw new DateShortcutError('syntax', `A date shortcut has at most ${MAX_INPUT_LENGTH} characters.`, input);
  }
  const { vocabulary } = options;
  const folded = foldWithMap(input);
  const { map } = folded;
  const text = withHyphens(folded.text, vocabulary);
  const lexemes: Lexeme[] = [];
  /** Dashes with no space around them, which may only hold a date together: "17-May-2024". */
  const hyphens: number[] = [];
  /** The same for "24/May/2024". */
  const slashes: number[] = [];
  let position = 0;
  let spaced = false;

  const push = (length: number, readings: Meaning[][], separator?: boolean) => {
    const lexeme: Lexeme = { readings, start: map[position]!, end: map[position + length]!, spaced };
    if (separator) lexeme.separator = true;
    lexemes.push(lexeme);
    position += length;
    spaced = false;
  };

  while (position < text.length) {
    const char = String.fromCodePoint(text.codePointAt(position)!);
    if (char === ' ') {
      position++;
      spaced = true;
      continue;
    }

    // Longest phrase first, so "day after tomorrow" is not three words.
    let length = Math.min(vocabulary.longest, text.length - position);
    let found = false;
    for (; length > 0; length--) {
      const phrase = text.slice(position, position + length);
      const last = phrase[length - 1]!;
      const next = text[position + length];
      if (isLetter(last) && isLetter(next)) continue;
      if (isDigit(last) && isDigit(next)) continue;
      // In "Mo..Fr" the first dot belongs to the range, not to the abbreviation.
      if (last === '.' && !CLOSING_DOT.test(text.slice(position + length - 1))) continue;
      // The Portuguese "à 1h" is not all of "à 1h30", and the Spanish "la 1" not all of "la 1:30" and "la 1ª".
      const isPart = /\d/.test(phrase) && /^(?:\d|[:.,]\d|[ºª])/.test(text.slice(position + length, position + length + 2));
      const isMisspelled = vocabulary.accented.has(phrase) && spell(input.slice(map[position], map[position + length])) === phrase;
      const shortcut = isPart || isMisspelled ? undefined : vocabulary.shortcuts.get(phrase);
      // In "1 hora y media", the "hora y media" is no word of its own.
      const isCounted = typeof shortcut === 'string' && /^\d/.test(shortcut) && lexemes.at(-1)?.readings.some(([first]) => first?.type === 'number');
      if (shortcut !== undefined && !isCounted) {
        expandShortcut(phrase, shortcut, length);
        found = true;
        break;
      }
      const meanings = vocabulary.phrases.get(phrase);
      // The "quarter to" in "last quarter to today" is no time.
      const isPeriod = meanings?.every(({ type }) => type === 'minutes') && vocabulary.phrases.get(phrase.split(' ')[0]!)?.some(({ type }) => type === 'unit') &&
        ['relative', 'ordinal', 'edge'].includes(lexemes.findLast(({ readings }) => readings[0]![0]!.type !== 'filler')?.readings[0]![0]!.type ?? '');
      if (isPeriod) continue;
      // "3 days from now" is one word, but "from now until 5pm" is not.
      const isMisplaced = lexemes.length === 0 && phrase.includes(' ') && meanings?.every((meaning) => meaning.type === 'in' && meaning.suffix);
      if (meanings && !isMisplaced) {
        const readings = asSpelled(meanings, phrase, input.slice(map[position], map[position + length]), vocabulary).map((meaning) => [meaning]);
        // "2a" is Monday in Portuguese and, in "há 2a", two years.
        const [, digits, letter] = /^(\d)(\p{L})$/u.exec(phrase) ?? [];
        const after = vocabulary.phrases.get(/^ (\p{L}+)/u.exec(text.slice(position + length))?.[1] ?? '') ?? [];
        const isAmount = [...(lexemes.at(-1)?.readings ?? []).map(([first]) => first!), ...after].some(({ type }) => ['sign', 'in', 'ago'].includes(type));
        const units = letter && isAmount ? (vocabulary.phrases.get(letter) ?? []).filter(({ type }) => type === 'unit') : [];
        push(length, [...readings, ...units.map((unit) => [number(digits!), unit])]);
        found = true;
        break;
      }
    }
    if (found) continue;

    const rest = text.slice(position);
    if (/^[-=]>/.test(rest)) {
      push(2, [[{ type: 'to' }]], true);
    } else if (isDigit(char)) {
      const { length: digits, readings } = readDigits(rest, vocabulary);
      push(digits, readings);
    } else if (char === '+') {
      push(1, [[{ type: 'sign', value: 1 }]]);
    } else if (char === '-') {
      const isGlued = !spaced && lexemes.length > 0 && text[position + 1] !== ' ';
      push(1, [[{ type: 'sign', value: -1 }]]);
      if (isGlued) hyphens.push(lexemes.length - 1);
    } else if (SHORT_YEAR.test(rest)) {
      push(3, [[{ type: 'shortYear', year: Number(rest.slice(1, 3)) }]]);
    } else if (SEPARATOR.test(rest)) {
      push(/^\.*/.exec(rest)![0].length || 1, [[{ type: 'to' }]], true);
    } else if ((spaced || lexemes.length === 0) && FRACTION.test(rest)) {
      const [digits] = FRACTION.exec(rest)!;
      push(digits.length, [[{ type: 'number', value: Number(digits), digits: '' }]]);
    } else if (char === '/' && !spaced && lexemes.length > 0 && /^\/[\p{L}\d]/u.test(rest)) {
      push(1, [[{ type: 'filler' }]]);
      slashes.push(lexemes.length - 1);
    } else if (char === "'" && !spaced && lexemes.length > 0 && !/^'[\p{L}\d]/u.test(rest)) {
      // The Italian "venerdi'", where the keyboard has no accents.
      push(1, [[{ type: 'filler' }]]);
    } else if (SNAP.test(rest)) {
      push(1, [[{ type: 'snap' }]]);
    } else if (char === '.' || COMMAS.includes(char)) {
      push(1, [[{ type: 'filler', mark: true }]]);
    } else {
      const word = /^\p{L}+/u.exec(rest)?.[0] ?? char;
      throw unknown(map[position]!, map[position + word.length]!);
    }
  }
  const stray = slashes.find((i) => !joins(lexemes[i - 1], lexemes[i + 1]));
  if (stray !== undefined) throw unknown(lexemes[stray]!.start, lexemes[stray]!.end);
  for (const i of hyphens.reverse()) {
    if (joins(lexemes[i - 1], lexemes[i + 1])) lexemes[i]!.readings.push([{ type: 'filler' }]);
    // The number in "h1-2024", "h2-24" and "4q-23" can only be a year.
    const isHalf = lexemes[i - 1]!.readings.some(([first]) => first?.type === 'half' && first.unit === 'year');
    const isQuarter = isQuarterMark(lexemes[i - 1]) && lexemes[i - 2]?.readings.some(([first]) => first?.type === 'number');
    if ((isHalf || isQuarter) && lexemes[i + 1]?.readings.some(([first]) => isYearNumber(first))) lexemes.splice(i, 1);
  }
  lexemes.forEach((lexeme, i) => {
    // And so can the 23 in "q4-23".
    const pair = isQuarterMark(lexemes[i - 1]) && lexeme.readings.find(([, sign, year]) => sign?.type === 'sign' && isYearNumber(year));
    if (pair) lexeme.readings = [[pair[0]!, pair[2]!]];
    // "Q3/24".
    const [, quarter, year] = (isQuarterMark(lexemes[i - 1]) && /^([1-4])\/(\d{2})$/.exec(input.slice(lexeme.start, lexeme.end))) || [];
    if (quarter) lexeme.readings = [[number(quarter), number(year!)]];
  });
  lexemes.forEach((lexeme, i) => {
    // "heute, morgen" and "hoy, mañana" are two days, and "morgen" is no morning there.
    const isListed = lexemes[i - 1]?.readings.some(([first]) => first?.type === 'filler' && first.mark) && lexemes[i - 2]?.readings.some(([first]) => first?.type === 'relativeDay' || first?.type === 'weekday');
    const others = lexeme.readings.filter(([first]) => first?.type !== 'time');
    // Neither is it in "morgen und Montag" and "mañana y pasado mañana", but "Montag Morgen und Dienstag" has one.
    const isDay = (other: Lexeme | undefined) => other?.readings.some(([first]) => first?.type === 'relativeDay' || first?.type === 'weekday') ?? false;
    const isJoined = lexemes[i + 1]?.readings.some(([first]) => first?.type === 'and') && !isDay(lexemes[i - 1]) &&
      isDay(lexemes.slice(i + 2).find(({ readings }) => !readings.every(([first]) => first?.type === 'filler')));
    // "morgen für 2 Stunden" says nothing, and nothing about this morning in particular.
    const isCounted = i === 0 && lexemes[1]?.readings.some(([first]) => first?.type === 'lasting' || first?.type === 'in' || first?.type === 'ago');
    if ((isListed || isJoined || isCounted) && others.some(([first]) => first?.type === 'relativeDay')) lexeme.readings = others;
  });
  joinClocks(lexemes);
  sortMonths(lexemes);
  return lexemes;

  function unknown(start: number, end: number): DateShortcutError {
    return new DateShortcutError('unknown_word', `"${input.slice(start, end)}" is not part of a date.`, input, start, end - start);
  }

  function expandShortcut(name: string, shortcut: Shortcut, length: number): void {
    if (depth >= MAX_SHORTCUT_DEPTH) {
      throw new DateShortcutError('syntax', `The shortcut "${name}" refers to itself.`, input);
    }
    const expansion = typeof shortcut === 'function' ? shortcut({ today: options.today() }) : shortcut;
    let inner: Lexeme[];
    try {
      inner = lex(String(expansion), options, depth + 1);
    } catch (error) {
      // The message names the shortcut that was typed, and not every one on the way to the mistake.
      if (!(error instanceof DateShortcutError) || depth > 0) throw error;
      // The position in the expansion means nothing in the input.
      throw new DateShortcutError(error.code, `The shortcut "${name}" stands for "${expansion}": ${error.message}`, input);
    }
    const start = map[position]!;
    const end = map[position + length]!;
    inner.forEach((lexeme, i) => lexemes.push({ ...lexeme, start, end, spaced: i === 0 ? spaced : true }));
    position += length;
    spaced = false;
  }
}

/**
 * Someone who types the accents of a word means that word, and nobody else has to: in Slovak, "št" is Thursday, and "st"
 * is Wednesday before it is Thursday.
 */
function asSpelled(meanings: readonly Meaning[], phrase: string, typed: string, { spellings }: Vocabulary): readonly Meaning[] {
  const own = spellings.get(phrase)?.get(spell(typed));
  if (!own) return meanings;
  if (spell(typed) !== phrase) return meanings.filter((meaning) => own.includes(meaning));
  // The order of the types stays the same.
  const isOwn = (meaning: Meaning) => Number(own.includes(meaning));
  const byType = new Map<string, Meaning[]>();
  for (const { type } of meanings) byType.set(type, meanings.filter((meaning) => meaning.type === type).sort((a, b) => isOwn(b) - isOwn(a)));
  return meanings.map(({ type }) => byType.get(type)!.shift()!);
}

/**
 * Phones and word processors turn a hyphen into a dash: "17\u201305\u20132024", "sexta\u2013feira". Elsewhere a dash
 * stands between the halves of a range.
 */
function withHyphens(text: string, { phrases }: Vocabulary): string {
  if (!/[\u2013\u2014]/.test(text)) return text;
  return text
    .replace(/(?<!\d)(\d{4}|\d{1,2})[\u2013\u2014](\d{1,2})[\u2013\u2014](\d{4}|\d{1,2})(?!\d)/g, '$1-$2-$3')
    .replace(/(\p{L}+)[\u2013\u2014](\p{L}+)/gu, (all, a, b) => (phrases.has(`${a}-${b}`) ? `${a}-${b}` : all));
}

/**
 * Puts the more likely meaning of words that are months, too, first.
 * "mar" is Tuesday and March in Spanish and Italian. Tuesday comes first, except where something next to it goes
 * with a month: "15 mar", "mar 2024", "ene-mar", "fin de mar".
 */
function sortMonths(lexemes: Lexeme[]): void {
  const has = (lexeme: Lexeme | undefined, ...types: Meaning['type'][]) =>
    lexeme?.readings.some(([first]) => types.includes(first!.type)) ?? false;
  const step = (i: number, by: 1 | -1): number => {
    do i += by;
    while (has(lexemes[i], 'filler') && !has(lexemes[i], 'to', 'and', 'until'));
    return i;
  };
  const isAt = (i: number) => lexemes[i]?.readings.some(([first]) => first!.type === 'filler' && first!.at) ?? false;
  const isHourWord = (i: number): boolean => {
    const isOn = lexemes[i + 1]?.readings.some(([first]) => first!.type === 'filler' && first!.on) ?? false;
    if (has(lexemes[i + 1], 'number') || (has(lexemes[i + 1], 'filler') && has(lexemes[i + 2], 'number') && !(isOn && isAt(i - 1)))) return false;
    const before = lexemes[i - 1]?.readings.some(([first]) => first!.type === 'unit' && first!.unit === 'day' && !first!.plural);
    if (before) return true;
    // "de juin \u00e0 sept" goes on until September.
    if (isAt(i - 1)) return !lexemes.slice(0, i - 1).some((other, j) => has(other, 'month') && !has(other, 'number') && !has(lexemes[step(j, -1)], 'number', 'ordinal'));
    return has(lexemes[i - 1], 'and') && has(lexemes[i - 2], 'number') && isAt(i - 3);
  };
  lexemes.forEach((lexeme, i) => {
    if (!has(lexeme, 'month')) return;
    if (has(lexeme, 'number') && isHourWord(i)) {
      // The Portuguese "dez" is ten in "às dez", "às três e dez" and "dia dez", and else December.
      lexeme.readings = lexeme.readings.filter(([first]) => first!.type !== 'month');
      return;
    }
    // "sept" is September and seven in French: "sept jours", "les sept derniers jours".
    const following = has(lexemes[i + 1], 'relative') ? lexemes[i + 2] : lexemes[i + 1];
    if (has(lexeme, 'number') && has(following, 'unit') && !has(following, 'month')) {
      lexeme.readings.sort(([a], [b]) => Number(b!.type === 'number') - Number(a!.type === 'number'));
    }
    // The Italian "sett 22" is week 22, and "22 sett" a day in September.
    const isWeek = lexemes[i + 1]?.readings.some(([first]) => first!.type === 'number' && first!.digits.length > 0 && first!.digits.length <= 2) && !has(lexemes[i - 1], 'number', 'ordinal');
    if (isWeek && has(lexeme, 'unit')) lexeme.readings.sort(([a], [b]) => Number(b!.type === 'unit') - Number(a!.type === 'unit'));
    if (!has(lexeme, 'weekday')) return;
    const [previous, next] = [step(i, -1), step(i, 1)];
    const isMonth = (j: number) => has(lexemes[j], 'month') && !has(lexemes[j], 'weekday');
    const isYear = lexemes[next]?.readings.some(
      ([first]) => first!.type === 'shortYear' || (first!.type === 'number' && isPlausibleYear(first!.value)),
    );
    const connects = (j: number) => lexemes[j]?.separator || has(lexemes[j], 'to', 'and', 'until', 'sign');
    const isAmongMonths =
      !has(lexemes[next], 'number', 'ordinal') &&
      ((connects(previous) && isMonth(step(previous, -1))) || (connects(next) && isMonth(step(next, 1))));
    // "la primera semana de mar".
    const isPart = has(lexemes[previous], 'unit') && has(lexemes[step(previous, -1)], 'ordinal') && !has(lexemes[next], 'number');
    if (isYear || isAmongMonths || isPart || has(lexemes[previous], 'number', 'ordinal', 'edge', 'in')) {
      lexeme.readings.sort(([a], [b]) => Number(b!.type === 'month') - Number(a!.type === 'month'));
    }
  });
}

const isQuarterMark = (lexeme: Lexeme | undefined): boolean =>
  lexeme?.readings.some(([first]) => first?.type === 'quarterMark' || (first?.type === 'unit' && first.unit === 'quarter' && first.short === true)) ?? false;

/** True for 24 and 2024, but not for 4 and 12. */
const isYearNumber = (meaning: Meaning | undefined): boolean =>
  meaning?.type === 'number' && (meaning.digits.length === 2 ? meaning.value > 12 : meaning.digits.length === 4 && isPlausibleYear(meaning.value));

/** True for the hyphens in "17-May-2024", "2024-Q3" and "W12-2024", but not for the one in "Mon-Fri". */
function joins(before: Lexeme | undefined, after: Lexeme | undefined): boolean {
  const is = (lexeme: Lexeme | undefined, test: (meaning: Meaning) => boolean) =>
    lexeme?.readings.some(([first]) => test(first!)) ?? false;
  const isNumber = (meaning: Meaning) => meaning.type === 'number' || meaning.type === 'ordinal';
  // "2020-2023" is a range.
  const isShort = (meaning: Meaning) => isNumber(meaning) && !(meaning.type === 'number' && meaning.digits.length > 2);
  const isYear = (meaning: Meaning) => meaning.type === 'number' && meaning.digits.length === 4;
  const isMonth = (meaning: Meaning) => meaning.type === 'month';
  const isMark = (meaning: Meaning) =>
    meaning.type === 'quarterMark' || (meaning.type === 'unit' && (meaning.unit === 'week' || meaning.unit === 'quarter'));
  return (
    (is(before, isNumber) && is(after, isMonth) && !is(before, isMonth)) || (is(before, isMonth) && is(after, isNumber) && !is(after, isMonth)) ||
    (is(before, isYear) && is(after, isMark)) || (is(before, isShort) && is(after, isYear)) ||
    // "month-end".
    (is(before, (meaning) => meaning.type === 'unit') && is(after, (meaning) => meaning.type === 'edge'))
  );
}

/** Upper bound for the readings that are tried, so ambiguous words cannot make parsing slow. */
const MAX_READINGS = 256;

/** All ways to pick one reading per lexeme, starting with the most likely one of each. */
export function* tokenizations(lexemes: readonly Lexeme[]): Generator<Token[]> {
  const choice = lexemes.map(() => 0);
  for (let count = 0; count < MAX_READINGS; count++) {
    yield lexemes.flatMap(({ readings, start, end, spaced }, i) =>
      readings[choice[i]!]!.map((meaning, j) => ({ meaning, start, end, spaced: spaced && j === 0 })),
    );
    let i = lexemes.length - 1;
    while (i >= 0 && choice[i] === lexemes[i]!.readings.length - 1) choice[i--] = 0;
    if (i < 0) return;
    choice[i]!++;
  }
}

