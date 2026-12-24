import type { SnapDirection } from './calendar';
import type { DateShortcutError } from './errors';
import type { Precision, Prefer } from './evaluate';
import type { DayPart, Locale } from './locale';
import type { Shortcut } from './vocabulary';

export type { Precision, Prefer, Shortcut, SnapDirection };

export interface DateShortcutsOptions {
  /**
   * A `Locale` object, or a BCP 47 tag such as "de" or "en-GB". The tag decides the order of numeric dates,
   * the first day of the week and 12- or 24-hour times. Default: "en".
   */
  locale?: string | Locale | undefined;
  /** IANA time zone in which "today" and all times are meant. Default: the time zone of the system. */
  timeZone?: string | undefined;
  /** The current time, or a function that returns it. Default: the clock, read on every call. */
  now?: Date | number | (() => Date | number) | undefined;
  /**
   * Which date is meant when the input leaves it open: "Friday", "March", "3/15", "15" and years with two digits.
   *
   * - `future` (default): the next one, today included
   * - `past`: the last one, today included
   * - `nearest`: the closest one
   * - `current`: the one in the current week, month or year
   */
  prefer?: Prefer | undefined;
  /** Time for input without one, as "HH:mm" or "HH:mm:ss". Without it, such results have no time. */
  defaultTime?: string | undefined;
  /** Set to false to accept dates only. Default: true. */
  allowTime?: boolean | undefined;
  /** Earliest result. An ISO date or any other shortcut, such as "today", or a function that returns one. */
  min?: string | (() => string) | undefined;
  /** Latest result. An ISO date or any other shortcut, such as "+1y", or a function that returns one. */
  max?: string | (() => string) | undefined;
  /** Set to false to ignore the weekday in "Fri, May 25" where that is a Saturday. Default: true. */
  checkWeekday?: boolean | undefined;
  /** Your own words, each standing for a longer input: `{ payday: '25th.', xmas: '12/25' }`. */
  shortcuts?: Record<string, Shortcut> | undefined;
  /** Days that are not workdays, as ISO dates or as a function that decides. */
  holidays?: Iterable<string> | ((isoDate: string) => boolean) | undefined;
  /** Days of the week without work, 0 = Sunday. Default: `[6, 0]`. */
  weekend?: readonly number[] | undefined;
  /** First day of the week, 0 = Sunday. Default: that of the locale. */
  weekStart?: number | undefined;
  /** Where a trailing "." moves a date that is not a workday. Default: "nearest". */
  snap?: SnapDirection | undefined;
  /** What the words for parts of the day mean, as "HH:mm". */
  dayParts?: Partial<Record<DayPart, string>> | undefined;
}

export interface DateResult {
  kind: 'date';
  /** The exact moment. For a result without a time this is the start of the day in `timeZone`. */
  date: Date;
  /** "2024-05-17", or "2024-05-17T17:00" with a time. Local to `timeZone`. */
  iso: string;
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
  /** "17:00", "17:00:30", or null when only a date was given. */
  time: string | null;
  /** What the input names: "next week" has the precision "week" and the first day of that week as its date. */
  precision: Precision;
  timeZone: string;
}

export interface RangeResult {
  kind: 'range';
  start: DateResult;
  /** The last day (or moment) that belongs to the range. */
  end: DateResult;
  /**
   * The moment at which the range is over: the start of the day after `end`, or `end` itself if it has a time.
   * Made for queries: `start.date <= x && x < until`.
   */
  until: Date;
  /** ISO 8601 interval of the first and last day: "2024-05-13/2024-05-17". */
  iso: string;
  timeZone: string;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: DateShortcutError };

export interface Suggestion<T extends DateResult | RangeResult = DateResult | RangeResult> {
  /** The complete input. Parsing it gives `result`. */
  text: string;
  /** What is missing between the input so far and `text`; empty if `text` is not a continuation of it. */
  completion: string;
  /** The result, written out: "Fri, May 17, 2024". */
  label: string;
  /** How far away a date is, "in 2 days", or how long a range is, "7 days". */
  hint: string;
  result: T;
}

export interface SuggestOptions {
  /** Maximum number of suggestions. Default: 8. */
  limit?: number | undefined;
}

export interface FormatOptions {
  /** "short" is "Fri, May 17, 2024", "long" is "Friday, May 17, 2024". Default: "short". */
  style?: 'short' | 'long' | undefined;
}

export interface DateShortcuts {
  /** The locale in use, with its regional conventions applied. */
  readonly locale: Locale;
  readonly timeZone: string;
  /** Reads a single date. Throws a `DateShortcutError` if the input is not one. */
  parse(input: string): DateResult;
  /** Like `parse`, but returns the error instead of throwing it. */
  safeParse(input: string): ParseResult<DateResult>;
  /** Reads a range: "mon - fri", "last 7 days", "this month". A single date is a range of one day. */
  parseRange(input: string): RangeResult;
  /** Like `parseRange`, but returns the error instead of throwing it. */
  safeParseRange(input: string): ParseResult<RangeResult>;
  /** Completes what has been typed so far. Every suggestion is valid input for `parse`. */
  suggest(input: string, options?: SuggestOptions): Suggestion<DateResult>[];
  /** Like `suggest`, for `parseRange`. */
  suggestRange(input: string, options?: SuggestOptions): Suggestion<RangeResult>[];
  /**
   * Writes a result in the language of the locale. `parse` and `parseRange` can read it back, except for years
   * such as 1730, which look like a time.
   */
  format(value: DateResult | RangeResult, options?: FormatOptions): string;
  /** How far away a date is, "tomorrow" or "in 3 weeks", and how long a range is: "7 days". */
  hint(value: DateResult | RangeResult): string;
  /** A copy with some options changed. */
  with(options: DateShortcutsOptions): DateShortcuts;
}
