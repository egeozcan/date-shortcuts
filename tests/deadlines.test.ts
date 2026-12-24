import { describe, expect, it } from 'vitest';
import { createDateShortcuts, defineLocale } from '../src/index';
import { engine, read, readRange } from './helpers';

/** What each text means as a date and as a range. "Now" is Wednesday, May 15, 2024, 10:00. */
type Both = Record<string, Record<string, readonly [date: string, range: string]>>;

const rows = (cases: Both) => Object.entries(cases).flatMap(([locale, list]) => Object.entries(list).map(([input, expected]) => [locale, input, ...expected] as const));

/** Something is due before a period is over, and not one unit from today. */
const WITHIN: Both = {
  en: {
    'within the week': ['2024-05-18', '2024-05-15/2024-05-18'], 'within this month': ['2024-05-31', '2024-05-15/2024-05-31'], 'by this week': ['2024-05-18', '2024-05-15/2024-05-18'],
    'within a week': ['2024-05-22', '2024-05-15/2024-05-22'], 'by next week': ['2024-05-19', '2024-05-15/2024-05-19'], 'this week': ['2024-05-12', '2024-05-12/2024-05-18'],
    'within the hour': ['2024-05-15T11:00', '2024-05-15T10:00/2024-05-15T11:00'],
  },
  de: { 'innerhalb der Woche': ['2024-05-19', '2024-05-15/2024-05-19'], 'innerhalb einer Woche': ['2024-05-22', '2024-05-15/2024-05-22'], 'spätestens diese Woche': ['2024-05-19', '2024-05-15/2024-05-19'] },
  es: { 'dentro del mes': ['2024-05-31', '2024-05-15/2024-05-31'], 'dentro de un mes': ['2024-06-15', '2024-06-15/2024-06-15'], 'de aquí al viernes': ['unexpected_range', '2024-05-15/2024-05-17'] },
  fr: {
    'dans la semaine': ['2024-05-19', '2024-05-15/2024-05-19'], 'dans une semaine': ['2024-05-22', '2024-05-22/2024-05-22'], 'dans la semaine prochaine': ['2024-05-20', '2024-05-20/2024-05-26'],
    'dans le mois de juin': ['2024-06-01', '2024-06-01/2024-06-30'], 'dans la matinée': ['2024-05-15T09:00', '2024-05-15T09:00/2024-05-15T09:00'],
  },
  it: {
    "entro l'anno": ['2024-12-31', '2024-05-15/2024-12-31'], 'entro il mese': ['2024-05-31', '2024-05-15/2024-05-31'], 'entro un mese': ['2024-06-15', '2024-05-15/2024-06-15'],
    'entro il mese prossimo': ['2024-06-30', '2024-05-15/2024-06-30'], 'entro il mese di giugno': ['2024-06-30', '2024-05-15/2024-06-30'],
  },
  nl: { 'binnen de week': ['2024-05-19', '2024-05-15/2024-05-19'], 'binnen een week': ['2024-05-22', '2024-05-15/2024-05-22'] },
  pt: { 'dentro do mês': ['2024-05-31', '2024-05-15/2024-05-31'], 'dentro de 2 dias': ['2024-05-17', '2024-05-17/2024-05-17'] },
  tr: {
    'yıl içinde': ['2024-12-31', '2024-05-15/2024-12-31'], 'bu hafta içinde': ['2024-05-19', '2024-05-15/2024-05-19'], 'bir hafta içinde': ['2024-05-22', '2024-05-15/2024-05-22'],
    '2 yıl içinde': ['2026-05-15', '2024-05-15/2026-05-15'], 'gelecek ay içinde': ['2024-06-01', '2024-06-01/2024-06-30'],
  },
};

