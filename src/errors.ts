export type DateShortcutErrorCode =
  /** Nothing was typed. */
  | 'empty'
  /** A word is not in the vocabulary of the locale. `index` and `length` point at it. */
  | 'unknown_word'
  /** The words are known but do not add up to a date. `index` points at the first one that did not fit. */
  | 'syntax'
  /** The input names a date that does not exist, such as February 30. */
  | 'invalid_date'
  /** The input names a time that does not exist, such as 25:00. */
  | 'invalid_time'
  /** The weekday and the date contradict each other, as in "Mon, May 17, 2024". */
  | 'weekday_mismatch'
  /** The result leaves the years 1 to 9999, or an amount is absurdly large. */
  | 'out_of_range'
  /** A range ends before it starts. */
  | 'reversed_range'
  /** The input is a range such as "last 7 days", but a single date was asked for. */
  | 'unexpected_range'
  /** The input has a time, but the `allowTime` option is false. */
  | 'time_not_allowed'
  /** The result is before the `min` option. */
  | 'too_early'
  /** The result is after the `max` option. */
  | 'too_late';

/** Thrown for input that is not a date. Mistakes in the options throw a RangeError or TypeError instead. */
export class DateShortcutError extends Error {
  readonly code: DateShortcutErrorCode;
  readonly input: string;
  /** Where the problem starts in `input`. */
  readonly index: number;
  /** How many characters of `input` are affected. */
  readonly length: number;
  /** The limit that was crossed, written out, for `too_early` and `too_late`. */
  readonly limit: string | undefined;

  constructor(
    code: DateShortcutErrorCode,
    message: string,
    input: string,
    index = 0,
    length = input.length - index,
    limit?: string,
  ) {
    super(message);
    this.name = 'DateShortcutError';
    this.code = code;
    this.input = input;
    this.index = index;
    this.length = length;
    this.limit = limit;
  }
}
