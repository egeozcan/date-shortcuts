/** What a language has to provide, and how regional conventions are derived from a BCP 47 tag. */

import { toEpochDay } from './calendar';
import { DAY_MS } from './zone';

export type Unit = 'minute' | 'hour' | 'day' | 'workday' | 'week' | 'weekend' | 'month' | 'quarter' | 'year';

export type DayPart = 'morning' | 'noon' | 'afternoon' | 'evening' | 'night' | 'midnight' | 'endOfDay';

/** Order of the parts of a numeric date such as 3/5/2024. */
export type DateOrder = 'dmy' | 'mdy' | 'ymd';

export interface LocaleWords {
  now?: string[];
  today?: string[];
  tomorrow?: string[];
  yesterday?: string[];
  dayAfterTomorrow?: string[];
  dayBeforeYesterday?: string[];

  /** "next", as in "next Friday" and "next month". */
  next?: string[];
  /** "coming", as in "the coming Friday": the closest one ahead. The same as "next" for weeks and months. */
  coming?: string[];
  /**
   * Those words for "next" and "coming" that count from the start of a range: "June 3 to the following Friday". They
   * have to be in one of these lists as well.
   */
  following?: string[];
  /** The one after the next: "übernächste Woche". */
  afterNext?: string[];
  /** The one before the last: "vorletzte Woche". */
  beforeLast?: string[];
  /** "last", as in "last Friday", "last 7 days" and "last Friday of March". */
  last?: string[];
  /** Words that make a month one of the calendar: "last 3 full months" and "calendar months" are not the last 90 days or so. */
  whole?: string[];
  /** Like "last", but up to now: "past month" are the last 30 days or so. */
  past?: string[];
  /** Like "next", but from now on: "within the next" week. */
  ahead?: string[];
  /** "this", as in "this week" and "this evening". */
  this?: string[];

  /** "ago". May stand before or after the amount: "3 days ago", "vor 3 Tagen". */
  ago?: string[];
  /** "in", as in "in 3 days". May stand after the amount as well: "3 gün sonra". */
  in?: string[];
  /** Words for "in" that only stand after the amount: "3 days later". */
  later?: string[];
  /** Those of both that mean any time until then: "within 3 days". */
  within?: string[];
  /** Like "until" in a range, but only up to where a period begins: "by June". On its own, it is that date. */
  by?: string[];
  /** "at the latest": like "by", but up to the end of a period, and it may stand after the date as well. */
  latest?: string[];
  /** "before", as in "3 days before Christmas". */
  before?: string[];
  /** "after", as in "2 weeks after Friday". */
  after?: string[];

  /** Between a length and its first day: "2 weeks starting Monday". */
  starting?: string[];
  /** Between a length and its last day: "week ending Friday". */
  ending?: string[];

  /** "start", as in "start of month". */
  start?: string[];
  /** "mid", as in "mid June". */
  middle?: string[];
  /** Between a start and a length: "Friday for 3 days". */
  lasting?: string[];
  /** "end", as in "end of next month". */
  end?: string[];
  /** "half", as in "first half of June". */
  half?: string[];
  /** Half a month in one word: "première quinzaine de juin". */
  halfMonth?: string[];
  /** Half a year in one word: "2. Halbjahr". */
  halfYear?: string[];

  /** Between the two halves of a range: "to", "until". */
  to?: string[];
  /** Those of them that only stand before days: the French "au" in "de lundi au 24", where "à 20" is an hour. */
  untilDay?: string[];
  /** Words for from, to, since and until with the article of a day: "du" and "au" in "du 17 au soir au 20 au matin". */
  onDay?: string[];
  /** In front of a range: "from Monday to Friday", "between Monday and Friday". */
  from?: string[];
  /** Between the halves of a range that starts with a `from` word: "and". */
  and?: string[];
  /** Before the day that a night ends on: the German "zum" and "auf" in "in der Nacht zum Samstag" and "Nacht von Freitag auf Samstag". */
  eve?: string[];
  /** From a date up to today: "since Monday". */
  since?: string[];
  /**
   * Those words for "since" that mean "from … on" as well, like the Italian "da". With a date that is closer ahead
   * than behind, they are not understood instead of going back to last year.
   */
  sinceOrFrom?: string[];
  /** From today up to a date: "until Friday". */
  until?: string[];

