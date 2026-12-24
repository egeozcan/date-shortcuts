import { describe, expect, it } from 'vitest';
import { engine, read, readRange } from './helpers';

/** "Now" is Wednesday, May 15, 2024, 10:00. */
const RANGES: Record<string, Record<string, string>> = {
  // Each half has a day and a time, and the word for "to" is also the one for "at".
  es: {
    'del viernes a las 17 al lunes a las 9': '2024-05-17T17:00/2024-05-20T09:00', 'viernes a las 17 al lunes a las 9': '2024-05-17T17:00/2024-05-20T09:00',
    'de hoy a las 10 a mañana a las 12': '2024-05-15T10:00/2024-05-16T12:00', 'del 17 a las 10 al 20 a las 12': '2024-05-17T10:00/2024-05-20T12:00',
    'hoy a las 9 a 11': '2024-05-15T09:00/2024-05-15T11:00', 'mañana a las 9 a las 10': '2024-05-16T09:00/2024-05-16T10:00',
    'del viernes a las cinco al domingo por la noche': '2024-05-17T05:00/2024-05-19T20:00', 'del viernes al mediodía al lunes al mediodía': '2024-05-17T12:00/2024-05-20T12:00',
    'hasta el 20 por la noche': '2024-05-15T10:00/2024-05-20T20:00', 'del 17 al 20 por la noche': '2024-05-17/2024-05-20T20:00',
    'del 17 por la noche al 20 por la mañana': '2024-05-17T20:00/2024-05-20T09:00', 'del 9 al 11 de la mañana': '2024-05-15T09:00/2024-05-15T11:00',
    'del lunes 20 al viernes 24 a las 17': '2024-05-20/2024-05-24T17:00', 'hasta viernes 24 a las 17': '2024-05-15T10:00/2024-05-24T17:00',
    'hasta las 9': '2024-05-15T10:00/2024-05-15T21:00', 'hasta las 9:00': '2024-05-15T10:00/2024-05-16T09:00',
  },
  pt: {
    'de sexta às 17 a segunda às 9': '2024-05-17T17:00/2024-05-20T09:00', 'de sexta às 17h a domingo à noite': '2024-05-17T17:00/2024-05-19T20:00',
    'de sexta 24 à noite a domingo 26 à noite': '2024-05-24T20:00/2024-05-26T20:00', 'amanhã às 9 às 10': '2024-05-16T09:00/2024-05-16T10:00', 'até ao 20 à noite': '2024-05-15T10:00/2024-05-20T20:00',
    'de segunda 20 a sexta 24 às 17h': '2024-05-20/2024-05-24T17:00',
  },
  it: {
    'da venerdì alle 17 a lunedì alle 9': '2024-05-17T17:00/2024-05-20T09:00', 'fino al 20 sera': '2024-05-15T10:00/2024-05-20T18:00', 'dal 17 sera al 20 mattina': '2024-05-17T18:00/2024-05-20T09:00',
    'venerdì alle 17 - tra 3 giorni alle 9': '2024-05-17T17:00/2024-05-18T09:00', 'domani alle 9 alle 10': '2024-05-16T09:00/2024-05-16T10:00', 'da oggi a venerdì': '2024-05-15/2024-05-17',
    'dalle 8 e 30 alle 9 e 15': '2024-05-15T08:30/2024-05-15T09:15', 'domani dalle 8 e 30 alle 9': '2024-05-16T08:30/2024-05-16T09:00', 'tra le 8 e 30 e le 9': '2024-05-15T08:30/2024-05-15T09:00',
    'fino alle 8 e 30': '2024-05-15T10:00/2024-05-15T20:30', 'fino alle 9:30': '2024-05-15T10:00/2024-05-16T09:30', 'tra le 8 e 10': '2024-05-15T08:00/2024-05-15T10:00',
  },
  fr: {
    'du vendredi à 17h au dimanche soir': '2024-05-17T17:00/2024-05-19T18:00', "jusqu'au 20 au soir": '2024-05-15T10:00/2024-05-20T18:00', 'du 17 au soir au 20 au matin': '2024-05-17T18:00/2024-05-20T09:00',
    'demain à 17h à vendredi à 9h': '2024-05-16T17:00/2024-05-17T09:00', 'du vendredi 24 à midi au lundi 27 à midi': '2024-05-24T12:00/2024-05-27T12:00',
    'du 17 à midi au 20 à midi': '2024-05-17T12:00/2024-05-20T12:00', "jusqu'à 9h30": '2024-05-15T10:00/2024-05-16T09:30',
  },
  de: {
    'von Freitag um 10 bis Montag um 10': '2024-05-17T10:00/2024-05-20T10:00', 'bis zum 20 abends': '2024-05-15T10:00/2024-05-20T18:00', 'vom 17 abends bis zum 20 morgens': '2024-05-17T18:00/2024-05-20T09:00',
    'von Montag 20 bis Freitag 24 um 17 Uhr': '2024-05-20/2024-05-24T17:00', 'von 9 Uhr 5 bis 10 Uhr 5': '2024-05-15T09:05/2024-05-15T10:05',
    'bis 9 Uhr': '2024-05-15T10:00/2024-05-16T09:00', 'bis um 9': '2024-05-15T10:00/2024-05-15T21:00', 'bis 17 Uhr': '2024-05-15T10:00/2024-05-15T17:00', '3 Tage bis Freitag': '2024-05-15/2024-05-17',
  },
  nl: { 'van vrijdag om 10 t/m maandag om 10': '2024-05-17T10:00/2024-05-20T10:00', 'ma tm vr': '2024-05-20/2024-05-24', 'eerste half jaar': '2024-01-01/2024-06-30' },
  tr: { 'son 7 günde': '2024-05-09/2024-05-15', "9'a kadar": '2024-05-15T10:00/2024-05-15T21:00' },
  en: {
    'friday at 10 to monday at 10': '2024-05-17T10:00/2024-05-20T10:00', 'mon 20 to fri 24 at 17': '2024-05-20/2024-05-24T17:00', 'mon 9 to fri 5': '2024-05-20T09:00/2024-05-24T17:00',
    'fri 17 to mon 20': '2024-05-17/2024-05-20', 'fri 17 to mon 20 9am': '2024-05-17/2024-05-20T09:00', 'friday 24 at noon - monday 27 at noon': '2024-05-24T12:00/2024-05-27T12:00',
    // The same day of the week on both sides is a week later, unless the hours say otherwise.
    'next saturday to saturday': '2024-05-25/2024-06-01', 'june 1 to saturday': '2024-06-01/2024-06-08', 'sat 3pm to sat 11am': '2024-05-18T15:00/2024-05-25T11:00', 'sat 9am to sat 11am': '2024-05-18T09:00/2024-05-18T11:00',
    'today to wednesday': '2024-05-15/2024-05-22', 'monday to monday next week': '2024-05-13/2024-05-20', 'last friday to friday': '2024-05-10/2024-05-17',
    // Amounts, and what they end on.
    'in 2 hours to 4 hours': '2024-05-15T12:00/2024-05-15T14:00', 'now to 4 hours': '2024-05-15T10:00/2024-05-15T14:00', '9 to 5': '2024-05-15T09:00/2024-05-15T17:00',
    '6 weeks to june 30': '2024-05-20/2024-06-30', '30 days to today': '2024-04-16/2024-05-15', '2 weeks to 3 weeks': '2024-05-29/2024-06-05', '3 days to 5 days': '2024-05-18/2024-05-20',
    'june 1 -> june 5': '2024-06-01/2024-06-05', 'mon => fri': '2024-05-20/2024-05-24', '9->5': '2024-05-15T09:00/2024-05-15T17:00', '2024-06-01->2024-06-05': '2024-06-01/2024-06-05',
    'all week': '2024-05-12/2024-05-18', 'all next month': '2024-06-01/2024-06-30', 'the whole year': '2024-01-01/2024-12-31', 'quarter after next': '2024-10-01/2024-12-31',
  },
};

