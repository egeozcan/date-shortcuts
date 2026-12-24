/** Conversion between instants and the wall clock of a time zone, built on Intl. */

import type { EpochDay } from './calendar';

export const DAY_MS = 86_400_000;

export interface WallClock {
  day: EpochDay;
  /** Seconds since midnight. */
  seconds: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
      timeZone,
      hourCycle: 'h23',
      era: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Checks an IANA time zone name and returns it; without a name, returns the time zone of the system. */
export function resolveTimeZone(timeZone: string | undefined): string {
  if (timeZone === undefined || timeZone === 'local') {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  }
  try {
    formatterFor(timeZone);
  } catch {
    throw new RangeError(`timeZone: "${timeZone}" is not a time zone this runtime knows. Use an IANA name such as "Europe/Berlin".`);
  }
  return timeZone;
}

/** The wall clock in `timeZone`, encoded as if it were UTC. */
function wallAsUtc(instant: number, timeZone: string): number {
  if (timeZone === 'UTC') return Math.floor(instant / 1000) * 1000;
  const fields: Record<string, string> = {};
  for (const part of formatterFor(timeZone).formatToParts(instant)) fields[part.type] = part.value;
  const year = Number(fields.year);
  const wall = new Date(0);
  wall.setUTCFullYear(fields.era?.startsWith('B') ? 1 - year : year, Number(fields.month) - 1, Number(fields.day));
  wall.setUTCHours(Number(fields.hour), Number(fields.minute), Number(fields.second));
  return wall.getTime();
}

function offsetAt(instant: number, timeZone: string): number {
  return wallAsUtc(instant, timeZone) - Math.floor(instant / 1000) * 1000;
}

export function toWallClock(instant: number, timeZone: string): WallClock {
  const wall = wallAsUtc(instant, timeZone);
  const day = Math.floor(wall / DAY_MS);
  return { day, seconds: (wall - day * DAY_MS) / 1000 };
}

/**
 * The instant at which clocks in `timeZone` show the given time. Follows Temporal's "compatible" rule for
 * daylight saving changes: a time that happens twice is the first one, a skipped time moves forward.
 */
export function toInstant({ day, seconds }: WallClock, timeZone: string): number {
  const wall = day * DAY_MS + seconds * 1000;
  if (timeZone === 'UTC') return wall;
  const before = offsetAt(wall - DAY_MS, timeZone);
  const after = offsetAt(wall + DAY_MS, timeZone);
  const matches = [wall - before, wall - after].filter((instant) => wallAsUtc(instant, timeZone) === wall);
  return matches.length > 0 ? Math.min(...matches) : wall - before;
}
