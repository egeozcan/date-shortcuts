import { describe, expect, it } from 'vitest';
import { defineLocale } from '../src/index';
import { engine, read, readRange } from './helpers';

/** Phrases of invitations and plans. "Now" is Wednesday, May 15, 2024, 10:00. */
type Cases = Record<string, Record<string, string>>;

const DATES: Cases = {
  en: {
    'last friday of 2024': '2024-12-27', 'last friday 2024': '2024-12-27', 'first friday of 2024': '2024-01-05', 'friday at 2030': '2024-05-17T20:30',
    'last friday before june 1': '2024-05-31', 'quarter start 17:00': '2024-04-01T17:00', 'all day friday': '2024-05-17', 'month-end': '2024-05-31', 'year-end': '2024-12-31',
    'end of today': '2024-05-15T23:59', 'fri 5': '2024-05-17T17:00', 'last full month': '2024-04-01',
    // Nobody knows how many weeks these are, and hours of several days are not one range.
    'next weeks': 'syntax', 'mon-fri 9-5': 'syntax',
  },
  // "may 24" is a day, although months are written after days.
  'en-GB': { 'may 24': '2024-05-24', 'dec 25': '2024-12-25', '24 may': '2024-05-24', 'may 2025': '2025-05-01' },
  de: { 'KW. 22': '2024-05-27', 'in einer halben Stunde': '2024-05-15T10:30', 'die nächsten Wochen': 'syntax' },
  es: { '1.º de junio': '2024-06-01', '3.er trimestre': '2024-07-01', 'a finales de mes': '2024-05-31', 'a comienzos de junio': '2024-06-01' },
  fr: { 'dans les 24h': '2024-05-16T10:00', "d'ici 2h": '2024-05-15T12:00', "d'ici 17h": '2024-05-15T17:00' },
  it: {
    'una settimana prima': '2024-05-08', 'alla fine del mese': '2024-05-31', 'h 14': '2024-05-15T14:00', 'entro le 24 ore': '2024-05-16T10:00', 'entro le 17': '2024-05-15T17:00',
    'entro le 17h': '2024-05-15T17:00',
  },
  nl: { 'aan het eind van de maand': '2024-05-31', gisterenavond: '2024-05-14T18:00', morgennamiddag: '2024-05-16T15:00', 'verleden week': '2024-05-06' },
  pt: { '6.ª feira': '2024-05-17', '1.º de junho': '2024-06-01', 'às cinco menos um quarto': '2024-05-15T04:45', 'às cinco e um quarto': '2024-05-15T05:15' },
  tr: { "cuma günü saat 5'te": '2024-05-17T05:00', 'haftaya bugün': '2024-05-22', seneye: '2025-01-01', 'ay başı 17:00': '2024-05-01T17:00', 'bu akşama kadar': '2024-05-15T18:00' },
};