/** Hours and days that differ in a word, an ending or an accent. */
const HOURS: Both = {
  es: {
    'la 1': ['2024-05-15T01:00', '2024-05-15T01:00/2024-05-15T01:00'], 'el 1': ['2024-06-01', '2024-06-01/2024-06-01'], 'la 1:30': ['2024-05-15T01:30', '2024-05-15T01:30/2024-05-15T01:30'],
    'hasta la una': ['unexpected_range', '2024-05-15T10:00/2024-05-15T13:00'], 'la 1ª semana de junio': ['unexpected_range', '2024-06-01/2024-06-07'],
    'lunes al 24': ['unexpected_range', '2024-05-20/2024-05-24'], 'de hoy al 20': ['unexpected_range', '2024-05-15/2024-05-20'],
  },
  fr: { 'du lundi au 24': ['unexpected_range', '2024-05-20/2024-05-24'], '3h moins 10': ['2024-05-15T02:50', '2024-05-15T02:50/2024-05-15T02:50'] },
  it: { "fino all'una": ['unexpected_range', '2024-05-15T10:00/2024-05-15T13:00'] },
  pt: {
    'à 1h30': ['2024-05-15T01:30', '2024-05-15T01:30/2024-05-15T01:30'], 'das 11 à 1': ['unexpected_range', '2024-05-15T11:00/2024-05-15T13:00'], 'domingo a uma hora': ['2024-05-19T01:00', '2024-05-19T01:00/2024-05-19T01:00'],
    'segunda à noite': ['2024-05-20T20:00', '2024-05-20T20:00/2024-05-20T20:00'], 'hoje a 20': ['unexpected_range', '2024-05-15/2024-05-20'],
  },
  // The day of the month has another ending than the hour.
  tr: {
    "5'e kadar": ['2024-05-15T05:00', '2024-05-15T10:00/2024-05-15T17:00'], 'beşe kadar': ['2024-05-15T05:00', '2024-05-15T10:00/2024-05-15T17:00'], "cuma 5'e kadar": ['2024-05-17T05:00', '2024-05-15T10:00/2024-05-17T05:00'],
    "5'ine kadar": ['2024-06-05', '2024-05-15/2024-06-05'], "28'e kadar": ['2024-05-28', '2024-05-15/2024-05-28'], "3 haziran'a kadar": ['2024-06-03', '2024-05-15/2024-06-03'],
  },
};

const PERIODS: Both = {
  en: {
    // The days that are named, and not the week that they are in.
    'week of may 21 to 24': ['unexpected_range', '2024-05-21/2024-05-24'], 'week of 20-24 may': ['unexpected_range', '2024-05-20/2024-05-24'], 'week of may 20': ['2024-05-19', '2024-05-19/2024-05-25'],
    'week of june 3 to week of june 17': ['unexpected_range', '2024-06-02/2024-06-22'], 'H1 to H2 2025': ['unexpected_range', '2025-01-01/2025-12-31'], 'h2 2024 to march 2025': ['unexpected_range', '2024-07-01/2025-03-31'],
    'last 3 days to friday': ['syntax', 'syntax'],
    // Nobody knows how many these are, and neither is this a range that begins on the third.
    'in the last days': ['syntax', 'syntax'], 'past weeks': ['syntax', 'syntax'], 'third to last friday of june': ['syntax', 'syntax'], 'week on friday': ['syntax', 'syntax'],
    'over the weekend': ['2024-05-18', '2024-05-18/2024-05-19'], 'in 30 hours to 9am': ['unexpected_range', '2024-05-16T16:00/2024-05-17T09:00'],
    'mon - 15': ['unexpected_range', '2024-05-13/2024-05-15'],
  },
  de: { 'Woche vom 21. bis 24. Mai': ['unexpected_range', '2024-05-21/2024-05-24'], 'Woche 21 bis 24': ['unexpected_range', '2024-05-20/2024-06-16'], 'zehn vor halb acht': ['2024-05-15T07:20', '2024-05-15T07:20/2024-05-15T07:20'] },
  es: { 'semana del 21 al 24 de mayo': ['unexpected_range', '2024-05-21/2024-05-24'], 'el día siguiente': ['2024-05-16', '2024-05-16/2024-05-16'] },
  // "S1" is the first half of the year, and "S3" a week.
  fr: {
    'S1 2024': ['unexpected_range', '2024-01-01/2024-06-30'], 'S1 à S2 2025': ['unexpected_range', '2025-01-01/2025-12-31'], S3: ['2025-01-13', '2025-01-13/2025-01-19'], 'S01 2024': ['2024-01-01', '2024-01-01/2024-01-07'],
    'semaine du 21 au 24 mai': ['unexpected_range', '2024-05-21/2024-05-24'],
  },
  it: { 'settimana dal 20 al 24 maggio': ['unexpected_range', '2024-05-20/2024-05-24'], 'la settimana seguente': ['2024-05-20', '2024-05-20/2024-05-26'] },
  nl: { 'H1 2024': ['unexpected_range', '2024-01-01/2024-06-30'], 'vrijdag jl.': ['2024-05-10', '2024-05-10/2024-05-10'] },
  pt: { 'semana retrasada': ['2024-04-28', '2024-04-28/2024-05-04'], 'no dia seguinte': ['2024-05-16', '2024-05-16/2024-05-16'], 'logo à noite': ['2024-05-15T20:00', '2024-05-15T20:00/2024-05-15T20:00'] },
};

