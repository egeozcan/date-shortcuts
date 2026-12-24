/** Formatting through Intl, in a form that the parser reads back. */

import { fromEpochDay, isoDate, pad, toEpochDay, type EpochDay } from './calendar';
import type { Point, Precision } from './evaluate';
import type { Locale } from './locale';
import type { DateResult, FormatOptions, RangeResult } from './types';
import { DAY_MS, toInstant } from './zone';

export function isoTime(seconds: number): string {
  const time = `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}`;
  return seconds % 60 === 0 ? time : `${time}:${pad(seconds % 60)}`;
}

/** Also takes what is left of a date after `JSON.parse(JSON.stringify(result))`. */
export function toMs(date: Date): number {
  return new Date(date).getTime();
}

function toEpochMs({ day, seconds }: Point): number {
  return day * DAY_MS + (seconds ?? 0) * 1000;
}

function isoOffset(ms: number): string {
  const minutes = Math.round(Math.abs(ms) / 60_000);
  return `${ms < 0 ? '-' : '+'}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function toDateResult(point: Point, precision: Precision, timeZone: string): DateResult {
  const time = point.seconds === null ? null : isoTime(point.seconds);
  const date = isoDate(point.day);
  // When clocks are set back, an hour happens twice. Only the offset can tell the second one from the first.
  const isRepeated = point.seconds !== null && toInstant({ day: point.day, seconds: point.seconds }, timeZone) !== point.instant;
  const offset = isRepeated ? isoOffset(toEpochMs(point) - point.instant) : '';
  return {
    kind: 'date',
    date: new Date(point.instant),
    iso: time === null ? date : `${date}T${time}${offset}`,
    ...fromEpochDay(point.day),
    time,
    precision,
    timeZone,
  };
}

export function epochDayOf(value: DateResult): EpochDay {
  return toEpochDay(value.year, value.month, value.day);
}

/** "2024-05-17 17:05", which every language reads. */
function plain({ iso, time }: DateResult): string {
  return time === null ? iso : `${iso.slice(0, 10)} ${time}`;
}

/** Formats wall clock values, so the time zone of the result does not matter here. */
export class Formatter {
  private readonly cache = new Map<string, Intl.DateTimeFormat>();
  private relativeFormat: Intl.RelativeTimeFormat | undefined;
  private isReadable: boolean | undefined;
  private isShortReadable: boolean | undefined;

  /** `read` parses a text and returns the ISO forms of the start and the end of what it says. */
  constructor(
    private readonly locale: Locale,
    private readonly read: (text: string) => [start: string, end: string] | null,
  ) {}

  /**
   * Whether the parser understands how Intl writes dates in this language. It does not where words are inflected
   * in ways that Intl does not tell, or not separated by spaces.
   */
  private canReadBack(): boolean {
    this.isReadable ??= Array.from({ length: 24 }, (_, i) => i).every((i) => {
      // Every month, every weekday and every hour.
      const day = toEpochDay(2023, 1, 1) + 15 * i;
      const value = toDateResult({ day, seconds: i * 3600 + 300, instant: 0 }, 'minute', 'UTC');
      const dateOnly = { ...value, time: null, iso: value.iso.slice(0, 10) };
      const style = i % 2 === 0 ? 'short' : 'long';
      return [value, dateOnly].every((sample) => this.read(this.write(sample, style, 'date'))?.[0] === sample.iso.slice(0, 16));
    });
    return this.isReadable;
  }

  /** The same for "June 3 – June 7, 2024", where only the second half has a year. */
  private canShorten(): boolean {
    this.isShortReadable ??= Array.from({ length: 24 }, (_, i) => i).every((i) => {
      const [start, end] = [3, 7].map((day) => toDateResult({ day: toEpochDay(2023, 1 + (i % 12), day), seconds: null, instant: 0 }, 'day', 'UTC')) as [DateResult, DateResult];
      const read = this.read(this.join(start, end, i < 12 ? 'short' : 'long', 'monthAndDay'));
      return read?.[0] === start.iso && read[1] === end.iso;
    });
    return this.isShortReadable;
  }

  private join(start: DateResult, end: DateResult, style: 'short' | 'long', parts: 'date' | 'monthAndDay'): string {
    return `${this.write(start, style, parts)} – ${this.write(end, style, 'date')}`;
  }

  private write(value: DateResult, style: 'short' | 'long', parts: 'date' | 'monthAndDay' | 'time'): string {
    if (style !== 'short' && style !== 'long') throw new TypeError('style: must be "short" or "long".');
    if (value.time !== null && value.time.length > 5 && !this.locale.hour12) {
      // Canadian French writes seconds as "17 h 30 min 05 s", which is hard to type and to read.
      if (parts === 'time') return value.time;
      return `${this.write({ ...value, time: null }, style, parts)}, ${value.time}`;
    }
    const key = `${style} ${parts} ${value.time?.length}`;
    let formatter = this.cache.get(key);
    if (!formatter) {
      const options: Intl.DateTimeFormatOptions = { timeZone: 'UTC', calendar: 'gregory', numberingSystem: 'latn' };
      if (parts !== 'time') Object.assign(options, { weekday: style, month: style, day: 'numeric' });
      if (parts === 'date') options.year = 'numeric';
      if (value.time !== null) {
        options.hour = 'numeric';
        options.minute = '2-digit';
        options.hourCycle = this.locale.hour12 ? 'h12' : 'h23';
        if (value.time.length > 5) options.second = '2-digit';
      }
      formatter = new Intl.DateTimeFormat(this.locale.tag, options);
      this.cache.set(key, formatter);
    }
    // Appending "Z" formats the wall clock as if it were UTC, in the UTC formatter.
    const text = formatter.format(new Date(`${value.iso.slice(0, 10)}T${value.time ?? '00:00'}Z`));
    // Intl writes "1 mai", but the first of a month is "1er mai" in French.
    return value.day === 1 && parts !== 'time' && this.locale.tag.startsWith('fr') ? text.replace(/(^|\s)1(?=\s\p{L})/u, '$11er') : text;
  }

  date(value: DateResult, { style = 'short' }: FormatOptions = {}): string {
    return this.canReadBack() ? this.write(value, style, 'date') : plain(value);
  }

  /** Leaves out what both ends have in common: the year, or the day if they are times of the same day. */
  range({ start, end }: RangeResult, { style = 'short' }: FormatOptions = {}): string {
    if (start.iso === end.iso) return this.date(start, { style });
    if (!this.canReadBack()) return `${plain(start)} – ${plain(end)}`;
    if (start.time !== null && end.time !== null && epochDayOf(start) === epochDayOf(end)) {
      return `${this.write(start, style, 'date')} – ${this.write(end, style, 'time')}`;
    }
    const isSameYear = start.time === null && end.time === null && start.year === end.year;
    return this.join(start, end, style, isSameYear && this.canShorten() ? 'monthAndDay' : 'date');
  }

  /** The length of a range: "7 days", "2 hours". */
  length({ start, end, until }: RangeResult): string {
    const isTimed = start.time !== null && end.time !== null;
    const minutes = (toMs(until) - toMs(start.date)) / 60_000;
    // "32 hours" says more than "1 day".
    if (isTimed && minutes < 2880 && minutes !== 1440) {
      const rest = minutes % 60;
      // "90 minutes", but "8 hours 30 minutes".
      return minutes > 120 || rest === 0 ? `${this.unit((minutes - rest) / 60, 'hour')}${rest === 0 ? '' : ` ${this.unit(rest, 'minute')}`}` : this.unit(minutes, 'minute');
    }
    return this.unit(isTimed ? Math.round(minutes / 1440) : epochDayOf(end) - epochDayOf(start) + 1, 'day');
  }

  private unit(value: number, unit: 'minute' | 'hour' | 'day'): string {
    return new Intl.NumberFormat(this.locale.tag, { style: 'unit', unit, unitDisplay: 'long' }).format(value);
  }

  distance(value: DateResult, today: EpochDay, now: number): string {
    this.relativeFormat ??= new Intl.RelativeTimeFormat(this.locale.tag, { numeric: 'auto' });
    const days = epochDayOf(value) - today;
    const moment = toMs(value.date);
    if (value.time !== null && Math.abs(moment - now) < DAY_MS / 2) {
      const minutes = Math.round((moment - now) / 60_000);
      // "in 90 minutes" says more than "in 2 hours".
      if (Math.abs(minutes) < 120 && (minutes === 0 || minutes % 60 !== 0)) return this.relativeFormat.format(minutes, 'minute');
      return this.relativeFormat.format(Math.round(minutes / 60), 'hour');
    }
    const distance = Math.abs(days);
    if (distance < 14) return this.relativeFormat.format(days, 'day');
    if (distance < 60) return this.relativeFormat.format(Math.round(days / 7), 'week');
    if (distance < 540) return this.relativeFormat.format(Math.round(days / 30.44), 'month');
    return this.relativeFormat.format(Math.round(days / 365.25), 'year');
  }
}
