import { describe, expect, it } from 'vitest';
import { defineLocale } from '../src/index';
import { engine, errorOf, read, readRange } from './helpers';

/** What people write into calendars, forms and messages. "Now" is Wednesday, May 15, 2024, 10:00. */
type Cases = Record<string, Record<string, string>>;

const DATES: Cases = {
  en: {
    // A week or a count that has begun is the one that people talk about.
    'week of may 13': '2024-05-12', 'week of the 13th': '2024-05-12', 'week of may 5': '2025-05-04', '3 weeks after may 1': '2024-05-22',
    '2 weeks starting may 13': '2024-05-27', 'week of june 5': '2024-06-02',
    // Numbers as they are written.
    '1,000 days ago': '2021-08-19', '1,000 days from today': '2027-02-09', 'in .5 hours': '2024-05-15T10:30', '1,5 hours': '2024-05-15T11:30',
    'may 5,2024': '2024-05-05', 'in 2 hours 30': '2024-05-15T12:30', '1.5 months from now': '2024-06-30', '1,2024': 'syntax',
    // Four digits before hours are a time, unless they are counted.
    '1730 hours': '2024-05-15T17:30', '0900h': '2024-05-15T09:00', 'in 1000 hours': '2024-06-26T02:00', '1000 hours ago': '2024-04-03T18:00',
    // The end of something.
    'last of the month': '2024-05-31', 'the last of june': '2024-06-30', 'second last day of june': '2024-06-29',
    'second to last day of june': '2024-06-29', 'middle of the week': '2024-05-15', 'within 2 weeks': '2024-05-29', 'right now': '2024-05-15T10:00',
    // These say nothing, or two things at once.
    'days ago': 'syntax', 'first monday of now': 'syntax', 'first monday of next friday': 'syntax', 'half of june': 'syntax',
  },
  'en-GB': { 'week of 13 may': '2024-05-13', 'fri 9': '2024-05-17T09:00' },
  de: {
    'Freitag 13': '2024-09-13', 'viertel fünf': '2024-05-15T04:15', 'in ein paar Tagen': '2024-05-18', 'zwanzigster Juni': '2024-06-20',
    'in anderthalb Monaten': '2024-06-30', '1.000 Tage': '2027-02-09', '1730 Uhr': '2024-05-15T17:30', 'drei Tage vorher': '2024-05-12',
  },
  es: {
    'el viernes 13': '2024-09-13', 'jueves, día 4 de julio': '2024-07-04', 'hoy a la tarde': '2024-05-15T15:00', '15,30 h': '2024-05-15T15:30',
    'en un mes y medio': '2024-06-30', 'a fines de mes': '2024-05-31', 'el próximo mes de junio': '2024-06-01', 'el 1 de junio del próximo año': '2025-06-01',
  },
  fr: {
    'le vendredi 13': '2024-09-13', 'jeudi 4': '2024-07-04', 'vendredi 17': '2024-05-17', "d'ici vendredi": '2024-05-17',
    'dans un mois et demi': '2024-06-30', 'milieu de semaine': '2024-05-15',
  },
  it: {
    '3 giorni prima': '2024-05-12', 'una settimana prima': '2024-05-08', '3 giorni prima di venerdì': '2024-05-14', 'venerdì 13': '2024-09-13',
    'la prima domenica di giugno': '2024-06-02', 'oggi a mezzogiorno': '2024-05-15T12:00', 'tra un mese e mezzo': '2024-06-30',
  },
  nl: {
    'wo 22-5': '2024-05-22', 'vr 17-5': '2024-05-17', 'vrijdag 13': '2024-09-13', 'anderhalve maand': '2024-06-30',
    '1730 u': '2024-05-15T17:30', 'over 1000 uur': '2024-06-26T02:00',
  },
  pt: {
    'quinta, dia 4 de julho': '2024-07-04', 'quinta, dia 4': '2024-07-04', 'quinta, dia 5 de julho': 'weekday_mismatch', '2a': '2024-05-20',
    '2a feira': '2024-05-20', 'em 2a': '2026-05-15', 'há 2a': '2022-05-15', 'hoje à tarde': '2024-05-15T15:00', '5 horas da tarde': '2024-05-15T17:00',
    'daqui 3 dias': '2024-05-18', 'em um mês e meio': '2024-06-30',
  },
  tr: {
    'cuma 13': '2024-09-13', 'cumadan 3 gün önce': '2024-05-14', "1 Haziran'dan 2 gün sonra": '2024-06-03', 'bir buçuk ay sonra': '2024-06-30',
    'yarın dokuzda': '2024-05-16T09:00',
  },
};

