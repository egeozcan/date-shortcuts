import { describe, expect, it, vi } from 'vitest';
import { createDateShortcuts } from '../src/index';
import { engine, errorOf, read, readRange } from './helpers';

describe('prefer', () => {
  it.each([
    // input, future, past, nearest, current
    ['fri', '2024-05-17', '2024-05-10', '2024-05-17', '2024-05-17'],
    ['mon', '2024-05-20', '2024-05-13', '2024-05-13', '2024-05-13'],
    ['wed', '2024-05-15', '2024-05-15', '2024-05-15', '2024-05-15'],
    ['march', '2025-03-01', '2024-03-01', '2024-03-01', '2024-03-01'],
    ['may', '2024-05-01', '2024-05-01', '2024-05-01', '2024-05-01'],
    ['10', '2024-06-10', '2024-05-10', '2024-05-10', '2024-05-10'],
    ['31', '2024-05-31', '2024-03-31', '2024-05-31', '2024-05-31'],
    ['12/25', '2024-12-25', '2023-12-25', '2023-12-25', '2024-12-25'],
    ['2/29', '2028-02-29', '2024-02-29', '2024-02-29', '2024-02-29'],
    ['1/1/50', '2050-01-01', '1950-01-01', '2050-01-01', '2050-01-01'],
  ] as const)('%s', (input, future, past, nearest, current) => {
    expect({
      future: read(engine({ prefer: 'future' }), input),
      past: read(engine({ prefer: 'past' }), input),
      nearest: read(engine({ prefer: 'nearest' }), input),
      current: read(engine({ prefer: 'current' }), input),
    }).toEqual({ future, past, nearest, current });
  });

  it('does not change what is explicit', () => {
    const past = engine({ prefer: 'past' });
    expect(read(past, 'next fri')).toBe('2024-05-24');
    expect(read(past, '12/25/2024')).toBe('2024-12-25');
    expect(read(past, '+3d')).toBe('2024-05-18');
  });
});

describe('now', () => {
  it('can be a date, a number or a function', () => {
    const now = new Date('2030-01-01T00:00:00Z');
    for (const value of [now, now.getTime(), () => now, () => now.getTime()]) {
      expect(read(engine({ now: value }), 'today')).toBe('2030-01-01');
    }
  });

  it('is read again on every call', () => {
    let now = new Date('2024-05-15T10:00:00Z');
    const dates = engine({ now: () => now, min: 'today' });
    expect(read(dates, '5/15')).toBe('2024-05-15');
    now = new Date('2024-05-16T10:00:00Z');
    expect(read(dates, 'today')).toBe('2024-05-16');
    expect(read(dates, '5/15/2024')).toBe('too_early');
  });

  it('defaults to the clock', () => {
    vi.useFakeTimers({ now: new Date('2031-07-08T12:34:56Z') });
    try {
      expect(createDateShortcuts({ timeZone: 'UTC' }).parse('now').iso).toBe('2031-07-08T12:34');
    } finally {
      vi.useRealTimers();
    }
  });

  it('has to be valid', () => {
    expect(() => engine({ now: new Date(NaN) })).toThrow(RangeError);
  });
});

describe('min and max', () => {
  const dates = engine({ min: 'today', max: '+1m' });

  it('limit the result, both included', () => {
    expect(read(dates, 'yesterday')).toBe('too_early');
    expect(read(dates, 'today')).toBe('2024-05-15');
    expect(read(dates, '6/15')).toBe('2024-06-15');
    expect(read(dates, '6/16')).toBe('too_late');
    expect(read(dates, 'today 1am')).toBe('2024-05-15T01:00');
    expect(read(dates, '6/15 11pm')).toBe('2024-06-15T23:00');
  });

  it('limit both ends of a range', () => {
    expect(readRange(dates, 'yesterday - tomorrow')).toBe('too_early');
    expect(readRange(dates, 'tomorrow - 7/1')).toBe('too_late');
    expect(readRange(dates, 'tomorrow - fri')).toBe('2024-05-16/2024-05-17');
  });

  it('name the limit in the error', () => {
    expect(errorOf(() => dates.parse('yesterday'))).toMatchObject({
      code: 'too_early', limit: 'Wed, May 15, 2024', message: 'The earliest date is Wed, May 15, 2024.',
    });
    expect(errorOf(() => dates.parse('7/1'))).toMatchObject({ code: 'too_late', limit: 'Sat, Jun 15, 2024' });
  });

  it('can have a time', () => {
    const office = engine({ min: 'today 9am', max: 'today 5pm' });
    expect(read(office, '8:59')).toBe('too_early');
    expect(read(office, '9am')).toBe('2024-05-15T09:00');
    expect(read(office, '5pm')).toBe('2024-05-15T17:00');
    expect(read(office, '17:01')).toBe('too_late');
    expect(read(office, 'today')).toBe('2024-05-15');
  });

  it('use the last day of a period as the maximum', () => {
    expect(read(engine({ max: 'this month' }), '5/31')).toBe('2024-05-31');
    expect(read(engine({ max: '2024' }), '12/31')).toBe('2024-12-31');
  });

  it('are checked when the engine is created', () => {
    expect(() => engine({ min: 'nonsense' })).toThrow(/^min: "nonsense" is not a date/);
    expect(() => engine({ max: '2/30' })).toThrow(RangeError);
  });

  it('can come from a function', () => {
    let limit = 'tomorrow';
    const moving = engine({ min: () => limit });
    expect(read(moving, 'today')).toBe('too_early');
    limit = 'yesterday';
    expect(read(moving, 'today')).toBe('2024-05-15');
    expect(() => engine({ max: () => 'nonsense' })).toThrow(/^max: "nonsense" is not a date/);
  });

  it('hide suggestions that are not allowed', () => {
    const texts = dates.suggest('').map(({ result }) => result.iso);
    expect(texts.length).toBeGreaterThan(3);
    for (const iso of texts) expect(iso >= '2024-05-15' && iso <= '2024-06-15').toBe(true);
  });
});

