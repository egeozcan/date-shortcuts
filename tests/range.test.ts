import { describe, expect, it } from 'vitest';
import { engine, readRange } from './helpers';

const en = engine();

function table(name: string, cases: Record<string, string>, dates = en) {
  describe(name, () => {
    it.each(Object.entries(cases))('%s → %s', (input, expected) => expect(readRange(dates, input)).toBe(expected));
  });
}

// Today is Wednesday, May 15, 2024, 10:00.

table('periods', {
  today: '2024-05-15/2024-05-15',
  'this week': '2024-05-12/2024-05-18',
  'next week': '2024-05-19/2024-05-25',
  'last month': '2024-04-01/2024-04-30',
  'this quarter': '2024-04-01/2024-06-30',
  'next year': '2025-01-01/2025-12-31',
  'this weekend': '2024-05-18/2024-05-19',
  'march 2024': '2024-03-01/2024-03-31',
  '2024-02': '2024-02-01/2024-02-29',
  '2023': '2023-01-01/2023-12-31',
  'q1 2025': '2025-01-01/2025-03-31',
  w20: '2024-05-13/2024-05-19',
  '2025-W01': '2024-12-30/2025-01-05',
});

table('spans', {
  'last 7 days': '2024-05-09/2024-05-15',
  'next 7 days': '2024-05-15/2024-05-21',
  'past 3 weeks': '2024-04-25/2024-05-15',
  'last 12 months': '2023-05-16/2024-05-15',
  'next 2 years': '2024-05-15/2026-05-14',
  'last 5 workdays': '2024-05-09/2024-05-15',
  'last 24 hours': '2024-05-14T10:00/2024-05-15T10:00',
  'next 90 minutes': '2024-05-15T10:00/2024-05-15T11:30',
  wtd: '2024-05-12/2024-05-15',
  mtd: '2024-05-01/2024-05-15',
  qtd: '2024-04-01/2024-05-15',
  ytd: '2024-01-01/2024-05-15',
});

table('two dates', {
  'mon - fri': '2024-05-20/2024-05-24',
  'mon-fri': '2024-05-20/2024-05-24',
  'mon – fri': '2024-05-20/2024-05-24',
  'mon..fri': '2024-05-20/2024-05-24',
  'mon to fri': '2024-05-20/2024-05-24',
  'from mon to fri': '2024-05-20/2024-05-24',
  'between monday and friday': '2024-05-20/2024-05-24',
  'today - fri': '2024-05-15/2024-05-17',
  'mon - today': '2024-05-13/2024-05-15',
  'may 13 - 17': '2024-05-13/2024-05-17',
  'may 10 - 14': '2025-05-10/2025-05-14',
  'may 16 - 17': '2024-05-16/2024-05-17',
  '13 - 17': '2024-05-13/2024-05-17',
  '10 - 14': '2024-06-10/2024-06-14',
  '13 - 17 may': '2024-05-13/2024-05-17',
  '13 - 17 dec': '2024-12-13/2024-12-17',
  '5/13 9am - 5/17 5pm': '2024-05-13T09:00/2024-05-17T17:00',
  'may 13 - 17, 2024': '2024-05-13/2024-05-17',
  'may 13 - may 17, 2024': '2024-05-13/2024-05-17',
  'may 28 - jun 3': '2024-05-28/2024-06-03',
  '12/28 - 1/3': '2024-12-28/2025-01-03',
  '12/28-1/3': '2024-12-28/2025-01-03',
  'dec 28 - jan 3 2025': '2024-12-28/2025-01-03',
  '2024-05-13/2024-05-17': '2024-05-13/2024-05-17',
  '2024-05-13..2024-05-17': '2024-05-13/2024-05-17',
  'march - may': '2024-03-01/2024-05-31',
  'june - august': '2024-06-01/2024-08-31',
  'january - march': '2025-01-01/2025-03-31',
  'q1 - q2': '2024-01-01/2024-06-30',
  '2023 - 2024': '2023-01-01/2024-12-31',
  'today .. +2w': '2024-05-15/2024-05-29',
  'jun 1 .. +2w': '2024-06-01/2024-06-15',
  'Tue, May 9 – Mon, May 15, 2023': '2023-05-09/2023-05-15',
  'may 17 - may 17': '2024-05-17/2024-05-17',
});

