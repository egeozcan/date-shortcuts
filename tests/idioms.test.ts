import { describe, expect, it } from 'vitest';
import { engine, read, readRange } from './helpers';

/** Phrases in which one word decides about another. "Now" is Wednesday, May 15, 2024, 10:00. */
type Cases = Record<string, Record<string, string>>;

const DATES: Cases = {
  en: {
    '1.5 weeks': '2024-05-26', '1.3 weeks': 'invalid_date', 'may 20 week': '2024-05-19', '5/20 week': 'syntax', 'week of 20': '2024-05-19',
    '15 minutes before 9': '2024-05-15T08:45', 'an hour before 5': '2024-05-15T16:00', '2 hours before 17 may': '2024-05-16T22:00',
    '15 minutes before 9 tomorrow': '2024-05-16T08:45', 'tomorrow am': '2024-05-16T09:00', 'friday pm': '2024-05-17T15:00',
    '13 pm': 'invalid_time', 'q3 24': '2024-07-01', 'first monday after june 5': '2024-06-10', 'monday after next week': '2024-05-27',
    'ninety days': '2024-08-13', 'forty-five minutes ago': '2024-05-15T09:15', 'june tenth': '2024-06-10',
    'twenty-first of june': '2024-06-21', 'day two of june': '2024-06-02', 'at five thirty': '2024-05-15T17:30',
    'the month of june': '2024-06-01', 'last days': 'syntax', 'last day': 'syntax', 'today and tomorrow': 'unexpected_range',
    'the week before june 5': '2024-05-29', 'week after may 20': '2024-05-27', 'month before june': '2024-05-01',
    // After a period is after its end, and before it is before its start.
    'day after the weekend': '2024-05-20', 'day before the weekend': '2024-05-17', '3 days after next week': '2024-05-28',
    'day after june': '2024-07-01', '2 weeks after next week': '2024-06-02', '3 days from next week': '2024-05-22',
    'next week +1d': '2024-05-20',
  },
  de: {
    'neunzig Tage': '2024-08-13', 'fünf Uhr dreißig': '2024-05-15T05:30', 'Freitag in 8 Tagen': '2024-05-24', 'in 8 Tagen': '2024-05-23',
    'Monat Juni': '2024-06-01', heuer: '2024-01-01', 'die letzten Tage': 'syntax', '17–05–2024': '2024-05-17',
    '2 Tage nach dem Wochenende': '2024-05-21',
  },
  es: {
    'a las ocho horas': '2024-05-15T08:00', 'tres horas': '2024-05-15T13:00', 'a las cinco y diez': '2024-05-15T05:10',
    'mes de junio': '2024-06-01', 'últimos días': 'syntax',
  },
  fr: {
    'demain à sept': '2024-05-16T07:00', 'sept jours': '2024-05-22', 'huit heures vingt': '2024-05-15T08:20',
    'au mois de juin': '2024-06-01', 'premier lundi du mois de juin': '2024-06-03', 'après–midi': '2024-05-15T15:00',
    'ces derniers jours': 'syntax',
  },
  it: { 'entro le 17': '2024-05-15T17:00', 'le cinque e dieci': '2024-05-15T05:10', 'nel mese di giugno': '2024-06-01' },
  nl: { 'maand juni': '2024-06-01' },
  pt: {
    'às dez': '2024-05-15T10:00', 'às três e dez': '2024-05-15T03:10', 'amanhã às dez': '2024-05-16T10:00', dez: '2024-12-01',
    'dez de dezembro': '2024-12-10', 'dia dez': '2024-06-10', 'dia dez de junho': '2024-06-10', 'às vinte horas': '2024-05-15T20:00',
    'em meados de junho': '2024-06-15', 'sexta–feira': '2024-05-17',
  },
  tr: {
    "5'i 10 geçe": '2024-05-15T05:10', "yarın 5'i 10 geçe": '2024-05-16T05:10', "5'e 10 kala": '2024-05-15T04:50',
    "5'e çeyrek var": '2024-05-15T04:45', "8'i çeyrek geçiyor": '2024-05-15T08:15', "12'yi 5 geçe": '2024-05-15T12:05',
    'saat beşte': '2024-05-15T05:00',
  },
};

