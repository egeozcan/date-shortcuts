import { describe, expect, it } from 'vitest';
import { engine, read, readRange } from './helpers';

/** "Now" is Wednesday, May 15, 2024, 10:00. */
const RANGES: Record<string, Record<string, string>> = {
  en: {
    // Both edges are about the same period, unless there is only one of them that can be.
    'start of year to end of month': '2024-01-01/2024-05-31', 'start of month to end of week': '2024-05-01/2024-05-18', 'last month to end of month': '2024-04-01/2024-05-31',
    'last week to end of week': '2024-05-05/2024-05-18', '2023-05-03 to end of month': '2023-05-03/2023-05-31', 'june 3 to end of month': '2024-06-03/2024-06-30',
    // Calendar periods are over, unlike the last 30 days.
    'last 3 calendar months': '2024-02-01/2024-04-30', 'last 2 full weeks': '2024-04-28/2024-05-11', 'next 2 full months': '2024-06-01/2024-07-31', 'last full month': '2024-04-01/2024-04-30',
    'all of may': '2024-05-01/2024-05-31', 'whole week': '2024-05-12/2024-05-18', 'entire month': '2024-05-01/2024-05-31', 'the whole month of june': '2024-06-01/2024-06-30', 'whole year 2025': '2025-01-01/2025-12-31',
    'last quarter to today': '2024-01-01/2024-05-15', 'last 2 weeks': '2024-05-02/2024-05-15',
    // An amount is as long as it says.
    '7 days': '2024-05-15/2024-05-21', '30d': '2024-05-15/2024-06-13', '2 weeks': '2024-05-15/2024-05-28', '24 hours': '2024-05-15T10:00/2024-05-16T10:00', '+7d': '2024-05-22/2024-05-22',
    'in 7 days': '2024-05-22/2024-05-22', '7 days ago': '2024-05-08/2024-05-08', 'for the next 3 days': '2024-05-15/2024-05-17', 'for june': '2024-06-01/2024-06-30',
    'no later than next week': '2024-05-15/2024-05-25', 'by next week': '2024-05-15/2024-05-19', 'friday at the latest': '2024-05-15/2024-05-17',
  },
  de: {
    'die letzten 3 Kalendermonate': '2024-02-01/2024-04-30', 'die ganze Woche': '2024-05-13/2024-05-19', 'die ganze nächste Woche': '2024-05-20/2024-05-26', 'der ganze Juni': '2024-06-01/2024-06-30',
    'morgen und übermorgen': '2024-05-16/2024-05-17', 'morgen und Freitag': '2024-05-16/2024-05-17', 'heute und morgen': '2024-05-15/2024-05-16', 'die letzten beiden Wochen': '2024-05-02/2024-05-15',
    'spätestens nächste Woche': '2024-05-15/2024-05-26', 'spätestens nächsten Monat': '2024-05-15/2024-06-30', 'spätestens im Juni': '2024-05-15/2024-06-30', 'spätestens Freitag': '2024-05-15/2024-05-17',
    'spätestens um 17 Uhr': '2024-05-15T10:00/2024-05-15T17:00', '7 Tage': '2024-05-15/2024-05-21',
  },
  es: {
    'toda la semana': '2024-05-13/2024-05-19', 'toda la semana que viene': '2024-05-20/2024-05-26', 'todo el mes pasado': '2024-04-01/2024-04-30', 'mañana y pasado mañana': '2024-05-16/2024-05-17',
    'viernes después de las 5': 'syntax', 'viernes antes de las 5': 'syntax', 'el lunes antes de las 10': 'syntax', 'a más tardar el viernes': '2024-05-15/2024-05-17', 'las 2 próximas semanas': '2024-05-15/2024-05-28',
  },
  fr: {
    'toute la semaine prochaine': '2024-05-20/2024-05-26', "toute l'année": '2024-01-01/2024-12-31', "toute l'année dernière": '2023-01-01/2023-12-31', 'tout le mois de juin': '2024-06-01/2024-06-30',
    'demain et après-demain': '2024-05-16/2024-05-17', 'pour 17h': '2024-05-15T17:00/2024-05-15T17:00', 'pour 3 jours': '2024-05-15/2024-05-17', 'au plus tard vendredi': '2024-05-15/2024-05-17', '15 mar': '2025-03-15/2025-03-15', '15 jun': '2024-06-15/2024-06-15',
  },
  it: {
    'tutta la settimana prossima': '2024-05-20/2024-05-26', 'venerdì dopo le 17': 'syntax', 'lunedì dopo le 9': 'syntax', 'le prossime 2 settimane': '2024-05-15/2024-05-28', 'entro il primo trimestre': '2024-05-15/2025-03-31',
    'lunedì che viene': '2024-05-20/2024-05-20',
  },
  nl: {
    'de hele volgende week': '2024-05-20/2024-05-26', 'morgen en overmorgen': '2024-05-16/2024-05-17', 'voor 17 uur': 'syntax', 'morgen voor 9 uur': 'syntax', 'voor 2 dagen': '2024-05-15/2024-05-16',
    'morgen 15 uur voor 1 uur': '2024-05-16T15:00/2024-05-16T16:00', 'uiterlijk volgende week': '2024-05-15/2024-05-26',
  },
  pt: { 'a semana toda': '2024-05-12/2024-05-18', 'toda a semana que vem': '2024-05-19/2024-05-25', 'o mês todo': '2024-05-01/2024-05-31', 'antes das 18h': 'syntax', 'hoje antes das 18h': 'syntax' },
  tr: { 'bütün hafta': '2024-05-13/2024-05-19', 'tüm gelecek hafta': '2024-05-20/2024-05-26', 'en geç cuma': '2024-05-15/2024-05-17', '1-5 haziran tarihleri arasında': '2024-06-01/2024-06-05' },
};