describe('defaultTime and allowTime', () => {
  it('adds a time to input without one', () => {
    const dates = engine({ defaultTime: '09:30' });
    expect(read(dates, 'tomorrow')).toBe('2024-05-16T09:30');
    expect(read(dates, 'tomorrow 5pm')).toBe('2024-05-16T17:00');
    expect(read(dates, '+2h')).toBe('2024-05-15T12:00');
    expect(dates.parse('tomorrow').precision).toBe('day');
  });

  it('refuses times', () => {
    const dates = engine({ allowTime: false });
    expect(read(dates, 'tomorrow')).toBe('2024-05-16');
    expect(read(dates, 'tomorrow 5pm')).toBe('time_not_allowed');
    expect(read(dates, '+2h')).toBe('time_not_allowed');
    expect(read(dates, 'now')).toBe('2024-05-15');
    expect(readRange(dates, '9am - 5pm')).toBe('time_not_allowed');
    for (const text of ['5', 't', 'tomorrow ', '']) {
      for (const { result } of dates.suggest(text)) expect(result.time).toBeNull();
    }
  });

  it('have to make sense', () => {
    expect(() => engine({ defaultTime: '25:00' })).toThrow(RangeError);
    expect(() => engine({ defaultTime: '9am' })).toThrow(RangeError);
    expect(() => engine({ defaultTime: '09:00', allowTime: false })).toThrow(RangeError);
  });
});

describe('workdays', () => {
  it('skip holidays, given as a list', () => {
    const dates = engine({ holidays: ['2024-05-16', '2024-05-17'] });
    expect(read(dates, '+1bd')).toBe('2024-05-20');
    expect(read(dates, 'next workday')).toBe('2024-05-20');
    expect(read(dates, '5/16.')).toBe('2024-05-15');
  });

  it('skip holidays, given as a function', () => {
    const dates = engine({ holidays: (day) => day.endsWith('-05-16') });
    expect(read(dates, '+1bd')).toBe('2024-05-17');
  });

  it('respect another weekend', () => {
    const dates = engine({ weekend: [5, 6] });
    expect(read(dates, '+2bd')).toBe('2024-05-19');
    expect(readRange(dates, 'this weekend')).toBe('2024-05-17/2024-05-18');
  });

  it('snap in the direction that was chosen', () => {
    expect(read(engine({ snap: 'nearest' }), 'saturday.')).toBe('2024-05-17');
    expect(read(engine({ snap: 'next' }), 'saturday.')).toBe('2024-05-20');
    expect(read(engine({ snap: 'previous' }), 'sunday.')).toBe('2024-05-17');
  });

  it('report a calendar without any', () => {
    const dates = engine({ holidays: () => true });
    expect(read(dates, '+1bd')).toBe('out_of_range');
    expect(read(dates, 'today.')).toBe('out_of_range');
  });

  it('need valid options', () => {
    expect(() => engine({ holidays: ['12/25/2024'] })).toThrow(/holidays/);
    expect(() => engine({ weekend: [0, 1, 2, 3, 4, 5, 6] })).toThrow(RangeError);
    expect(() => engine({ weekend: [7] })).toThrow(RangeError);
    expect(() => engine({ snap: 'up' as never })).toThrow(RangeError);
    expect(() => engine({ prefer: 'tomorrow' as never })).toThrow(RangeError);
    expect(() => engine({ weekStart: 7 })).toThrow(RangeError);
  });
});