const RANGES: Cases = {
  en: {
    'week of may 13': '2024-05-12/2024-05-18', '30 days starting may 1': '2024-05-01/2024-05-30', 'within 2 weeks': '2024-05-15/2024-05-29',
    // Appointments: the hours come first or last.
    '9-5 friday': '2024-05-17T09:00/2024-05-17T17:00', '9-5 on friday': '2024-05-17T09:00/2024-05-17T17:00', '3 june 9-5': '2024-06-03T09:00/2024-06-03T17:00',
    '9-5 may 17': '2024-05-17T09:00/2024-05-17T17:00', '4 july from 2 to 4pm': '2024-07-04T14:00/2024-07-04T16:00', 'monday 14-16': '2024-05-20T14:00/2024-05-20T16:00',
    '9-5 first friday of next month': '2024-06-07T09:00/2024-06-07T17:00',
    // A night belongs to the day on which it begins.
    '10pm - 2am friday': '2024-05-17T22:00/2024-05-18T02:00', '5pm - 9am tomorrow': '2024-05-15T17:00/2024-05-16T09:00',
    // Halves.
    'first half of june': '2024-06-01/2024-06-15', 'second half of june': '2024-06-16/2024-06-30', 'second half of the year': '2024-07-01/2024-12-31',
    h1: '2024-01-01/2024-06-30', 'h2 2025': '2025-07-01/2025-12-31', 'today & tomorrow': '2024-05-15/2024-05-16', '0900h - 1730h': '2024-05-15T09:00/2024-05-15T17:30',
  },
  de: { 'erste Hälfte Juni': '2024-06-01/2024-06-15', 'zweite Jahreshälfte': '2024-07-01/2024-12-31', '1. Halbjahr': '2024-01-01/2024-06-30' },
  es: { 'segunda quincena de junio': '2024-06-16/2024-06-30', 'viernes 9 a 11': '2024-05-17T09:00/2024-05-17T11:00' },
  fr: {
    'deuxième quinzaine de juin': '2024-06-16/2024-06-30', 'première moitié de juin': '2024-06-01/2024-06-15',
    'vendredi 9 à 11': '2024-05-17T09:00/2024-05-17T11:00',
  },
  it: { 'prima metà di giugno': '2024-06-01/2024-06-15', 'oggi fino a mezzogiorno': '2024-05-15T10:00/2024-05-15T12:00' },
  nl: { 'eerste helft van juni': '2024-06-01/2024-06-15', 'di 9-11': '2024-05-21T09:00/2024-05-21T11:00', 'wo 22-5 tot vr 24-5': '2024-05-22/2024-05-24' },
  pt: { '2a a 6a': '2024-05-20/2024-05-24', '2ª a 6ª': '2024-05-20/2024-05-24', 'primeira quinzena de junho': '2024-06-01/2024-06-15' },
  tr: { 'haziranın ilk yarısı': '2024-06-01/2024-06-15' },
};

/** Periods that two halves share, spans that move with today, weekends, and numbers next to words. */
const MORE_DATES: Cases = {
  en: {
    'weekend after next': '2024-06-01', 'the weekend after may 20': '2024-05-25', 'the weekend before june 5': '2024-06-01',
    'weekend starting may 25': '2024-05-25', 'second weekend in june': '2024-06-08', 'week of next monday': '2024-05-19',
    '2 hours before midnight': '2024-05-15T22:00', '2 1/2 hours': '2024-05-15T12:30', '½ hour ago': '2024-05-15T09:30',
    '2024-05-15T10:00:00.000Z': '2024-05-15T10:00', '20240515T100000Z': '2024-05-15T10:00', 'by june': '2024-06-01', 'couple days': '2024-05-17',
    'apr/2025': '2025-04-01', 'june/july': 'unknown_word', 'in week': '2024-05-22',
  },
  es: {
    'viernes 24 a las 9': '2024-05-24T09:00', 'lunes 3 a las 9': '2024-06-03T09:00', 'oct 25': '2025-10-01',
    'primer fin de semana de junio': '2024-06-01', 'un par de días': '2024-05-17', 'a las 5 en punto': '2024-05-15T05:00', '3T 2024': '2024-07-01',
    '24/may/2024': '2024-05-24',
  },
  it: {
    'venerdì 24 alle 9': '2024-05-24T09:00', 'entro la prossima settimana': '2024-05-26', 'ott 25': '2025-10-01', "venerdi'": '2024-05-17',
    'tra un paio di giorni': '2024-05-17',
  },
  pt: {
    'sexta 24 às 9h': '2024-05-24T09:00', 'out 25': '2025-10-01', 'dia 20/05 às 9h': '2024-05-20T09:00',
  },
  fr: {
    'vendredi 24 à 9h30': '2024-05-24T09:30', 'vendredi en 15': '2024-05-31', "d'ici juin": '2024-06-30',
  },
  de: {
    'Okt 25': '2025-10-01', 'Mai 20': '2024-05-20', 'Wochenende nach dem 20. Mai': '2024-05-25', 'Woche vom nächsten Montag': '2024-05-20',
    'Monatsbeginn': '2024-05-01', 'spätestens am 20. Mai': '2024-05-20',
  },
  tr: {
    'haziran 25': '2025-06-01', 'onbeş mayıs': '2024-05-15', '2023 yılında': '2023-01-01',
  },
  nl: {
    'over een paar dagen': '2024-05-18', 'over een halfuur': '2024-05-15T10:30',
  },
};