const DATES: Record<string, Record<string, string>> = {
  en: {
    // A comma lists two days, unless the second number can be this year.
    'june 15, 22': 'syntax', 'may 17, 18': 'syntax', 'june 3, 24': '2024-06-03', 'june 3, 2025': '2025-06-03', 'june 3, 10am': '2024-06-03T10:00', 'june 3, 85': '1985-06-03',
    '7 days': '2024-05-22', '2024-05-16 10:00:00+02': '2024-05-16T08:00', '2024-05-16 10:00:00+00:00': '2024-05-16T10:00', '2024-05-16 10:00-12:00': 'unexpected_range',
  },
  de: { 'morgen und übermorgen': 'unexpected_range', 'spätestens nächste Woche': '2024-05-26' }, es: { '17 hrs': '2024-05-15T17:00', 'viernes a medio día': '2024-05-17T12:00' }, it: { 'entro il primo trimestre': '2025-03-31' },
  nl: { '3 dagen voor maandag': '2024-05-17' }, pt: { 'há 18h': '2024-05-14T16:00', '3 dias antes': '2024-05-12' },
};

const rows = (cases: Record<string, Record<string, string>>) => Object.entries(cases).flatMap(([locale, list]) => Object.entries(list).map(([input, expected]) => [locale, input, expected] as const));

describe('whole periods and amounts', () => {
  it.each(rows(RANGES))('as a range in %s: "%s"', (locale, input, expected) => expect(readRange(engine({ locale }), input)).toBe(expected));
  it.each(rows(DATES))('as a date in %s: "%s"', (locale, input, expected) => expect(read(engine({ locale }), input)).toBe(expected));

  it('looks back in a form about the past', () => {
    const dates = engine({ prefer: 'past' });
    expect(readRange(dates, '7 days')).toBe('2024-05-09/2024-05-15');
    expect(read(dates, 'june 3, 10')).toBe('2010-06-03');
  });
});

describe('what comes next', () => {
  const list = (locale: string, mode: 'date' | 'range', typed: string) => {
    const dates = engine({ locale });
    return (mode === 'date' ? dates.suggest(typed) : dates.suggestRange(typed)).map(({ text }) => text);
  };

  it.each([
    ['pt', 'date', 'no mês p', 'no mês passado'], ['pt', 'date', 'na semana p', 'na semana passada'], ['pt', 'date', 'no ano passad', 'no ano passado'], ['es', 'date', 'en el mes pas', 'en el mes pasado'],
    ['es', 'range', 'en el año p', 'en el año pasado'], ['fr', 'date', 'la semaine pa', 'la semaine passée'], ['it', 'date', 'fine setti', 'fine settimana'], ['tr', 'date', '3 gün iç', '3 gün içinde'],
    ['de', 'date', 'im letzten Mon', 'im letzten Monat'], ['de', 'date', 'vor z', 'vor zwei Tagen'], ['es', 'date', 'hace d', 'hace dos días'],
    ['de', 'range', 'morgen u', 'morgen und übermorgen'], ['nl', 'range', 'morgen e', 'morgen en overmorgen'], ['es', 'range', 'mañana y ', 'mañana y pasado mañana'], ['en', 'range', 'today a', 'today and tomorrow'],
    ['en', 'range', 'friday and ', 'friday and Saturday'], ['en', 'range', 'monday morning at ', 'monday morning at 9am'], ['en', 'date', '15-jun-202', '15-jun-2024'], ['en', 'date', '06/202', '06/2024'], ['en', 'range', '2023 - 202', '2023 - 2024'],
    ['en', 'date', 'the 15t', 'the 15th'], ['en', 'date', 'week of mo', 'week of monday'], ['en', 'date', 'tomorrow eo', 'tomorrow eod'], ['en', 'range', 'last tw', 'last two days'], ['en', 'range', 'next fo', 'next four days'],
    ['en', 'date', 'end of thi', 'end of this week'], ['en', 'date', 'second tu', 'second tuesday of next month'],
  ] as const)('in %s begins with the likely one: %s "%s"', (locale, mode, typed, first) => expect(list(locale, mode, typed)[0]).toBe(first));

  it('has the last and the next ones for an amount', () => {
    expect(list('en', 'range', '30 d').slice(0, 2)).toEqual(['30 days', 'last 30 days']);
    expect(list('es', 'range', '7 d').slice(0, 2)).toEqual(['7 días', 'últimos 7 días']);
    expect(list('en', 'range', '3 we')[0]).toBe('3 weeks');
    expect(list('pt', 'range', 'sexta-')[0]).toBe('sexta-feira');
  });

  it('has nothing that says no more than a part of it', () => {
    expect(list('en', 'range', 'may 15 l').join()).not.toContain('latest');
    expect(list('it', 'range', 'fino ad').join()).not.toMatch(/\bad [^ao]/);
    expect(list('de', 'range', 'morgen und ü')).toEqual(['morgen und übermorgen']);
  });
});