const RANGES: Cases = {
  en: {
    // A start and a length.
    'june 3 for 2 weeks': '2024-06-03/2024-06-16', 'for 2 weeks from june 3': '2024-06-03/2024-06-16', 'tomorrow 3pm for 1 hour': '2024-05-16T15:00/2024-05-16T16:00',
    '1 hour starting tomorrow 3pm': '2024-05-16T15:00/2024-05-16T16:00', 'now for 2 hours': '2024-05-15T10:00/2024-05-15T12:00',
    'tomorrow 11pm for 3 hours': '2024-05-16T23:00/2024-05-17T02:00', 'week beginning june 3': '2024-06-03/2024-06-09', 'for 3 days': 'syntax',
    // The time at the end belongs to the last day.
    '3 to 7 june at noon': '2024-06-03/2024-06-07T12:00', '3rd to 7th june at 12': '2024-06-03/2024-06-07T12:00',
    '20 to 24 of this month at 6pm': '2024-05-20/2024-05-24T18:00', '9-5 june 3': '2024-06-03T09:00/2024-06-03T17:00',
    'may last 3 days': '2024-05-29/2024-05-31', 'may last week': '2024-05-25/2024-05-31', 'q1 and q2': '2024-01-01/2024-06-30',
    'month to date': '2024-05-01/2024-05-15', 'first week of the year': '2024-01-01/2024-01-07', 'monday to friday from 9 to 17': 'syntax',
    // Numbers after a single day are hours, wherever the day is.
    'last day of may 9-17': '2024-05-31T09:00/2024-05-31T17:00', 'first day of next month 9-17': '2024-06-01T09:00/2024-06-01T17:00',
    '9 to 5 in 3 days': '2024-05-18T09:00/2024-05-18T17:00', 'first monday in june 10-12': '2024-06-03T10:00/2024-06-03T12:00',
    'june 9-17': '2024-06-09/2024-06-17', 'next month 9-17': '2024-06-09/2024-06-17', 'saturday and 9-17': 'weekday_mismatch',
  },
  'en-GB': { 'between may 20 and may 24': '2024-05-20/2024-05-24', 'june 24-28': '2024-06-24/2024-06-28' },
  de: {
    'vom 3 bis 7 Juni um 12 Uhr': '2024-06-03/2024-06-07T12:00', 'ab dem 1. Juni bis zum 15. Juni': '2024-06-01/2024-06-15',
    'Mai letzte zwei Wochen': '2024-05-18/2024-05-31',
  },
  es: {
    'del 3 al 7 de junio a las 12': '2024-06-03/2024-06-07T12:00', 'del 20 al 24 de mayo de 2025 a las 18': '2025-05-20/2025-05-24T18:00',
    'del 3 al 7 del próximo mes a las 12': '2024-06-03/2024-06-07T12:00', 'viernes de las 9 a las 17': '2024-05-17T09:00/2024-05-17T17:00',
    'la primera mitad del año': '2024-01-01/2024-06-30', 'de hoy a finales de mes': '2024-05-15/2024-05-31',
    'primer día del próximo mes 9-17': '2024-06-01T09:00/2024-06-01T17:00', 'del 20 al 24 de este mes a las 18': '2024-05-20/2024-05-24T18:00',
    'mayo últimos 3 días': '2024-05-29/2024-05-31', 'del 20 de mayo a finales de junio': '2024-05-20/2024-06-30', 'de lunes a viernes de 9 a 17': 'syntax',
  },
  fr: {
    'du 3 au 7 juin à 12h': '2024-06-03/2024-06-07T12:00', 'dans les 24h': '2024-05-15T10:00/2024-05-16T10:00',
    "d'ici 24h": '2024-05-15T10:00/2024-05-16T10:00', "d'ici 17h": '2024-05-15T10:00/2024-05-15T17:00', 'au cours des 7 derniers jours': '2024-05-09/2024-05-15',
  },
  it: {
    'dal 3 al 7 giugno alle 12': '2024-06-03/2024-06-07T12:00', "la prima metà dell'anno": '2024-01-01/2024-06-30',
    'entro le 24 ore': '2024-05-15T10:00/2024-05-16T10:00', 'entro le 17h': '2024-05-15T10:00/2024-05-15T17:00',
  },
  nl: { 'van 3 tot 7 juni om 12 uur': '2024-06-03/2024-06-07T12:00' },
  pt: { 'de 3 a 7 de junho de 2025 às 12h': '2025-06-03/2025-06-07T12:00', 'de segunda a sexta das 9 às 17': 'syntax' },
  tr: {
    'cuma günü 9-17 arası': '2024-05-17T09:00/2024-05-17T17:00', 'ayın son 3 günü': '2024-05-29/2024-05-31', 'yılın son 2 ayı': '2024-11-01/2024-12-31',
    'haziran başından temmuz sonuna kadar': '2024-06-01/2024-07-31', 'yılın başından beri': '2024-01-01/2024-05-15',
    'yılın son çeyreği': '2024-10-01/2024-12-31', 'yılın ilk üç ayı': '2024-01-01/2024-03-31', 'önümüzdeki 3 gün içinde': '2024-05-15/2024-05-17',
  },
};

const rows = (cases: Cases) => Object.entries(cases).flatMap(([locale, list]) => Object.entries(list).map(([input, expected]) => [locale, input, expected] as const));

describe('the language of invitations', () => {
  it.each(rows(DATES))('has dates in %s: "%s"', (locale, input, expected) => {
    expect(read(engine({ locale }), input)).toBe(expected);
  });

  it.each(rows(RANGES))('has ranges in %s: "%s"', (locale, input, expected) => {
    expect(readRange(engine({ locale }), input)).toBe(expected);
  });

  it('ends a period of months at the limit', () => {
    expect(readRange(engine({ max: 'today' }), 'jan - may')).toBe('2024-01-01/2024-05-15');
  });

  it('can count a single unit back', () => {
    const cs = defineLocale({ tag: 'cs', units: { week: ['týden', 'týdnem'] }, words: { ago: ['před'], in: ['za'] } });
    expect([read(engine({ locale: cs }), 'před týdnem'), read(engine({ locale: cs }), 'za týden')]).toEqual(['2024-05-08', '2024-05-22']);
  });
});