const DATES: Record<string, Record<string, string>> = {
  // Minutes with one digit.
  de: { '20 Uhr 5': '2024-05-15T20:05', 'morgen um 20 Uhr 5': '2024-05-16T20:05', '20 Uhr 5 morgen': '2024-05-16T20:05', '20 Uhr 5 Juni': '2024-06-05T20:00', 'in eineinhalb Jahren': '2025-11-15', 'morgen ca. 17 Uhr': '2024-05-16T17:00', heut: '2024-05-15' },
  fr: { '17h5': '2024-05-15T17:05', 'demain 17h5': '2024-05-16T17:05', 'demain midi trente': '2024-05-16T12:30', 'le lendemain': '2024-05-16', 'du 20 au soir': '2024-05-20T18:00' },
  pt: { '14h3': '2024-05-15T14:03', 'às cinco e dez': '2024-05-15T05:10', 'cinco e dez': 'syntax', 'um quarto para as seis': '2024-05-15T05:45', '5 de dez': '2024-12-05' },
  nl: { '8 uur 5': '2024-05-15T08:05', vrijdagmorgen: '2024-05-17T09:00', 'zaterdagmorgen om 9': '2024-05-18T09:00', 'over twee en een half uur': '2024-05-15T12:30' },
  es: { 'mañana a primera hora': '2024-05-16T09:00', 'todo el mes': '2024-05-01' },
  it: { 'una settimana da oggi': '2024-05-22', "domani all'una": '2024-05-16T01:00' },
  en: {
    'june 1 plus 2 weeks': '2024-06-15', 'this time tomorrow': '2024-05-16T10:00', 'just now': '2024-05-15T10:00',
    // An amount next to a period does not say which part of it.
    'end of 2 weeks': 'syntax', 'end of 3 months': 'syntax', 'start of 2 weeks': 'syntax', '3 days start': 'syntax', '2 weeks of july': 'syntax', 'middle two weeks of july': 'syntax', 'end of 2nd week': 'syntax',
    '2 weeks after july 5': '2024-07-19', 'end of week 2': '2025-01-12', 'end of 2nd week 2025': '2025-01-12',
  },
};