  am?: string[];
  pm?: string[];
  /** Marks a number as an hour: "17 Uhr", "17h", "17h30". */
  hourMark?: string[];

  /** Words for an amount of hours that go with times as well: "17 horas". From 13 on, it is taken for a time. */
  hours?: string[];
  /** What follows the hour and the minutes, if a language puts it there: the Turkish "5'i 10 geçe" is ten past five. */
  minutesPast?: string[];
  /** The same for minutes before the hour: "5'e 10 var". */
  minutesTo?: string[];

  /** Workday of the month: with "wd", "2wd" is the second workday of the month and "-1wd" the last. */
  nthWorkday?: string[];
  /** Letters in front of a quarter number, in addition to "q": "T3". */
  quarterMark?: string[];

  /** Words between a day and a time: "at". A number after them is an hour. */
  at?: string[];
  /** Words between a time and a day: "on". A number before them is an hour: "from 9 to 5 on June 3". */
  on?: string[];
  /** Words that carry no meaning of their own: "the", "of". */
  filler?: string[];
}

/**
 * The vocabulary and conventions of a language. Upper case, accents and extra white space never matter, so
 * "märz" also covers "MARZ". Every list may be left out.
 */
export interface Locale {
  /** BCP 47 tag, used for formatting. */
  tag: string;
  order: DateOrder;
  /** Whether times are written with am and pm. */
  hour12: boolean;
  /** Whether people write an hour as nothing but a number, so that "Fri 9" is a time. Else it is Friday the 9th. */
  bareHours: boolean;
  /** First day of the week, 0 = Sunday. */
  weekStart: number;
  /** Twelve lists of names, January first. */
  months: string[][];
  /** Seven lists of names, Sunday first. */
  weekdays: string[][];
  units: Partial<Record<Unit, string[]>>;
  words: LocaleWords;
  dayParts: Partial<Record<DayPart, string[]>>;
  /** Minutes in words, next to an hour: `{ 'half past': 30, 'quarter to': -15 }`. */
  minutes: Record<string, number>;
  /** Names of the numbers from 1 on. */
  numbers: string[][];
  /** Names of the ordinals from "first" on. */
  ordinals: string[][];
  /** Endings that make a number an ordinal: "st", "nd". */
  ordinalSuffixes: string[];
  /** Whether "3." means "3rd". Default: whether Intl writes days like that. */
  ordinalDot: boolean;
  /** Words that stand for a longer expression of the same language: "tonight" for "today night". */
  shortcuts: Record<string, string>;
  /**
   * What to suggest, best first. `{n}` is a number, and `{day|days}` picks the singular or the plural by that
   * number, or one of more forms, in the order in which counting reaches them: `{tydzień|tygodnie|tygodni}`.
   * `{weekday}`, `{month}` and `{d}` (a day of the month) are filled in too; `{weekday:0,6}` stands for Sunday and
   * Saturday only, for languages that need another form for some days. `{until}` is the weekday that a range from
   * `{weekday}` is likely to end on: "from {weekday} to {until}".
   */
  phrases: string[];
  /** Like `phrases`, but for ranges. The entries of `phrases` are suggested after these. */
  rangePhrases: string[];
  /**
   * What can follow a word that decides the form of the next one, best first: `{ seit: ['{weekday}', 'letzter Woche'] }`.
   * After all other words, everything in `phrases` can follow.
   */
  continuations: Record<string, string[]>;
  messages: LocaleMessages;
  /** Names of units that only some regions use, by region: `{ CA: { weekend: ['fin de semaine'] } }`. */
  regions: Record<string, Partial<Record<Unit, string[]>>>;
}

/** Shown by the input element. */
export interface LocaleMessages {
  /** The text is not a date. */
  invalid: string;
  /** The same in a field for ranges. */
  invalidRange: string;
  /** The text is a date that does not exist: "February 30". */
  impossible: string;
  /** The text names another day of the week than that of its date: "Mon, May 24, 2024". */
  wrongWeekday: string;
  /** The end of a range is before its start. */
  reversed: string;
  /** There is a time where only a day is wanted. */
  noTime: string;
  /** There is a range where a single date is wanted. */
  noRange: string;
  /** A required field is empty. */
  required: string;
  /** The same in a field for ranges. */
  requiredRange: string;
  /** `{limit}` is the first allowed date. */
  tooEarly: string;
  /** `{limit}` is the last allowed date. */
  tooLate: string;
}