const MORE_RANGES: Cases = {
  en: {
    'mon - fri next week': '2024-05-20/2024-05-24', 'thu 9am - fri 5pm next week': '2024-05-23T09:00/2024-05-24T17:00',
    'mon 9am - 5pm next week': '2024-05-20T09:00/2024-05-20T17:00', 'the 5th to the 10th of next month': '2024-06-05/2024-06-10',
    'june to august next year': '2025-06-01/2025-08-31', 'july 1 - 5 next year': '2025-07-01/2025-07-05',
    'mon - sun next week': '2024-05-20/2024-05-26', 'sat - sun next week': '2024-05-25/2024-05-26', 'mon - fri week 22': '2024-05-27/2024-05-31',
    'week 5 - 10 next year': '2025-01-27/2025-03-09', 'monday 9am to friday 5pm in 2 weeks': '2024-06-03T09:00/2024-06-07T17:00',
    'within the next week': '2024-05-15/2024-05-21', 'in the last week': '2024-05-09/2024-05-15', 'in the last week of june': '2024-06-24/2024-06-30',
    'in the next 3 weeks': '2024-05-15/2024-06-04', 'first weekend of june': '2024-06-01/2024-06-02', '10-2am': '2024-05-15T22:00/2024-05-16T02:00',
    '8-12am': '2024-05-15T20:00/2024-05-16T00:00', 'friday 8 to midnight': '2024-05-17T20:00/2024-05-18T00:00',
    'from 8 to 8': '2024-05-15T08:00/2024-05-15T20:00', '8pm - 8': '2024-05-15T20:00/2024-05-16T08:00',
    'saturday to saturday': '2024-05-18/2024-05-25', '9.30-11am': '2024-05-15T09:30/2024-05-15T11:00',
    '9.30 - 11am': '2024-05-15T09:30/2024-05-15T11:00', 'by friday': '2024-05-15/2024-05-17', 'by june': '2024-05-15/2024-06-01',
    'until june': '2024-05-15/2024-06-30', 'remainder of the week': '2024-05-15/2024-05-18', 'month-to-date': '2024-05-01/2024-05-15',
  },
  es: {
    'hoy a mañana': '2024-05-15/2024-05-16', 'hoy hasta las 18': '2024-05-15T10:00/2024-05-15T18:00',
    'viernes 9 a las 11': '2024-05-17T09:00/2024-05-17T11:00', 'de lunes a viernes de la próxima semana': '2024-05-20/2024-05-24',
    'en la última semana': '2024-05-09/2024-05-15', 'en la última semana de junio': '2024-06-24/2024-06-30',
  },
  it: {
    'oggi fino alle 18': '2024-05-15T10:00/2024-05-15T18:00', 'entro venerdì': '2024-05-15/2024-05-17', "nell'ultimo mese": '2024-04-16/2024-05-15',
  },
  pt: {
    'hoje até as 18h': '2024-05-15T10:00/2024-05-15T18:00', 'segunda a sexta da próxima semana': '2024-05-20/2024-05-24',
    'no último mês': '2024-04-16/2024-05-15',
  },
  fr: {
    "d'ici la semaine prochaine": '2024-05-15/2024-05-26', 'lundi au vendredi de la semaine prochaine': '2024-05-20/2024-05-24',
    'au cours de la dernière semaine': '2024-05-09/2024-05-15',
  },
  de: {
    'Mo - So nächste Woche': '2024-05-20/2024-05-26', '5. bis 10. nächsten Monat': '2024-06-05/2024-06-10', 'seit Okt 23': '2023-10-01/2024-05-15',
    '8 bis Mitternacht': '2024-05-15T20:00/2024-05-16T00:00', '10 bis 2 Uhr nachts': '2024-05-15T22:00/2024-05-16T02:00',
    'innerhalb der nächsten Woche': '2024-05-15/2024-05-21', 'bis einschließlich Freitag': '2024-05-15/2024-05-17',
  },
  nl: {
    'maandag tot vrijdag volgende week': '2024-05-20/2024-05-24', 'binnen de komende week': '2024-05-15/2024-05-21',
    'ma t.e.m. vr': '2024-05-20/2024-05-24',
  },
  tr: {
    'gelecek hafta pazartesiden cumaya': '2024-05-20/2024-05-24',
  },
};