const rows = (cases: Record<string, Record<string, string>>) => Object.entries(cases).flatMap(([locale, list]) => Object.entries(list).map(([input, expected]) => [locale, input, expected] as const));

describe('what is read', () => {
  it.each(rows(RANGES))('as a range in %s: "%s"', (locale, input, expected) => expect(readRange(engine({ locale }), input)).toBe(expected));
  it.each(rows(DATES))('as a date in %s: "%s"', (locale, input, expected) => expect(read(engine({ locale }), input)).toBe(expected));

  it('is the same time tomorrow, even where a day has 23 hours', () => {
    const dates = engine({ now: new Date('2025-03-08T17:00:00Z'), timeZone: 'America/New_York' });
    expect(read(dates, 'this time tomorrow')).toBe('2025-03-09T12:00');
  });
});

describe('what comes next', () => {
  const list = (locale: string, mode: 'date' | 'range', typed: string) => {
    const dates = engine({ locale });
    return (mode === 'date' ? dates.suggest(typed) : dates.suggestRange(typed)).map(({ text }) => text);
  };

  it.each([
    ['en', 'range', 'mon to'], ['en', 'range', 'friday to'], ['en', 'range', 'week of'], ['en', 'date', 'first of'], ['en', 'date', 'last workday of'], ['en', 'range', 'first quarter of'], ['en', 'range', 'mon ->'],
    ['nl', 'range', 'maandag tot en met'], ['fr', 'range', 'demain de 9h à'], ['de', 'range', 'seit Beginn'], ['es', 'range', 'desde principios de'], ['pt', 'date', 'início de'], ['it', 'range', "dall'inizio"],
  ] as const)('does not depend on a space at the end in %s: %s "%s"', (locale, mode, typed) => {
    const texts = list(locale, mode, typed);
    expect(texts.length).toBeGreaterThan(2);
    expect(texts.slice(0, 3)).toEqual(list(locale, mode, `${typed} `).slice(0, 3));
  });

  it.each([
    ['en', 'range', 'friday to ', 'friday to Sunday'], ['en', 'range', 'mon to ', 'mon to Friday'], ['pt', 'range', 'entre sexta-feira e ', 'entre sexta-feira e domingo'], ['en', 'date', 'tonight at ', 'tonight at 8pm'],
    ['es', 'date', 'hoy por la tarde a las ', 'hoy por la tarde a las 15:00'], ['fr', 'range', 'demain de 14h à', 'demain de 14h à 15:00'], ['es', 'range', 'semana de', 'semana del 13 de mayo'], ['fr', 'range', 'semaine de', 'semaine dernière'],
    ['fr', 'range', 'vendredi a', 'vendredi au dimanche'], ['it', 'range', 'dalle 9 a', 'dalle 9 alle 17:00'], ['en', 'range', 'first quarter of ', 'first quarter of the year'], ['tr', 'date', 'haziran b', 'haziran başı'],
    ['es', 'range', '24/0', '24/05'], ['nl', 'range', '24-05 t/m 31-0', '24-05 t/m 31-05'], ['de', 'range', 'seit Beginn ', 'seit Beginn der Woche'], ['pt', 'date', 'meados de ', 'meados de maio'],
    ['en', 'date', 'nxet', 'next Friday'], ['en', 'date', 'nxet f', 'next Friday'], ['en', 'date', 'lsat', 'last Friday'],
  ] as const)('in %s begins with the likely one: %s "%s"', (locale, mode, typed, first) => expect(list(locale, mode, typed)[0]).toBe(first));

  it('has the days of a month that begin with the digit', () => {
    expect(list('en', 'date', '5/1')).toEqual(expect.arrayContaining(['5/15', '5/16', '5/17']));
    expect(list('en', 'range', '6/3 - 6/1')).toEqual(expect.arrayContaining(['6/3 - 6/10', '6/3 - 6/14']));
  });

  it('counts nothing backwards', () => {
    expect(list('en', 'range', '9-5').join()).not.toMatch(/9-5 \S*(?:days|weeks|months|years)/);
    expect(list('en', 'range', '3-5')).toContain('3-5 days');
  });

  it('only completes what then says the same', () => {
    const night = engine({ locale: 'tr' }).suggest('geç').find(({ text }) => text === 'gece');
    expect(night?.completion ?? '').toBe('');
  });

  it('says how long a day at work is', () => expect(engine().suggestRange('9am to 5:30pm')[0]?.hint).toBe('8 hours 30 minutes'));
});
