import { describe, expect, it } from 'vitest';
import { engine, read } from './helpers';

const en = engine();

function table(name: string, cases: Record<string, string>, dates = en) {
  describe(name, () => {
    it.each(Object.entries(cases))('%s → %s', (input, expected) => expect(read(dates, input)).toBe(expected));
  });
}

// Today is Wednesday, May 15, 2024, 10:00.

table('relative days', {
  today: '2024-05-15',
  t: '2024-05-15',
  tod: '2024-05-15',
  tomorrow: '2024-05-16',
  tmr: '2024-05-16',
  yesterday: '2024-05-14',
  now: '2024-05-15T10:00',
  'the day after tomorrow': '2024-05-17',
  'day before yesterday': '2024-05-13',
  TOMORROW: '2024-05-16',
  '  tomorrow  ': '2024-05-16',
});

table('amounts', {
  '+1d': '2024-05-16',
  '-1d': '2024-05-14',
  '+ 3 days': '2024-05-18',
  '3d': '2024-05-18',
  '3 days': '2024-05-18',
  'three days': '2024-05-18',
  '+2w': '2024-05-29',
  '+1m': '2024-06-15',
  '+1q': '2024-08-15',
  '+1y': '2025-05-15',
  '+w': '2024-05-22',
  '-y': '2023-05-15',
  'in 3 days': '2024-05-18',
  'in a week': '2024-05-22',
  'in two weeks': '2024-05-29',
  '3 days ago': '2024-05-12',
  'a year ago': '2023-05-15',
  '2 weeks from now': '2024-05-29',
  '1 month before today': '2024-04-15',
  'a week before tomorrow': '2024-05-09',
  '3 days after 6/1': '2024-06-04',
  'a week from friday': '2024-05-24',
  '+1y2m3d': '2025-07-18',
  '+1y 2m 3d': '2025-07-18',
  '+1y -2m': '2025-03-15',
  '-1y 2m': '2023-03-15',
  'today - 2 weeks': '2024-05-01',
  '+0d': '2024-05-15',
});

table('amounts of time', {
  '+2h': '2024-05-15T12:00',
  '+90min': '2024-05-15T11:30',
  '+1h30m': '2024-05-15T11:30',
  'in 2 hours': '2024-05-15T12:00',
  '15 minutes ago': '2024-05-15T09:45',
  '+1d2h': '2024-05-16T12:00',
  '-11h': '2024-05-14T23:00',
  'tomorrow 9am +90min': '2024-05-16T10:30',
});

table('ends of months when counting', {
  '1/31/2024 +1m': '2024-02-29',
  '1/31/2023 +1m': '2023-02-28',
  '2/29/2024 +1y': '2025-02-28',
  '3/31/2024 -1m': '2024-02-29',
  '12/31/2024 +1q': '2025-03-31',
});

table('workdays', {
  '+1bd': '2024-05-16',
  '+3bd': '2024-05-20',
  '-3bd': '2024-05-10',
  '5 business days': '2024-05-22',
  '3 workdays ago': '2024-05-10',
  'next workday': '2024-05-16',
  'last workday': '2024-05-14',
  '1wd': '2024-05-01',
  '2wd': '2024-05-02',
  '-1wd': '2024-05-31',
  'jun 1wd': '2024-06-03',
  'last workday of march': '2025-03-31',
  'first workday of next month': '2024-06-03',
});

table('snapping to a workday', {
  '6/1.': '2024-05-31',
  '6/2.': '2024-06-03',
  'saturday.': '2024-05-17',
  'today.': '2024-05-15',
});

table('weekdays', {
  wednesday: '2024-05-15',
  fri: '2024-05-17',
  tue: '2024-05-21',
  'this friday': '2024-05-17',
  'this mon': '2024-05-20',
  'next friday': '2024-05-24',
  'next wed': '2024-05-22',
  'last friday': '2024-05-10',
  'last wed': '2024-05-08',
  'friday next week': '2024-05-24',
  'next week friday': '2024-05-24',
  '2nd monday of june': '2024-06-10',
  'last friday of the month': '2024-05-31',
  'first monday in september': '2024-09-02',
});