/** The two halves of a range, where one of them says something about the other. */
const HALVES: Both = {
  en: {
    '10pm - 6am friday': ['unexpected_range', '2024-05-17T22:00/2024-05-18T06:00'], '10pm friday - 6am': ['unexpected_range', '2024-05-17T22:00/2024-05-18T06:00'],
    '5pm - 9am friday': ['unexpected_range', '2024-05-16T17:00/2024-05-17T09:00'], '10pm - 6am tomorrow': ['unexpected_range', '2024-05-16T22:00/2024-05-17T06:00'],
    'monday - may 17': ['unexpected_range', '2024-05-13/2024-05-17'],
    'h1-2024': ['unexpected_range', '2024-01-01/2024-06-30'], 'h2-24': ['unexpected_range', '2024-07-01/2024-12-31'], "h1 '24": ['unexpected_range', '2024-01-01/2024-06-30'],
    'q4-23': ['2023-10-01', '2023-10-01/2023-12-31'], '4q-23': ['2023-10-01', '2023-10-01/2023-12-31'], '4q 23': ['2023-10-01', '2023-10-01/2023-12-31'],
    'q4 - 23': ['unexpected_range', '2024-10-01/2024-10-23'],
    'since 9': ['unexpected_range', '2024-05-15T09:00/2024-05-15T10:00'], 'since 11': ['unexpected_range', '2024-05-14T11:00/2024-05-15T10:00'], 'since the 9th': ['unexpected_range', '2024-05-09/2024-05-15'],
  },
  de: { 'heute, morgen': ['syntax', 'syntax'] },
  es: { 'a partir del lunes hasta el viernes': ['unexpected_range', '2024-05-20/2024-05-24'], 'hoy, mañana': ['syntax', 'syntax'] },
  fr: {
    "à partir du 3 juin jusqu'au 7 juin": ['unexpected_range', '2024-06-03/2024-06-07'], "depuis lundi jusqu'à vendredi": ['unexpected_range', '2024-05-20/2024-05-24'],
    'depuis lundi': ['unexpected_range', '2024-05-13/2024-05-15'], "d'ici vendredi à 12h": ['2024-05-17T12:00', '2024-05-15T10:00/2024-05-17T12:00'],
  },
  it: { 'a partire da lunedì fino a venerdì': ['unexpected_range', '2024-05-20/2024-05-24'], 'entro domani alle 17': ['2024-05-16T17:00', '2024-05-15T10:00/2024-05-16T17:00'] },
  nl: { 'tussen 10-6 en 14-6': ['unexpected_range', '2024-06-10/2024-06-14'] },
  pt: { 'a partir de segunda até sexta': ['unexpected_range', '2024-05-20/2024-05-24'] },
};