const RANGES: Cases = {
  en: {
    '1-2 weeks': '2024-05-22/2024-05-29', 'two to three weeks': '2024-05-29/2024-06-05', 'this and next week': '2024-05-12/2024-05-25',
    'last and this week': '2024-05-05/2024-05-18', 'sat and sun': '2024-05-18/2024-05-19', 'may 17 and 18': '2024-05-17/2024-05-18',
    'mon and wed': 'syntax', 'today and tomorrow': '2024-05-15/2024-05-16', 'june and july': '2024-06-01/2024-07-31',
    'monday to next monday': '2024-05-20/2024-05-27', '5/1/2024 - friday': '2024-05-01/2024-05-17',
    'last month to friday': '2024-04-01/2024-05-17', 'the week before june 5': '2024-05-29/2024-06-04',
    'week after may 20': '2024-05-21/2024-05-27', 'month before june': '2024-05-01/2024-05-31', 'week after june': '2024-07-01/2024-07-07',
    'year before 2024': '2023-01-01/2023-12-31', 'rest of this week': '2024-05-15/2024-05-18', 'may 17–19': '2024-05-17/2024-05-19',
    // Two numbers after a weekday are hours if they can be, and the weekday does not say more about them.
    'mon 9-10': '2024-05-20T09:00/2024-05-20T10:00', 'mon 10 to 11': '2024-05-20T10:00/2024-05-20T11:00',
    'fri 6-8': '2024-05-17T18:00/2024-05-17T20:00', 'fri 17-19': '2024-05-17/2024-05-19', 'mon 20 - fri 24': '2024-05-20/2024-05-24',
    'nine to five': '2024-05-15T09:00/2024-05-15T17:00', 'monday from nine to five': '2024-05-20T09:00/2024-05-20T17:00',
  },
  'en-GB': { 'fri 17-19': '2024-05-17T17:00/2024-05-17T19:00', 'mon 20-22 may': '2024-05-20/2024-05-22' },
  de: {
    'Fr 17-19': '2024-05-17T17:00/2024-05-17T19:00', 'Fr 17.-19.': '2024-05-17/2024-05-19', 'Sa und So': '2024-05-18/2024-05-19',
    'diese und nächste Woche': '2024-05-13/2024-05-26', 'morgen von neun bis elf Uhr': '2024-05-16T09:00/2024-05-16T11:00',
    'von eins bis drei': '2024-05-15T01:00/2024-05-15T03:00', 'Woche vom 20.': '2024-05-20/2024-05-26',
    'seit 24 Stunden': '2024-05-14T10:00/2024-05-15T10:00', 'Woche vor dem 5. Juni': '2024-05-29/2024-06-04',
  },
  es: {
    'viernes 17 a 19': '2024-05-17T17:00/2024-05-17T19:00', 'viernes 17 al 19': '2024-05-17/2024-05-19',
    'de las ocho horas a las diez horas': '2024-05-15T08:00/2024-05-15T10:00', 'ahora hasta las 17h': '2024-05-15T10:00/2024-05-15T17:00',
    'semana del 20': '2024-05-20/2024-05-26', 'semana del 20 al 24 de mayo': '2024-05-20/2024-05-24',
    'entre las cinco y diez': '2024-05-15T05:00/2024-05-15T10:00', 'semana 20': '2024-05-13/2024-05-19',
  },
  fr: {
    'vendredi 17 au 19': '2024-05-17/2024-05-19', 'semaine du 20': '2024-05-20/2024-05-26',
    'depuis 24 heures': '2024-05-14T10:00/2024-05-15T10:00', 'depuis 12 heures': '2024-05-14T22:00/2024-05-15T10:00',
    'depuis 9 heures': '2024-05-15T09:00/2024-05-15T10:00', 'depuis 2h': '2024-05-15T08:00/2024-05-15T10:00',
    'de juin à sept': '2024-06-01/2024-09-30', 'jeudi de neuf à onze': '2024-05-16T09:00/2024-05-16T11:00',
  },
  it: {
    'ore 9-11': '2024-05-15T09:00/2024-05-15T11:00', 'dalle ore 9-11': '2024-05-15T09:00/2024-05-15T11:00',
    "domani dalle 9 all'una": '2024-05-16T09:00/2024-05-16T13:00', 'settimana del 20': '2024-05-20/2024-05-26',
    'le prossime 2 settimane': '2024-05-15/2024-05-28', 'venerdì 17 al 19': '2024-05-17/2024-05-19',
  },
  nl: {
    'morgen van negen tot elf uur': '2024-05-16T09:00/2024-05-16T11:00', 'sinds 24 uur': '2024-05-14T10:00/2024-05-15T10:00',
    'week van 20': '2024-05-20/2024-05-26', 'za en zo': '2024-05-18/2024-05-19',
  },
  pt: {
    'das oito às dez': '2024-05-15T08:00/2024-05-15T10:00', 'sexta das oito às dez': '2024-05-17T08:00/2024-05-17T10:00',
    'agora até as 17h': '2024-05-15T10:00/2024-05-15T17:00', 'semana de 20': '2024-05-19/2024-05-25',
    'segunda a sexta': '2024-05-20/2024-05-24', 'fim-de-semana': '2024-05-18/2024-05-19',
  },
  tr: {
    'saat 9-11 arası': '2024-05-15T09:00/2024-05-15T11:00', '20 mayıs haftası': '2024-05-20/2024-05-26',
    'cumartesi ve pazar': '2024-05-18/2024-05-19',
  },
};

const rows = (cases: Cases) => Object.entries(cases).flatMap(([locale, list]) => Object.entries(list).map(([input, iso]) => [locale, input, iso] as const));

describe('idioms', () => {
  it.each(rows(DATES))('as a date in %s: "%s"', (locale, input, expected) => {
    expect(read(engine({ locale }), input)).toBe(expected);
  });

  it.each(rows(RANGES))('as a range in %s: "%s"', (locale, input, expected) => {
    expect(readRange(engine({ locale }), input)).toBe(expected);
  });
});

describe('a limit', () => {
  it('on today decides about the direction of open dates', () => {
    const past = engine({ max: 'today' });
    expect(read(past, 'march')).toBe('2024-03-01');
    expect(read(past, 'friday')).toBe('2024-05-10');
    expect(readRange(past, 'july')).toBe('2023-07-01/2023-07-31');
    expect(read(past, 'tomorrow')).toBe('too_late');
    expect(read(past, 'july 4 2024')).toBe('too_late');
    expect(read(engine({ min: 'today', prefer: 'past' }), 'march')).toBe('2025-03-01');
  });

  it('on another day does not', () => {
    expect(read(engine({ max: '2024-06-01' }), 'july 4')).toBe('too_late');
    expect(read(engine({ max: 'today', prefer: 'current' }), 'july 4')).toBe('too_late');
  });
});