table('weeks start on Sunday in en-US', {
  'next sunday': '2024-05-19',
  'this sunday': '2024-05-19',
  sow: '2024-05-12',
  eow: '2024-05-18',
  'next week': '2024-05-19',
});

table('weeks start on Monday in en-GB', {
  'next sunday': '2024-05-26',
  'this sunday': '2024-05-19',
  sow: '2024-05-13',
  eow: '2024-05-19',
  'next week': '2024-05-20',
}, engine({ locale: 'en-GB' }));

table('periods and their edges', {
  'this month': '2024-05-01',
  'next month': '2024-06-01',
  'last month': '2024-04-01',
  'next quarter': '2024-07-01',
  'next year': '2025-01-01',
  som: '2024-05-01',
  eom: '2024-05-31',
  soq: '2024-04-01',
  eoq: '2024-06-30',
  soy: '2024-01-01',
  eoy: '2024-12-31',
  'end of month': '2024-05-31',
  'end of next month': '2024-06-30',
  'start of next year': '2025-01-01',
  '+1m eom': '2024-06-30',
  'eom +1d': '2024-06-01',
  '3 days before eom': '2024-05-28',
  'end of february': '2025-02-28',
  '15th of next month': '2024-06-15',
  q3: '2024-07-01',
  'q1 2025': '2025-01-01',
  'end of q3': '2024-09-30',
  'end of quarter 3': '2024-09-30',
  'end of week 30': '2024-07-28',
  'end of week 5pm': '2024-05-18T17:00',
  'end of 2025': '2025-12-31',
  w30: '2024-07-22',
  'week 1 2025': '2024-12-30',
  '2025-W01': '2024-12-30',
  '2025-W01-3': '2025-01-01',
  weekend: '2024-05-18',
  'next weekend': '2024-05-25',
});

table('dates', {
  '2024-05-17': '2024-05-17',
  '2024/5/7': '2024-05-07',
  '20240517': '2024-05-17',
  '5/17/2024': '2024-05-17',
  '5/17/24': '2024-05-17',
  '5-17-2024': '2024-05-17',
  '5.17.2024': '2024-05-17',
  '5/17': '2024-05-17',
  '5/14': '2025-05-14',
  '15': '2024-05-15',
  '14': '2024-06-14',
  '14th': '2024-06-14',
  'the 14th': '2024-06-14',
  'may 17': '2024-05-17',
  'may 17th, 2024': '2024-05-17',
  '17 may 2024': '2024-05-17',
  'tue, may 14': '2024-05-14',
  'thu, may 15': '2025-05-15',
  'fri 13': '2024-09-13',
  'fri 17': '2024-05-17',
  'fri 5': '2024-05-17T17:00',
  '17th of may': '2024-05-17',
  '17may': '2024-05-17',
  'may 14': '2025-05-14',
  'july 14 1789': '1789-07-14',
  'may 17 1730': '2024-05-17T17:30',
  'may 17 0900': '2024-05-17T09:00',
  march: '2025-03-01',
  'march 2024': '2024-03-01',
  '2024': '2024-01-01',
  'fri, may 17, 2024': '2024-05-17',
  'Friday, May 17, 2024': '2024-05-17',
  '2/29': '2028-02-29',
  '2024-05-17T17:00': '2024-05-17T17:00',
  '2024-05-17 17:00:30': '2024-05-17T17:00:30',
});

table('years with two digits', {
  '1/1/73': '2073-01-01',
  '1/1/74': '1974-01-01',
  '1/1/99': '1999-01-01',
  '1/1/00': '2000-01-01',
});