/** Two numbers that are one time, halves and quarters of a unit, and numbers in words. */
const NUMBERS: Both = {
  en: {
    'at 9 30': ['2024-05-15T09:30', '2024-05-15T09:30/2024-05-15T09:30'], 'tomorrow 9 30': ['2024-05-16T09:30', '2024-05-16T09:30/2024-05-16T09:30'], '9 30 on friday': ['2024-05-17T09:30', '2024-05-17T09:30/2024-05-17T09:30'],
    'june 5 9 30': ['2024-06-05T09:30', '2024-06-05T09:30/2024-06-05T09:30'], 'tomorrow from 9 30 to 11 15': ['unexpected_range', '2024-05-16T09:30/2024-05-16T11:15'],
    '9 to 5 30': ['unexpected_range', '2024-05-15T09:00/2024-05-15T17:30'], 'until 9 30': ['unexpected_range', '2024-05-15T10:00/2024-05-15T21:30'], 'by 5 30': ['2024-05-15T17:30', '2024-05-15T10:00/2024-05-15T17:30'],
    'may 9 30': ['2030-05-09', '2030-05-09/2030-05-09'], '9 30 may': ['syntax', 'syntax'], '9 30 days': ['2024-06-08', '2024-06-08/2024-06-08'],
    'in a half hour': ['2024-05-15T10:30', '2024-05-15T10:30/2024-05-15T10:30'], '3 half hours': ['2024-05-15T11:30', '2024-05-15T11:30/2024-05-15T11:30'],
    'in an hour and a quarter': ['2024-05-15T11:15', '2024-05-15T11:15/2024-05-15T11:15'], 'an hour and three quarters ago': ['2024-05-15T08:15', '2024-05-15T08:15/2024-05-15T08:15'],
    'thirty-five days ago': ['2024-04-10', '2024-04-10/2024-04-10'], 'in seventy two hours': ['2024-05-18T10:00', '2024-05-18T10:00/2024-05-18T10:00'], 'in one hundred days': ['2024-08-23', '2024-08-23/2024-08-23'],
  },
  de: { 'um 9 30': ['2024-05-15T09:30', '2024-05-15T09:30/2024-05-15T09:30'], '9 30 Uhr': ['2024-05-15T09:30', '2024-05-15T09:30/2024-05-15T09:30'], 'in fünfunddreißig Tagen': ['2024-06-19', '2024-06-19/2024-06-19'], 'vor dreiundvierzig Tagen': ['2024-04-02', '2024-04-02/2024-04-02'] },
  es: { 'a las 17 horas 30': ['2024-05-15T17:30', '2024-05-15T17:30/2024-05-15T17:30'], 'en treinta y cinco días': ['2024-06-19', '2024-06-19/2024-06-19'], 'hace ochenta y un días': ['2024-02-24', '2024-02-24/2024-02-24'] },
  fr: { 'demain 9 30': ['2024-05-16T09:30', '2024-05-16T09:30/2024-05-16T09:30'], 'il y a soixante-quinze jours': ['2024-03-01', '2024-03-01/2024-03-01'], 'dans soixante et onze jours': ['2024-07-25', '2024-07-25/2024-07-25'], 'dans quatre-vingt-cinq jours': ['2024-08-08', '2024-08-08/2024-08-08'] },
  it: { 'sabato 18 ore 9 30': ['2024-05-18T09:30', '2024-05-18T09:30/2024-05-18T09:30'], 'tra trentotto giorni': ['2024-06-22', '2024-06-22/2024-06-22'], 'tra trentatré giorni': ['2024-06-17', '2024-06-17/2024-06-17'] },
  nl: { 'morgen om 9 30': ['2024-05-16T09:30', '2024-05-16T09:30/2024-05-16T09:30'], 'over drieënveertig dagen': ['2024-06-27', '2024-06-27/2024-06-27'] },
  pt: { 'às 17 horas e 30 minutos': ['2024-05-15T17:30', '2024-05-15T17:30/2024-05-15T17:30'], 'há trinta e duas semanas': ['2023-10-04', '2023-10-04/2023-10-04'] },
  tr: { 'bir saat çeyrek sonra': ['2024-05-15T11:15', '2024-05-15T11:15/2024-05-15T11:15'], 'otuz beş gün sonra': ['2024-06-19', '2024-06-19/2024-06-19'] },
};

