import { describe, expect, it } from 'vitest';
import { createDateShortcuts } from '../src/index';
import { toInstant, toWallClock } from '../src/zone';
import { engine, random } from './helpers';

describe('wall clock and instant', () => {
  it.each(['UTC', 'America/New_York', 'Europe/Berlin', 'Asia/Kolkata', 'Australia/Lord_Howe', 'Pacific/Apia', 'America/St_Johns'])(
    'are inverse in %s', (timeZone) => {
      const { integer } = random(4);
      for (let i = 0; i < 1000; i++) {
        const instant = integer(0, 2_200_000_000) * 1000;
        const wall = toWallClock(instant, timeZone);
        const back = toInstant(wall, timeZone);
        // An hour that is repeated in autumn stands for two instants; the first one is meant.
        if (back !== instant) expect(toWallClock(back, timeZone)).toEqual(wall);
        expect(instant - back).toBeGreaterThanOrEqual(0);
        expect(instant - back).toBeLessThanOrEqual(3_600_000);
      }
    },
  );
});

describe('daylight saving', () => {
  const newYork = (now: string) => createDateShortcuts({ now: new Date(now), timeZone: 'America/New_York' });

  it('moves a time that is skipped to the one clocks show instead', () => {
    // On March 10, 2024 clocks went from 2:00 to 3:00.
    const result = newYork('2024-03-09T12:00:00Z').parse('tomorrow 2:30am');
    expect(result).toMatchObject({ iso: '2024-03-10T03:30', time: '03:30', date: new Date('2024-03-10T07:30:00Z') });
  });

  it('takes the first of two times that are repeated', () => {
    // On November 3, 2024 clocks went from 2:00 back to 1:00.
    const result = newYork('2024-11-02T12:00:00Z').parse('tomorrow 1:30am');
    expect(result.date).toEqual(new Date('2024-11-03T05:30:00Z'));
  });

  it('counts days by the calendar and hours by the clock', () => {
    const dates = newYork('2024-03-09T17:00:00Z');
    expect(dates.parse('tomorrow noon').date).toEqual(new Date('2024-03-10T16:00:00Z'));
    expect(dates.parse('+24h').iso).toBe('2024-03-10T13:00');
  });

  it('knows days that do not start at midnight', () => {
    // In São Paulo, November 4, 2018 started at 1:00.
    const dates = createDateShortcuts({ now: new Date('2018-11-03T12:00:00Z'), timeZone: 'America/Sao_Paulo' });
    const result = dates.parse('tomorrow');
    expect(result.iso).toBe('2018-11-04');
    expect(result.time).toBeNull();
    expect(result.date).toEqual(new Date('2018-11-04T03:00:00Z'));
  });

  it('knows a day that did not exist', () => {
    // Samoa skipped December 30, 2011.
    const dates = createDateShortcuts({ now: new Date('2011-12-30T02:00:00Z'), timeZone: 'Pacific/Apia' });
    expect(dates.parse('today').iso).toBe('2011-12-29');
    expect(dates.parse('12/31/2011').date).toEqual(new Date('2011-12-30T10:00:00Z'));
  });
});

describe('time zones', () => {
  it('decide which day today is', () => {
    const now = new Date('2024-05-15T23:30:00Z');
    expect(engine({ now, timeZone: 'America/Los_Angeles' }).parse('today').iso).toBe('2024-05-15');
    expect(engine({ now, timeZone: 'Asia/Tokyo' }).parse('today').iso).toBe('2024-05-16');
  });

  it('default to the one of the system', () => {
    expect(createDateShortcuts().timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it('have to exist', () => {
    expect(() => engine({ timeZone: 'Mars/Olympus_Mons' })).toThrow(RangeError);
  });

  it('are converted from ISO input with an offset', () => {
    const dates = engine({ timeZone: 'Asia/Tokyo' });
    expect(dates.parse('2024-05-17T17:00Z').iso).toBe('2024-05-18T02:00');
    expect(dates.parse('2024-05-17T17:00+02:00').date).toEqual(new Date('2024-05-17T15:00:00Z'));
    expect(dates.parse('2024-05-17T17:00:00.000Z').date).toEqual(new Date('2024-05-17T17:00:00Z'));
  });
});