export type LocaleDefinition = Pick<Locale, 'tag'> & Partial<Omit<Locale, 'tag'>>;

/** Regions whose weeks do not start on Monday, from the Unicode CLDR. */
const SUNDAY_FIRST =
  ' AG AS BD BR BS BT BW BZ CA CO DM DO ET GT GU HK HN ID IL IN JM JP KE KH KR LA MH MM MO MT MX MZ NI NP PA PE PH PK' +
  ' PR PT PY SA SG SV TH TT TW UM US VE VI WS YE ZA ZW ';
const SATURDAY_FIRST = ' AE AF BH DJ DZ EG IQ IR JO KW LY OM QA SD SY ';

/** Intl parts are only comparable in one calendar and with Latin digits. */
export function gregorian(tag: string): string {
  return new Intl.Locale(tag, { calendar: 'gregory', numberingSystem: 'latn' }).toString();
}

function weekStartOf(tag: string): number {
  const region = new Intl.Locale(tag).maximize().region;
  if (SUNDAY_FIRST.includes(` ${region} `)) return 0;
  if (SATURDAY_FIRST.includes(` ${region} `)) return 6;
  return region === 'MV' ? 5 : 1;
}

function orderOf(tag: string): DateOrder {
  const order = new Intl.DateTimeFormat(gregorian(tag), { year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(0)
    .map((part) => ({ day: 'd', month: 'm', year: 'y' })[part.type as string] ?? '')
    .join('');
  return order === 'mdy' || order === 'ymd' ? order : 'dmy';
}

/** Whether the day comes before the month in dates without a year. */
export function isDayFirst(tag: string): boolean {
  const parts = new Intl.DateTimeFormat(gregorian(tag), { month: 'numeric', day: 'numeric' }).formatToParts(0);
  return parts.find(({ type }) => type === 'day' || type === 'month')?.type === 'day';
}

/** What stands between day and month where dates are written in numbers: "/", "." or "-". */
export function dateSeparator(tag: string): string {
  const parts = new Intl.DateTimeFormat(gregorian(tag), { month: 'numeric', day: 'numeric' }).formatToParts(0);
  return parts.find(({ type }) => type === 'literal')?.value.trim() || '/';
}

function hour12Of(tag: string): boolean {
  return new Intl.DateTimeFormat(tag, { hour: 'numeric' }).resolvedOptions().hour12 ?? false;
}

/** Whether days are written with a dot: "1. Juni", "június 1.". */
function ordinalDotOf(tag: string): boolean {
  const parts = new Intl.DateTimeFormat(gregorian(tag), { day: 'numeric', month: 'long', timeZone: 'UTC' }).formatToParts(0);
  return parts[parts.findIndex(({ type }) => type === 'day') + 1]?.value.startsWith('.') ?? false;
}

/** Names as Intl writes them, both on their own and inside of a date, since languages inflect them. */
function intlNames(tag: string, field: 'month' | 'weekday'): string[][] {
  const count = field === 'month' ? 12 : 7;
  const sunday = toEpochDay(2024, 1, 7);
  return Array.from({ length: count }, (_, i) => {
    const day = field === 'month' ? toEpochDay(2024, i + 1, 15) : sunday + i;
    const names = new Set<string>();
    for (const style of ['long', 'short'] as const) {
      const options: Intl.DateTimeFormatOptions[] = [{ [field]: style }, { [field]: style, day: 'numeric' }];
      if (field === 'month') options.push({ month: style, day: 'numeric', year: 'numeric', weekday: 'short' });
      for (const option of options) {
        const parts = new Intl.DateTimeFormat(gregorian(tag), { ...option, timeZone: 'UTC' }).formatToParts(
          day * DAY_MS,
        );
        const name = parts.find((part) => part.type === field)?.value;
        // Some languages only have numbers for short months; those are read as numeric dates anyway.
        if (name && !/^\d+$/.test(name)) names.add(name.replace(/\.$/, '')).add(name);
      }
    }
    return [...names];
  });
}

/**
 * Completes a locale of your own. Everything that Intl knows about the language (month and weekday names, the
 * order of numeric dates, the first day of the week, 12- or 24-hour times) is filled in from the tag unless
 * you give it, so a useful locale needs little more than `units`, `words` and `phrases`.
 */
export function defineLocale(definition: LocaleDefinition): Locale {
  const { tag } = definition;
  checkLocale(definition);
  return {
    order: definition.order ?? orderOf(tag),
    hour12: definition.hour12 ?? hour12Of(tag),
    bareHours: false,
    weekStart: definition.weekStart ?? weekStartOf(tag),
    months: definition.months ?? intlNames(tag, 'month'),
    weekdays: definition.weekdays ?? intlNames(tag, 'weekday'),
    units: {},
    words: {},
    dayParts: {},
    minutes: {},
    numbers: [],
    ordinals: [],
    ordinalSuffixes: [],
    ordinalDot: ordinalDotOf(tag),
    shortcuts: {},
    phrases: [],
    rangePhrases: [],
    continuations: {},
    regions: {},
    messages: {
      invalid: 'This is not a date.',
      invalidRange: definition.messages?.invalid ?? 'This is not a date range.',
      impossible: 'This date does not exist.',
      wrongWeekday: 'The day of the week does not match the date.',
      reversed: 'The end is before the start.',
      noTime: 'Enter a date without a time.',
      noRange: 'Enter a single date.',
      required: 'Enter a date.',
      requiredRange: definition.messages?.required ?? 'Enter a date range.',
      tooEarly: 'The earliest date is {limit}.',
      tooLate: 'The latest date is {limit}.',
      ...definition.messages,
    },
    ...withoutUndefined(definition),
    tag,
  };
}

/** All lists of words that there are; the compiler complains about a missing one. */
const WORDS = Object.keys({
  now: 0, today: 0, tomorrow: 0, yesterday: 0, dayAfterTomorrow: 0, dayBeforeYesterday: 0, next: 0, coming: 0, afterNext: 0,
  beforeLast: 0, last: 0, whole: 0, past: 0, ahead: 0, this: 0, ago: 0, in: 0, later: 0, within: 0, by: 0, latest: 0, before: 0, after: 0, starting: 0, ending: 0,
  lasting: 0, start: 0, middle: 0, end: 0, half: 0, halfMonth: 0, halfYear: 0, to: 0, untilDay: 0, onDay: 0, from: 0, and: 0, eve: 0, following: 0, since: 0, sinceOrFrom: 0, until: 0, am: 0, pm: 0,
  hourMark: 0, hours: 0, minutesPast: 0, minutesTo: 0, nthWorkday: 0, quarterMark: 0, at: 0, on: 0, filler: 0,
} satisfies Record<keyof LocaleWords, 0>);
const UNITS = Object.keys({
  minute: 0, hour: 0, day: 0, workday: 0, week: 0, weekend: 0, month: 0, quarter: 0, year: 0,
} satisfies Record<Unit, 0>);
const DAY_PARTS = Object.keys({
  morning: 0, noon: 0, afternoon: 0, evening: 0, night: 0, midnight: 0, endOfDay: 0,
} satisfies Record<DayPart, 0>);
const ORDERS: readonly string[] = ['dmy', 'mdy', 'ymd'] satisfies Locale['order'][];
const MESSAGES = Object.keys({
  invalid: 0, invalidRange: 0, impossible: 0, wrongWeekday: 0, reversed: 0, noTime: 0, noRange: 0, required: 0, requiredRange: 0,
  tooEarly: 0, tooLate: 0,
} satisfies Record<keyof LocaleMessages, 0>);

const KEYS = Object.keys({
  tag: 0, order: 0, hour12: 0, bareHours: 0, weekStart: 0, months: 0, weekdays: 0, units: 0, words: 0, dayParts: 0, minutes: 0,
  numbers: 0, ordinals: 0, ordinalSuffixes: 0, ordinalDot: 0, shortcuts: 0, phrases: 0, rangePhrases: 0, continuations: 0,
  messages: 0, regions: 0,
} satisfies Record<keyof Locale, 0>);

/** A mistake in a list of words is hard to notice otherwise, since nothing but these words stops working. */
function checkLocale(definition: LocaleDefinition): void {
  const { months, weekdays, phrases = [], rangePhrases = [], continuations = {} } = definition;
  const checkList = (name: string, list: unknown) => {
    if (list !== undefined && !(Array.isArray(list) && list.every((word) => typeof word === 'string'))) {
      throw new TypeError(`${name}: expected a list of texts.`);
    }
  };
  for (const key of Object.keys(definition)) {
    if (!KEYS.includes(key)) throw new TypeError(`${key}: this is not one of ${KEYS.join(', ')}.`);
  }
  const { order } = definition;
  if (order !== undefined && !ORDERS.includes(order)) throw new TypeError(`order: "${String(order)}" is not one of ${ORDERS.join(', ')}.`);
  for (const [key, text] of Object.entries(definition.messages ?? {})) {
    if (!MESSAGES.includes(key)) throw new TypeError(`messages: "${key}" is not one of ${MESSAGES.join(', ')}.`);
    if (text !== undefined && typeof text !== 'string') throw new TypeError(`messages.${key}: expected a text.`);
  }
  for (const [region, units] of Object.entries(definition.regions ?? {})) {
    for (const [key, list] of Object.entries(units)) {
      if (!UNITS.includes(key)) throw new TypeError(`regions.${region}: "${key}" is not one of ${UNITS.join(', ')}.`);
      checkList(`regions.${region}.${key}`, list);
    }
  }
  for (const [phrase, minutes] of Object.entries(definition.minutes ?? {})) {
    if (!Number.isFinite(minutes)) throw new TypeError(`minutes.${phrase}: expected a number.`);
  }
  for (const [name, known] of [['words', WORDS], ['units', UNITS], ['dayParts', DAY_PARTS]] as const) {
    for (const [key, list] of Object.entries(definition[name] ?? {})) {
      if (!known.includes(key)) throw new TypeError(`${name}: "${key}" is not one of ${known.join(', ')}.`);
      checkList(`${name}.${key}`, list);
    }
  }
  for (const name of ['months', 'weekdays', 'numbers', 'ordinals'] as const) {
    const lists: unknown = definition[name];
    if (lists !== undefined && !Array.isArray(lists)) throw new TypeError(`${name}: expected a list of lists.`);
    for (const [i, list] of ((lists ?? []) as unknown[]).entries()) checkList(`${name}[${i}]`, list);
  }
  for (const [key, list] of Object.entries(continuations)) checkList(`continuations.${key}`, list);
  for (const name of ['phrases', 'rangePhrases', 'ordinalSuffixes'] as const) checkList(name, definition[name]);
  if (months && months.length !== 12) throw new TypeError(`months: there are ${months.length} of them, not 12.`);
  if (weekdays && weekdays.length !== 7) throw new TypeError(`weekdays: there are ${weekdays.length} of them, not 7.`);
  for (const [name, list] of Object.entries({ phrases, rangePhrases, continuations: Object.values(continuations).flat() })) {
    for (const phrase of list) {
      const [unknown] = phrase.match(/\{(?!(?:n|d|month|until|weekday(?::[0-6](?:,[0-6])*)?|[^{}|]*(?:\|[^{}|]*)+)\})[^}]*\}?/) ?? [];
      if (unknown) throw new TypeError(`${name}: "${unknown}" in "${phrase}" stands for nothing.`);
    }
  }
}

function withoutUndefined<T extends object>(value: T): Omit<T, 'messages'> {
  return Object.fromEntries(
    Object.entries(value).filter(([key, entry]) => entry !== undefined && key !== 'messages'),
  ) as Omit<T, 'messages'>;
}

/** The same language with the conventions of another region: English with "en-GB" is day first, 24 hours. */
export function regionalize(locale: Locale, tag: string): Locale {
  if (tag === locale.tag) return locale;
  let order = orderOf(tag);
  // Canada and South Africa officially put the year first, but nobody types "3/5" with that in mind.
  const region = new Intl.Locale(tag).region ?? '';
  if (order === 'ymd') order = region === 'ZA' ? 'dmy' : locale.order;
  const units = { ...locale.units };
  for (const [unit, names] of Object.entries(locale.regions[region] ?? {}) as [Unit, string[]][]) {
    units[unit] = [...(units[unit] ?? []), ...names];
  }
  return {
    ...locale,
    tag,
    units,
    order,
    hour12: hour12Of(tag),
    weekStart: weekStartOf(tag),
  };
}