table('a minus is still a minus where it can be one', {
  't - 3d': '2024-05-12/2024-05-12',
  'eom - 1w': '2024-05-24/2024-05-24',
  '5-17-2024': '2024-05-17/2024-05-17',
});

table('times', {
  '9am - 5pm': '2024-05-15T09:00/2024-05-15T17:00',
  '5 - 7pm': '2024-05-15T17:00/2024-05-15T19:00',
  '9 - 5pm': '2024-05-15T09:00/2024-05-15T17:00',
  '5pm - 7': '2024-05-15T17:00/2024-05-15T19:00',
  '11am - 1': '2024-05-15T11:00/2024-05-15T13:00',
  '5 - 7am': '2024-05-15T05:00/2024-05-15T07:00',
  '8 - 10pm': '2024-05-15T20:00/2024-05-15T22:00',
  '10pm - 2': '2024-05-15T22:00/2024-05-16T02:00',
  '10pm - 2am': '2024-05-15T22:00/2024-05-16T02:00',
  '9:00 - 5:00': '2024-05-15T09:00/2024-05-15T17:00',
  '5:00 - 7:00': '2024-05-15T17:00/2024-05-15T19:00',
  '5:00 - 17:00': '2024-05-15T05:00/2024-05-15T17:00',
  'tomorrow 5 - 7pm': '2024-05-16T17:00/2024-05-16T19:00',
  '5 - 7am tomorrow': '2024-05-16T05:00/2024-05-16T07:00',
  '9:00 - 17:00 tomorrow': '2024-05-16T09:00/2024-05-16T17:00',
  'tomorrow 9am - 5pm': '2024-05-16T09:00/2024-05-16T17:00',
  '22:00 - 2:00': '2024-05-15T22:00/2024-05-16T02:00',
  '5pm - fri': '2024-05-15T17:00/2024-05-17',
  'fri - sun 11am': '2024-05-17/2024-05-19T11:00',
  'fri 5pm - sun 11am': '2024-05-17T17:00/2024-05-19T11:00',
  '5/17 5pm .. +2h': '2024-05-17T17:00/2024-05-17T19:00',
});

table('open ends', {
  'since monday': '2024-05-13/2024-05-15',
  'since march': '2024-03-01/2024-05-15',
  'since 5/1': '2024-05-01/2024-05-15',
  'until friday': '2024-05-15/2024-05-17',
  'until eom': '2024-05-15/2024-05-31',
  'until 5pm': '2024-05-15T10:00/2024-05-15T17:00',
});

table('what is not a range', {
  '': 'empty',
  'mon -': 'syntax',
  '- fri': 'syntax',
  'mon - tue - wed': 'syntax',
  'mon .. tue .. wed': 'syntax',
  '2024-05-17 .. 2024-05-13': 'reversed_range',
  'today - yesterday': 'reversed_range',
  'since tomorrow': 'reversed_range',
  'mon - 2/30': 'invalid_date',
  'mon - foo': 'unknown_word',
});

describe('the end of a range', () => {
  it('is the next midnight for days, which makes the range easy to query', () => {
    const range = engine({ timeZone: 'America/New_York' }).parseRange('mon - fri');
    expect(range.start.date).toEqual(new Date('2024-05-20T04:00:00Z'));
    expect(range.end.date).toEqual(new Date('2024-05-24T04:00:00Z'));
    expect(range.until).toEqual(new Date('2024-05-25T04:00:00Z'));
  });

  it('is the time itself if there is one', () => {
    const range = en.parseRange('9am - 5pm');
    expect(range.until).toEqual(range.end.date);
  });

  it('exists even on the last day', () => {
    expect(en.parseRange('9999-12-31').until).toEqual(new Date('+010000-01-01T00:00:00Z'));
  });

  it('ignores the default time, which is for appointments', () => {
    expect(readRange(engine({ defaultTime: '09:00' }), 'mon - fri')).toBe('2024-05-20/2024-05-24');
  });
});