describe('checkWeekday', () => {
  it('can accept a weekday that does not match the date', () => {
    const dates = engine({ checkWeekday: false });
    expect(read(engine(), 'Mon, May 24, 2024')).toBe('weekday_mismatch');
    expect(read(dates, 'Mon, May 24, 2024')).toBe('2024-05-24');
    expect(read(dates, 'Mon, 5/24')).toBe('2024-05-24');
    expect(readRange(dates, 'Mon, May 24 – Tue, May 27, 2024')).toBe('2024-05-24/2024-05-27');
    // Where the weekday says which date it is, it still counts.
    expect(read(dates, 'mon')).toBe('2024-05-20');
    expect(read(dates, 'fri 13')).toBe('2024-09-13');
    expect(read(dates, 'last friday of may')).toBe('2024-05-31');
  });
});

describe('weekStart', () => {
  it('overrides the locale', () => {
    expect(readRange(engine({ weekStart: 1 }), 'this week')).toBe('2024-05-13/2024-05-19');
    expect(readRange(engine({ weekStart: 6 }), 'this week')).toBe('2024-05-11/2024-05-17');
  });
});

describe('dayParts', () => {
  it('change what the words mean', () => {
    const dates = engine({ dayParts: { evening: '19:30', endOfDay: '17:00' } });
    expect(read(dates, 'fri evening')).toBe('2024-05-17T19:30');
    expect(read(dates, 'eod')).toBe('2024-05-15T17:00');
    expect(read(dates, 'tomorrow end of day')).toBe('2024-05-16T17:00');
    expect(() => engine({ dayParts: { noon: '12' } })).toThrow(RangeError);
  });
});

describe('shortcuts', () => {
  const dates = engine({
    shortcuts: {
      payday: '25th.',
      xmas: 'dec 25',
      'sprint end': 'friday next week',
      'xmas eve': 'xmas - 1d',
      'last fiscal year': '2023-04-01 .. 2024-03-31',
      launch: ({ today }) => (today < '2024-06-01' ? '2024-06-01' : '2025-06-01'),
    },
  });

  it('stand for longer input and combine with everything else', () => {
    expect(read(dates, 'payday')).toBe('2024-05-24');
    expect(read(dates, 'XMAS')).toBe('2024-12-25');
    expect(read(dates, 'xmas 8pm')).toBe('2024-12-25T20:00');
    expect(read(dates, 'sprint end')).toBe('2024-05-24');
    expect(read(dates, 'xmas eve')).toBe('2024-12-24');
    expect(read(dates, '2 weeks before xmas')).toBe('2024-12-11');
    expect(read(dates, 'launch')).toBe('2024-06-01');
    expect(readRange(dates, 'last fiscal year')).toBe('2023-04-01/2024-03-31');
    expect(read(dates, 'last fiscal year')).toBe('unexpected_range');
    expect(readRange(dates, 'today - xmas')).toBe('2024-05-15/2024-12-25');
  });

  it('are suggested first', () => {
    expect(dates.suggest('')[0]).toMatchObject({ text: 'payday', result: { iso: '2024-05-24' } });
    expect(dates.suggest('xm').map(({ text }) => text)).toEqual(['xmas', 'xmas eve']);
    expect(dates.suggestRange('last f')[0]).toMatchObject({ text: 'last fiscal year', completion: 'iscal year' });
  });

  it('are checked when the engine is created', () => {
    expect(() => engine({ shortcuts: { foo: 'no idea' } })).toThrow(/foo/);
    expect(() => engine({ shortcuts: { a1: 'b1', b1: 'a1' } })).toThrow(/refers to itself/);
    expect(() => engine({ shortcuts: { foo: 'foo' } })).toThrow(RangeError);
    expect(() => engine({ shortcuts: { '': 'today' } })).toThrow();
  });

  it('point errors at the shortcut, not inside of it', () => {
    expect(errorOf(() => dates.parse('next week xmas'))).toMatchObject({ code: 'syntax', index: 10, length: 4 });
  });

  it('may replace built-in words', () => {
    expect(read(engine({ shortcuts: { eod: 'today 6pm' } }), 'eod')).toBe('2024-05-15T18:00');
  });
});

describe('with', () => {
  it('returns a copy with other options', () => {
    const dates = engine({ min: 'today' });
    const free = dates.with({ min: undefined, locale: 'de' });
    expect(read(free, 'gestern')).toBe('2024-05-14');
    expect(read(dates, 'yesterday')).toBe('too_early');
  });
});
