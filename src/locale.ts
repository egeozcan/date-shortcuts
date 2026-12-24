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
  /** "last", as in "last Friday", "last 7 days" and "last Friday of March". */
  last?: string[];
  /** "this", as in "this week" and "this evening". */
  this?: string[];

  /** "ago". May stand before or after the amount: "3 days ago", "vor 3 Tagen". */
  ago?: string[];
  /** "in", as in "in 3 days". May stand after the amount as well: "3 gün sonra". */
  in?: string[];
  /** "before", as in "3 days before Christmas". */
  before?: string[];
  /** "after", as in "2 weeks after Friday". */
  after?: string[];

  /** "start", as in "start of month". */
  start?: string[];
  /** "mid", as in "mid June". */
  middle?: string[];
  /** "end", as in "end of next month". */
  end?: string[];

  /** Between the two halves of a range: "to", "until". */
  to?: string[];
  /** In front of a range: "from Monday to Friday", "between Monday and Friday". */
  from?: string[];
  /** Between the halves of a range that starts with a `from` word: "and". */
  and?: string[];
  /** From a date up to today: "since Monday". */
  since?: string[];
  /** From today up to a date: "until Friday". */
  until?: string[];

  am?: string[];
  pm?: string[];
  /** Marks a number as an hour: "17 Uhr", "17h", "17h30". */
  hourMark?: string[];

  /** Workday of the month: with "wd", "2wd" is the second workday of the month and "-1wd" the last. */
  nthWorkday?: string[];
  /** Letters in front of a quarter number, in addition to "q": "T3". */
  quarterMark?: string[];

  /** Words between a day and a time: "at". A number after them is an hour. */
  at?: string[];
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
  /** Whether "3." means "3rd". */
  ordinalDot: boolean;
  /** Whether short names end with a dot: "Sa." for "Samstag". */
  abbreviationDot: boolean;
  /** Words that stand for a longer expression of the same language: "tonight" for "today night". */
  shortcuts: Record<string, string>;
  /**
   * What to suggest, best first. `{n}` is a number, and `{day|days}` picks the singular or the plural by that
   * number. `{weekday}`, `{month}` and `{d}` (a day of the month) are filled in too; `{weekday:0,6}` stands for
   * Sunday and Saturday only, for languages that need another form for some days.
   */
  phrases: string[];
  /** Like `phrases`, but for ranges. The entries of `phrases` are suggested after these. */
  rangePhrases: string[];
  messages: LocaleMessages;
}

/** Shown by the input element. */
export interface LocaleMessages {
  /** The text is not a date. */
  invalid: string;
  /** A required field is empty. */
  required: string;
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

function hour12Of(tag: string): boolean {
  return new Intl.DateTimeFormat(tag, { hour: 'numeric' }).resolvedOptions().hour12 ?? false;
}

function hasAbbreviationDot(tag: string): boolean {
  const options = { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' } as const;
  return new Intl.DateTimeFormat(gregorian(tag), options).formatToParts(0).some(
    ({ type, value }, i, parts) =>
      (type === 'weekday' || type === 'month') &&
      (value.endsWith('.') || (parts[i + 1]?.value.startsWith('.') ?? false)),
  );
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
        const name = parts.find((part) => part.type === field)?.value.replace(/\.$/, '');
        // Some languages only have numbers for short months; those are read as numeric dates anyway.
        if (name && !/^\d+$/.test(name)) names.add(name);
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
  return {
    order: definition.order ?? orderOf(tag),
    hour12: definition.hour12 ?? hour12Of(tag),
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
    ordinalDot: false,
    abbreviationDot: definition.abbreviationDot ?? hasAbbreviationDot(tag),
    shortcuts: {},
    phrases: [],
    rangePhrases: [],
    messages: {
      invalid: 'This is not a date.',
      required: 'Enter a date.',
      tooEarly: 'The earliest date is {limit}.',
      tooLate: 'The latest date is {limit}.',
      ...definition.messages,
    },
    ...withoutUndefined(definition),
    tag,
  };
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
  if (order === 'ymd') order = new Intl.Locale(tag).region === 'ZA' ? 'dmy' : locale.order;
  return {
    ...locale,
    tag,
    order,
    hour12: hour12Of(tag),
    weekStart: weekStartOf(tag),
    abbreviationDot: hasAbbreviationDot(tag),
  };
}