/** What a length counts from, and up to where. */
const LENGTHS: Both = {
  en: {
    'for 3 days': ['unexpected_range', '2024-05-15/2024-05-17'], 'for 2 hours': ['unexpected_range', '2024-05-15T10:00/2024-05-15T12:00'], 'from monday 2 weeks': ['unexpected_range', '2024-05-20/2024-06-02'],
    'week ending friday': ['unexpected_range', '2024-05-11/2024-05-17'], '30 days ending may 31': ['unexpected_range', '2024-05-02/2024-05-31'], 'the quarter ending june 30': ['unexpected_range', '2024-04-01/2024-06-30'],
    'year ending march 31': ['unexpected_range', '2024-04-01/2025-03-31'], 'week ending': ['syntax', 'syntax'], '3 hours ending friday': ['syntax', 'syntax'],
    'rolling 30 days': ['unexpected_range', '2024-04-16/2024-05-15'], 'this month so far': ['unexpected_range', '2024-05-01/2024-05-15'], 'up to friday': ['unexpected_range', '2024-05-15/2024-05-17'],
    'jan 1 to date': ['unexpected_range', '2024-01-01/2024-05-15'], 'last calendar month': ['2024-04-01', '2024-04-01/2024-04-30'], 'about an hour ago': ['2024-05-15T09:00', '2024-05-15T09:00/2024-05-15T09:00'],
    'this time tomorrow': ['2024-05-16T10:00', '2024-05-16T10:00/2024-05-16T10:00'],
    // This week, and not the one of a year ago or ahead.
    'may 1 to start of the week': ['unexpected_range', '2024-05-01/2024-05-12'], 'april 1 to middle of the week': ['unexpected_range', '2024-04-01/2024-05-15'], 'june 3 to start of the week': ['syntax', 'reversed_range'],
    'q4 to start of the year': ['unexpected_range', '2023-10-01/2024-01-01'],
    // Two periods, and not the last week of this month.
    'last week and this month': ['syntax', 'syntax'], 'last month and last week': ['syntax', 'syntax'], 'last week and this week': ['unexpected_range', '2024-05-05/2024-05-18'],
  },
  de: { 'für 3 Tage': ['unexpected_range', '2024-05-15/2024-05-17'], 'ab Montag 2 Wochen': ['unexpected_range', '2024-05-20/2024-06-02'], 'letzte Woche und diesen Monat': ['syntax', 'syntax'] },
  nl: { 'vanaf maandag 2 weken': ['unexpected_range', '2024-05-20/2024-06-02'] },
};

/** What people say more often than they write it. */
const SPOKEN: Both = {
  en: {
    'ten thirty': ['2024-05-15T10:30', '2024-05-15T10:30/2024-05-15T10:30'], 'nine fifteen to ten thirty': ['unexpected_range', '2024-05-15T09:15/2024-05-15T10:30'], 'ten thirty days': ['syntax', 'syntax'],
    'weekend next week': ['2024-05-25', '2024-05-25/2024-05-26'], 'first business day after june 1': ['2024-06-03', '2024-06-03/2024-06-03'],
    'next business day after friday': ['2024-05-20', '2024-05-20/2024-05-20'], 'last business day before june 1': ['2024-05-31', '2024-05-31/2024-05-31'],
  },
  de: { 'morgen um 24': ['2024-05-17T00:00', '2024-05-17T00:00/2024-05-17T00:00'] },
  es: {
    'hoy al mediodía': ['2024-05-15T12:00', '2024-05-15T12:00/2024-05-15T12:00'], 'a las 24': ['2024-05-16T00:00', '2024-05-16T00:00/2024-05-16T00:00'], 'por la mañana el 3': ['2024-06-03T09:00', '2024-06-03T09:00/2024-06-03T09:00'],
    'mañana a las 12 del día': ['2024-05-16T12:00', '2024-05-16T12:00/2024-05-16T12:00'], 'la semana entrante': ['2024-05-20', '2024-05-20/2024-05-26'], 'lunes temprano': ['2024-05-20T09:00', '2024-05-20T09:00/2024-05-20T09:00'],
  },
  fr: {
    'ce soir à 9h du soir': ['2024-05-15T21:00', '2024-05-15T21:00/2024-05-15T21:00'], 'la semaine qui vient': ['2024-05-20', '2024-05-20/2024-05-26'],
    'demain midi moins le quart': ['2024-05-16T11:45', '2024-05-16T11:45/2024-05-16T11:45'], 'vendredi en fin de journée': ['2024-05-17T23:59', '2024-05-17T23:59/2024-05-17T23:59'],
  },
  it: { 'domani in serata': ['2024-05-16T18:00', '2024-05-16T18:00/2024-05-16T18:00'], 'alle sei e tre quarti': ['2024-05-15T06:45', '2024-05-15T06:45/2024-05-15T06:45'] },
  nl: { 'om twintig over acht': ['2024-05-15T08:20', '2024-05-15T08:20/2024-05-15T08:20'], 'rond de middag': ['2024-05-15T12:00', '2024-05-15T12:00/2024-05-15T12:00'] },
  pt: {
    'hoje à tarde': ['2024-05-15T15:00', '2024-05-15T15:00/2024-05-15T15:00'], 'semana de segunda': ['2024-05-19', '2024-05-19/2024-05-25'],
    'amanhã por volta das 15h': ['2024-05-16T15:00', '2024-05-16T15:00/2024-05-16T15:00'],
  },
};