table('times', {
  '5pm': '2024-05-15T17:00',
  '9am': '2024-05-15T09:00',
  '5:30 pm': '2024-05-15T17:30',
  '17:45': '2024-05-15T17:45',
  '12am': '2024-05-15T00:00',
  '12pm': '2024-05-15T12:00',
  'tomorrow 5pm': '2024-05-16T17:00',
  'tomorrow at 5': '2024-05-16T17:00',
  'tomorrow at five': '2024-05-16T17:00',
  'tomorrow at 9': '2024-05-16T09:00',
  'tomorrow at 12': '2024-05-16T12:00',
  'tomorrow 5:30': '2024-05-16T17:30',
  'tomorrow 530': '2024-05-16T17:30',
  'tomorrow 05:30': '2024-05-16T05:30',
  'tomorrow 0530': '2024-05-16T05:30',
  'tomorrow 5am': '2024-05-16T05:00',
  '5pm tomorrow': '2024-05-16T17:00',
  'fri 17:00': '2024-05-17T17:00',
  'next fri @ 9:30am': '2024-05-24T09:30',
  'may 17 5p': '2024-05-17T17:00',
  'tomorrow noon': '2024-05-16T12:00',
  'tomorrow morning': '2024-05-16T09:00',
  'friday evening': '2024-05-17T18:00',
  tonight: '2024-05-15T20:00',
  midnight: '2024-05-15T00:00',
});

table('times where nobody writes am and pm', {
  'tomorrow at 5': '2024-05-16T05:00',
  'tomorrow 5:30': '2024-05-16T05:30',
  'tomorrow 17': '2024-05-16T17:00',
  'fri 17': '2024-05-17',
  'fri 18': '2024-05-17T18:00',
}, engine({ locale: 'en-GB' }));

table('what is not a date', {
  '': 'empty',
  '   ': 'empty',
  foo: 'unknown_word',
  '2/30': 'invalid_date',
  '13/1/2024': 'invalid_date',
  '2/29/2023': 'invalid_date',
  '32': 'invalid_date',
  '25:00': 'invalid_time',
  '13pm': 'invalid_time',
  'mon, may 17, 2024': 'weekday_mismatch',
  'mon, may 17 2000': 'weekday_mismatch',
  'mon, may 17': 'weekday_mismatch',
  'mon 5/17/24': 'weekday_mismatch',
  'today tomorrow': 'syntax',
  'may may': 'syntax',
  '+': 'syntax',
  '+99999999y': 'out_of_range',
  '-3000y': 'out_of_range',
  'mon - fri': 'unexpected_range',
  'last 7 days': 'unexpected_range',
});

describe('every spelling a person might use for the same moment', () => {
  it.each([
    'tomorrow 5pm', 'tomorrow 5 pm', 'tomorrow, 5pm', 'tomorrow at 5pm', 'tomorrow @5pm', '5pm tomorrow', 'tmr 17:00',
    'thu 5pm', 'thursday 17:00', 'may 16 5pm', '5/16 5pm', '16 may 17:00', '+1d 5pm', '5pm +1d', 'in 1 day at 5pm',
    '2024-05-16 17:00', '2024-05-16T17:00', '20240516 1700',
  ])('%s', (input) => expect(read(en, input)).toBe('2024-05-16T17:00'));
});

describe('precision', () => {
  it.each([
    ['tomorrow', 'day'], ['next week', 'week'], ['next month', 'month'], ['march', 'month'], ['q3', 'quarter'],
    ['next year', 'year'], ['2025', 'year'], ['5pm', 'minute'], ['end of month', 'day'],
  ])('%s has the precision %s', (input, expected) => expect(en.parse(input).precision).toBe(expected));
});

describe('the result', () => {
  it('has all parts of the wall clock', () => {
    expect(engine({ timeZone: 'America/New_York' }).parse('fri 5:30pm')).toEqual({
      kind: 'date',
      date: new Date('2024-05-17T21:30:00Z'),
      iso: '2024-05-17T17:30',
      year: 2024,
      month: 5,
      day: 17,
      time: '17:30',
      precision: 'minute',
      timeZone: 'America/New_York',
    });
  });

  it('has no time if none was given, and then starts with the day', () => {
    const result = engine({ timeZone: 'America/New_York' }).parse('fri');
    expect(result.time).toBeNull();
    expect(result.date).toEqual(new Date('2024-05-17T04:00:00Z'));
  });
});