const rows = (cases: Cases) =>
  Object.entries(cases).flatMap(([locale, list]) => Object.entries(list).map(([input, expected]) => [locale, input, expected] as const));

describe('everyday language', () => {
  it.each([...rows(DATES), ...rows(MORE_DATES)])('as a date in %s: "%s"', (locale, input, expected) => {
    expect(read(engine({ locale }), input)).toBe(expected);
  });

  it.each([...rows(RANGES), ...rows(MORE_RANGES)])('as a range in %s: "%s"', (locale, input, expected) => {
    expect(readRange(engine({ locale }), input)).toBe(expected);
  });
});

describe('limits', () => {
  it('that leave only one of the possible dates decide', () => {
    const dates = engine({ min: '2025-01-01', max: '2025-12-31' });
    expect(read(dates, 'may 17')).toBe('2025-05-17');
    expect(read(dates, 'december 1')).toBe('2025-12-01');
    expect(readRange(dates, 'q2')).toBe('2025-04-01/2025-06-30');
    expect(readRange(dates, 'may 17 - 19')).toBe('2025-05-17/2025-05-19');
    expect(read(engine({ max: '2022-12-31' }), 'may 17')).toBe('2022-05-17');
    // "Friday" and "tomorrow" are about now.
    expect([read(dates, 'friday'), read(dates, 'tomorrow'), readRange(dates, 'next week')]).toEqual(['too_early', 'too_early', 'too_early']);
  });

  it('on today cut off the part of a period that cannot be chosen', () => {
    expect(readRange(engine({ max: 'today' }), 'this week')).toBe('2024-05-12/2024-05-15');
    expect(readRange(engine({ min: 'today' }), 'this month')).toBe('2024-05-15/2024-05-31');
    // What someone spells out is not changed.
    expect(readRange(engine({ max: 'today' }), 'may 12 - may 18')).toBe('too_late');
    expect(readRange(engine({ max: 'today' }), 'next week')).toBe('too_late');
  });

  it('on today look for the last weekdays that are over', () => {
    for (const dates of [engine({ max: 'today' }), engine({ prefer: 'past' })]) {
      expect(readRange(dates, 'mon - fri')).toBe('2024-05-06/2024-05-10');
      expect(readRange(dates, 'mon 9am - fri 5pm')).toBe('2024-05-06T09:00/2024-05-10T17:00');
      expect(readRange(dates, 'mon - wed')).toBe('2024-05-13/2024-05-15');
      expect(readRange(dates, 'sat - sun')).toBe('2024-05-11/2024-05-12');
    }
  });

  it('do not hide that a range is no single date', () => {
    expect(read(engine({ max: 'today' }), 'mon - fri')).toBe('unexpected_range');
    expect(read(engine({ allowTime: false }), 'friday 9-5')).toBe('unexpected_range');
  });

  it('can be changed without starting over', () => {
    const dates = engine({ shortcuts: { launch: '2024-06-03' }, max: 'today' });
    const later = dates.with({ min: 'today', max: '2024-06-30' });
    expect([read(dates, 'launch'), read(later, 'launch'), read(later, 'yesterday'), read(dates, 'yesterday')]).toEqual([
      'too_late', '2024-06-03', 'too_early', '2024-05-14',
    ]);
    expect(() => dates.with({ min: 'whenever' })).toThrow(/^min: "whenever"/);
  });
});

describe('shortcuts', () => {
  it('that go around in circles are named once', () => {
    let word = '2024-05-17';
    const dates = engine({ shortcuts: { a: () => word } });
    word = 'a';
    expect(errorOf(() => dates.parse('tomorrow a')).message).toBe('The shortcut "a" stands for "a": The shortcut "a" refers to itself.');
  });
});

describe('languages with more than two plural forms', () => {
  it('take the forms in the order in which counting reaches them', () => {
    const pl = defineLocale({
      tag: 'pl',
      units: { day: ['dzień', 'dni'], week: ['tydzień', 'tygodnie', 'tygodni'] },
      words: { in: ['za'] },
      phrases: ['za {n} {tydzień|tygodnie|tygodni}', 'za {n} {dzień|dni}'],
    });
    const first = (input: string) => engine({ locale: pl }).suggest(input).slice(0, 2).map(({ text }) => text);
    expect(first('za 1 ')).toEqual(['za 1 tydzień', 'za 1 dzień']);
    expect(first('za 3 ')).toEqual(['za 3 tygodnie', 'za 3 dni']);
    expect(first('za 5 ')).toEqual(['za 5 tygodni', 'za 5 dni']);
    expect(first('za 22 ')).toEqual(['za 22 tygodnie', 'za 22 dni']);
    expect(first('za 3 tyg')).toEqual(['za 3 tygodnie']);
  });
});