describe('what is due', () => {
  it.each([...rows(WITHIN), ...rows(HOURS), ...rows(PERIODS), ...rows(HALVES), ...rows(NUMBERS), ...rows(LENGTHS), ...rows(SPOKEN)])('in %s: "%s"', (locale, input, date, range) => {
    const dates = engine({ locale });
    expect([read(dates, input), readRange(dates, input)]).toEqual([date, range]);
  });

  it.each([
    ['tomorrow', 'wed', '2024-05-22'], ['tomorrow', '15', '2024-06-15'], ['tomorrow', 'wed 5pm', '2024-05-22T17:00'], ['tomorrow', 'wed 15', 'too_early'], ['tomorrow', 'today', 'too_early'],
    ['tomorrow', 'may 15', '2025-05-15'], ['2025-01-01', 'wed', 'too_early'], ['2025-01-01', '15', 'too_early'],
    // That week has begun, and nobody means the one of next year.
    ['today', 'week of may 13', 'too_early'], ['today', 'week of june 3', '2024-06-02'],
  ])('is the next one from %s on: "%s"', (min, input, expected) => {
    expect(read(engine({ min }), input)).toBe(expected);
  });

  it('has ranges from tomorrow on', () => {
    const dates = engine({ min: 'tomorrow' });
    expect(['wed - fri', '15 - 20', 'this week'].map((text) => readRange(dates, text))).toEqual(['2024-05-22/2024-05-24', '2024-06-15/2024-06-20', 'too_early']);
    // The first day has been, and it makes no difference which end has the month.
    expect(['may 10 - 20', '10-20 may', '16 - 20 may'].map((text) => readRange(dates, text))).toEqual(['2025-05-10/2025-05-20', '2025-05-10/2025-05-20', '2024-05-16/2024-05-20']);
  });
});

describe('the change of the clock', () => {
  const at = (now: string) => createDateShortcuts({ now: new Date(now), timeZone: 'America/New_York' });

  it('makes no day out of an hour that is skipped', () => {
    const dates = at('2024-03-09T17:00:00Z');
    expect(readRange(dates, 'tomorrow 2am - 3am')).toBe('2024-03-10T03:00/2024-03-10T03:00');
    expect(readRange(dates, 'noon to noon')).toBe('2024-03-09T12:00/2024-03-10T12:00');
  });

  it('counts from the second of two hours that are the same', () => {
    const range = at('2024-11-03T06:30:00Z').parseRange('now for 30 min');
    expect([range.start.date.toISOString(), range.until.toISOString()]).toEqual(['2024-11-03T06:30:00.000Z', '2024-11-03T07:00:00.000Z']);
  });
});

describe('a language of your own', () => {
  it('may have words that only differ in an accent', () => {
    const dates = engine({ locale: defineLocale({ tag: 'sk', words: { to: ['do'], from: ['od'] } }) });
    expect([read(dates, 'št'), read(dates, 'st'), readRange(dates, 'po - št')]).toEqual(['2024-05-16', '2024-05-15', '2024-05-20/2024-05-23']);
    expect(dates.suggest('št')[0]!.result.iso).toBe('2024-05-16');
    const range = dates.parseRange('2024-01-04/2024-01-06');
    expect(dates.parseRange(dates.format(range)).iso).toBe(range.iso);
  });

  it('knows the word before an hour, even if it means something else as well', () => {
    const cs = engine({ locale: defineLocale({ tag: 'cs', words: { filler: ['v', 've'] } }) });
    const ro = engine({ locale: defineLocale({ tag: 'ro', words: { to: ['la'], from: ['de la'], tomorrow: ['mâine'] } }) });
    expect([read(cs, 'v pátek v 14'), read(cs, 'v pátek'), read(ro, 'mâine la 14:30')]).toEqual(['2024-05-17T14:00', '2024-05-17', '2024-05-16T14:30']);
    expect(readRange(ro, 'luni la vineri')).toBe('2024-05-20/2024-05-24');
  });
});

it('writes an hour of French as it is', () => {
  const dates = engine({ locale: 'fr-CA' });
  const range = dates.parseRange('2024-06-01T00:30/2024-06-01T01:30');
  expect(dates.format(range)).not.toMatch(/1er h/);
  expect(dates.parseRange(dates.format(range)).iso).toBe(range.iso);
});

it('says which styles there are', () => {
  const dates = engine();
  expect(() => dates.format(dates.parse('today'), { style: 'x' as never })).toThrow('style: must be "short" or "long".');
});
