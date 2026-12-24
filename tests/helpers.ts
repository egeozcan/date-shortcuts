import { createDateShortcuts, DateShortcutError, type DateShortcuts, type DateShortcutsOptions } from '../src/index';

/** A Wednesday. */
export const NOW = new Date('2024-05-15T10:00:00Z');

export function engine(options: DateShortcutsOptions = {}): DateShortcuts {
  return createDateShortcuts({ now: NOW, timeZone: 'UTC', ...options });
}

/** The ISO form of a date, or the code of the error. */
export function read(dates: DateShortcuts, input: string): string {
  const result = dates.safeParse(input);
  return result.ok ? result.value.iso : result.error.code;
}

export function readRange(dates: DateShortcuts, input: string): string {
  const result = dates.safeParseRange(input);
  return result.ok ? result.value.iso : result.error.code;
}

export function errorOf(run: () => unknown): DateShortcutError {
  try {
    run();
  } catch (error) {
    if (error instanceof DateShortcutError) return error;
    throw error;
  }
  throw new Error('expected a DateShortcutError');
}

/** Repeatable pseudo-random numbers (mulberry32), so that a failure can be reproduced. */
export function random(seed: number) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const integer = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return { integer, pick: <T>(list: readonly T[]): T => list[integer(0, list.length - 1)]! };
}
