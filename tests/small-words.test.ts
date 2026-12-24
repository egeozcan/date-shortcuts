import { describe, expect, it } from 'vitest';
import { createDateShortcuts, defineLocale } from '../src/index';
import { engine, NOW, read, readRange } from './helpers';

/** "Now" is Wednesday, May 15, 2024, 10:00. */
const DATES: Record<string, Record<string, string>> = {
  en: { // A number word next to a day is an hour.
    'tomorrow nine': '2024-05-16T09:00', 'tomorrow five': '2024-05-16T17:00', 'nine tomorrow': '2024-05-16T09:00', 'tomorrow two weeks': '2024-05-30',
    // The night from one day to the next begins on the first.
    'night from friday to saturday': '2024-05-17T20:00',
    // "half" and four digits belong to the time if the day is there already.
    'in 2 weeks half past 9': '2024-05-29T09:30', '+3d half past 9': '2024-05-18T09:30', 'in 2 weeks and a half': '2024-06-02', 'in 3 days 0930': '2024-05-18T09:30', 'eom 0930': '2024-05-31T09:30', 'next workday 0930': '2024-05-16T09:30',
    'today minus 3 weeks': '2024-04-24', 'june 1 minus 90 days': '2024-03-03', 'this time next week': '2024-05-22T10:00', 'two hundred days from now': '2024-12-01', '2 hundred days': '2024-12-01',
    'start of today': '2024-05-15T00:00', 'end of yesterday': '2024-05-14T23:59', 'friday lunch': '2024-05-17T12:00',
    // A comma or an "and" between amounts adds them up.
    '1 year, 2 months ago': '2023-03-15', '1 year, 2 months and 3 days ago': '2023-03-12', '2 days and 3 hours ago': '2024-05-13T07:00', 'in 1 week, 2 days': '2024-05-24',
    // A month that is named by "next" and "last" takes a day.
    '10 next month': '2024-06-10', '5 last month': '2024-04-05', '20 this month': '2024-05-20',
    // The Friday of that week, or the one before the last.
    'a month later friday': '2024-06-14', 'a week last friday': '2024-05-03', '2 weeks last friday': '2024-04-26', 'a week next friday': '2024-05-31',
    'for tomorrow': '2024-05-16', 'for friday at 5pm': '2024-05-17T17:00', 'for 20 may': '2024-05-20', 'for 5pm': '2024-05-15T17:00', 'for 3': 'syntax',
    '1.5 days': '2024-05-16T22:00', 'half a day': '2024-05-15T22:00', '1.5 weeks': '2024-05-26', '1.3 weeks': 'invalid_date',
    'tomorrow lunchtime': '2024-05-16T12:00', 'first thing tomorrow': '2024-05-16T09:00', 'friday mid-afternoon': '2024-05-17T15:00', 'in 3 mths': '2024-08-15', 'preceding week': '2024-05-05',
    'the week before june 2 in 1 month': 'syntax', 'q3/24': '2024-07-01',
  },
  de: { 'morgen neun': '2024-05-16T09:00', 'morgen, zehn': '2024-05-16T10:00', 'heute neun': '2024-05-15T09:00', 'in der Nacht zum Samstag': '2024-05-17T20:00', 'Nacht auf Samstag': '2024-05-17T20:00', 'Nacht auf morgen': '2024-05-15T20:00',
    'in der Nacht von Freitag auf Samstag': '2024-05-17T20:00', 'in der Nacht vom 3. auf den 4. Juni': '2024-06-03T20:00', 'in der Nacht vom 31. Mai auf den 1. Juni': '2024-05-31T20:00', 'in der Nacht von Montag auf Samstag': 'syntax',
    '3. 6. 24': '2024-06-03', '3. 6. 18': '2024-06-03T18:00', '3. 6. 24 Uhr': '2024-06-04T00:00', 'Q3/24': '2024-07-01', 'für morgen': '2024-05-16', 'für 17 Uhr': '2024-05-15T17:00',
    'in anderthalb Wochen': '2024-05-26', '2 Wochen lang': '2024-05-29', 'kommende Nacht': '2024-05-15T20:00',
  },
  es: { 'mañana nueve': '2024-05-16T09:00', 'la noche del viernes al sábado': '2024-05-17T20:00', 'la noche del 3 al 4 de junio': '2024-06-03T20:00', 'para el viernes': '2024-05-17', 'para el 20 de mayo': '2024-05-20', 'la semana antepasada': '2024-04-29', 'hace 1 año, 2 meses': '2023-03-15' },
  fr: { 'demain neuf': '2024-05-16T09:00', 'dans la nuit de vendredi à samedi': '2024-05-17T20:00', 'dans la nuit du 3 au 4 juin': '2024-06-03T20:00', 'pour vendredi': '2024-05-17', 'pour 17h': '2024-05-15T17:00', 'dans 2 jours, 17h': '2024-05-17T17:00', 'il y a 1 an, 2 mois': '2023-03-15', 'demain en début de soirée': '2024-05-16T18:00' },
  it: { 'domani nove': '2024-05-16T09:00', 'nella notte tra il 3 e il 4 giugno': '2024-06-03T20:00', '3 h.': '2024-05-15T03:00', 'tra 2 h': '2024-05-15T12:00', 'per venerdì': '2024-05-17', 'nel tardo pomeriggio': '2024-05-15T17:00' },
  nl: { 'morgen negen': '2024-05-16T09:00', 'in de nacht van vrijdag op zaterdag': '2024-05-17T20:00', '3 dagen terug': '2024-05-12', 'over een halfjaar': '2024-11-15', 'over anderhalve week': '2024-05-26' },
  pt: { 'na noite de sexta para sábado': '2024-05-17T20:00', 'numa semana': '2024-05-22', 'a partir das 9': '2024-05-15T09:00' },
  tr: {
    '2 hafta önceki cuma': '2024-05-03', '2 hafta sonraki cuma': '2024-05-31', 'bir ay sonra cuma': '2024-06-14', 'yarın öğleden önce': '2024-05-16T09:00', 'yarın sabahleyin': '2024-05-16T09:00',
    "saat 22'den yarına kadar": 'unexpected_range', "yarın 5'e kadar": '2024-05-16T05:00',
  },
};

const RANGES: Record<string, Record<string, string>> = {
  en: { // After a start with a time, the number next to a weekday is still the day if it can be one.
    'now until fri 24': '2024-05-15T10:00/2024-05-24', 'fri 17 5pm - fri 24': '2024-05-17T17:00/2024-05-24', 'today 2pm - wed 22': '2024-05-15T14:00/2024-05-22', 'june 3 9am - fri 14': '2024-06-03T09:00/2024-06-14',
    'mon 6 to now': '2024-05-06/2024-05-15T10:00', 'june 3 24 5pm - june 5 24': '2024-06-03T17:00/2024-06-05', 'fri 5pm - mon 9': '2024-05-17T17:00/2024-05-20T09:00', 'mon 9am - fri 17': '2024-05-20T09:00/2024-05-24T17:00',
    'last workweek': '2024-05-06/2024-05-10', 'later this week': '2024-05-15/2024-05-18', 'jan 2023 to present': '2023-01-01/2024-05-15',
    'last 1h30m': '2024-05-15T08:30/2024-05-15T10:00', 'last 1.5 years': '2022-11-16/2024-05-15', 'the last year and a half': '2022-11-16/2024-05-15', 'last 2 weeks and 3 days': '2024-04-29/2024-05-15',
    '2024 last quarter': '2024-10-01/2024-12-31', 'half a week': '2024-05-15/2024-05-18', 'in 2 weeks - 3 weeks': '2024-05-29/2024-06-05',
    // Two days of one month are in order, or a mistake.
    'june 5 - june 3': 'reversed_range', 'april 6 - april 5': '2024-04-06/2025-04-05',
    'this workweek': '2024-05-13/2024-05-17', 'next work week': '2024-05-20/2024-05-24', 'over the past 7 days': '2024-05-09/2024-05-15',
  },
  de: { 'jetzt bis Fr 24': '2024-05-15T10:00/2024-05-24', 'Mo 9:00 - Fr 14': '2024-05-20T09:00/2024-05-24T14:00', 'in der Nacht zum Samstag': '2024-05-17T20:00/2024-05-17T20:00', 'morgen für 2 Stunden': 'syntax', 'morgen für 3 Tage': '2024-05-16/2024-05-18', '1. 6. - 3. 6. 24': '2024-06-01/2024-06-03' },
  es: { 'desde las 22 hasta mañana': '2024-05-15T22:00/2024-05-16', 'mañana durante 2 horas': 'syntax' },
  it: { 'dalle 22 a domani': '2024-05-15T22:00/2024-05-16', 'da lunedì a venerdì compreso': '2024-05-20/2024-05-24' },
  pt: { 'das 22 até amanhã': '2024-05-15T22:00/2024-05-16', 'a partir das 22 até amanhã': '2024-05-15T22:00/2024-05-16' },
  tr: { '2024 son çeyrek': '2024-10-01/2024-12-31', "saat 22'den yarına kadar": '2024-05-15T22:00/2024-05-16', 'yılbaşından beri': '2024-01-01/2024-05-15', 'bu hafta içi': '2024-05-13/2024-05-17' },
};

/** What has to be among the suggestions, and what must not be. */
const OFFERS: [mode: 'date' | 'range', locale: string, typed: string, offered: string[], missing?: RegExp][] = [
  ['range', 'en', 'in the past ', ['in the past 7 days', 'in the past month']],
  ['range', 'en', 'over the past ', ['over the past 7 days']],
  ['range', 'en', 'within the past', ['within the past 7 days']],
  ['range', 'en', 'q1 - ', ['q1 - q2', 'q1 - q4']],
  ['range', 'en', 'q3 to q', ['q3 to q4']],
  ['range', 'en', '2023 - ', ['2023 - 2024']],
  ['range', 'en', 'from 2023 to 2', ['from 2023 to 2024']],
  ['range', 'en', 'the week o', ['the week of May 19'], /over/],
  ['range', 'en', 'this week a', [], /ago/],
  ['date', 'en', 'first weekend of ', ['first weekend of July']],
  ['date', 'en', 'in a fortn', ['in a fortnight']],
  ['date', 'en', 'within 3', ['within 3 days'], /May/],
  ['range', 'de', 'morgen von 9 bis 17 ', [], /Tage|Wochen/],
  ['range', 'de', 'zwischen dem 3', ['zwischen dem 3. und 7. Juni']],
  ['range', 'de', 'von Montag', ['von Montag bis Freitag'], /erster/],
  ['range', 'es', 'hasta fin de m', ['hasta fin de mes']],
  ['range', 'es', 'desde principio de m', ['desde principio de mes']],
  ['range', 'es', 'entre el 3 y e', [], / y en /],
  ['date', 'es', 'el viernes pr', ['el viernes próximo']],
  ['date', 'es', 'el pasado v', ['el pasado viernes']],
  ['range', 'fr', "d'ici la fin d", ["d'ici la fin de la semaine"], /fin dernier|fin décembre/],
  ['range', 'fr', 'du 3 juin a', ['du 3 juin à la fin du mois'], /au cours/],
  ['date', 'fr', 'vendredi q', ['vendredi qui vient']],
  ['range', 'it', 'da giugno a', ['da giugno a luglio']],
  ['range', 'it', 'dal 3 giugno a', ['dal 3 giugno al 7 giugno']],
  ['range', 'it', 'fino a fine m', ['fino a fine mese']],
  ['date', 'it', 'alla f', ['alla fine del mese'], /fine mese/],
  ['date', 'it', 'tra 2 ore', ['tra 2 ore'], /maggio/],
  ['date', 'pt', 'sexta-', ['sexta-feira'], /-1/],
  ['date', 'tr', 'yarım saat', ['yarım saat']],
  // "from 14" is about hours, also next to a weekday.
  ['range', 'de', 'Freitag von 14 bis ', ['Freitag von 14 bis 15:00', 'Freitag von 14 bis 17:00'], /Juni/],
  ['range', 'nl', 'vrijdag van 14 tot ', ['vrijdag van 14 tot 15:00'], /juni/],
  ['range', 'fr', 'vendredi de 14 à ', ['vendredi de 14 à 15:00'], /juin/],
  ['range', 'es', 'viernes de 14 a ', ['viernes de 14 a 15:00'], /junio/],
  ['range', 'it', 'venerdì dalle 14 alle ', ['venerdì dalle 14 alle 15:00'], /9:00/],
  ['range', 'en-GB', 'friday 14 to ', ['friday 14 to 18 June', 'friday 14 to 15:00']],
  ['range', 'en', 'later ', ['later today', 'later this week']],
];

const rows = (cases: Record<string, Record<string, string>>) => Object.entries(cases).flatMap(([locale, list]) => Object.entries(list).map(([input, expected]) => [locale, input, expected] as const));

describe('small words that change the meaning', () => {
  it.each(rows(DATES))('as a date in %s: "%s"', (locale, input, expected) => expect(read(engine({ locale }), input)).toBe(expected));
  it.each(rows(RANGES))('as a range in %s: "%s"', (locale, input, expected) => expect(readRange(engine({ locale }), input)).toBe(expected));

  it.each(OFFERS)('completes a %s in %s: "%s"', (mode, locale, typed, offered, missing) => {
    const dates = engine({ locale });
    const texts: string[] = (mode === 'date' ? dates.suggest(typed) : dates.suggestRange(typed)).map(({ text }) => text);
    expect(texts).toEqual(expect.arrayContaining(offered));
    if (missing) for (const text of texts) expect(text).not.toMatch(missing);
  });

  it('take a short year for one where only days are asked for', () => {
    const dates = engine({ allowTime: false });
    expect(read(dates, 'May 20, 25')).toBe('2025-05-20');
    expect(read(dates, 'Jan 5, 27')).toBe('syntax');
  });

  it('keep to the working week of the country', () => {
    expect(readRange(engine({ weekend: [5, 6] }), 'this workweek')).toBe('2024-05-12/2024-05-16');
  });

  it.each([
    ['2023', 'week 10', '2023-03-06'], ['2023', 'weekend of june 1', '2023-06-03'],
    ['2025', 'week 10', '2025-03-03'], ['2025', 'weekend of june 1', '2025-05-31'], ['2025', 'this week', 'too_early'], ['2023', 'last week', 'too_late'],
  ])('find the year that the limits leave: %s, "%s"', (year, input, expected) => {
    expect(read(engine({ min: `${year}-01-01`, max: `${year}-12-31` }), input)).toBe(expected);
  });

  it.each(['hu', 'lt', 'hy', 'bg', 'pl', 'sv'])('are written so that they can be read in %s', (tag) => {
    const dates = createDateShortcuts({ now: NOW, timeZone: 'UTC', locale: defineLocale({ tag }) });
    for (const range of ['2024-06-03/2024-06-07', '2024-03-03/2024-08-07', '2023-12-01/2024-02-07']) {
      for (const style of ['short', 'long'] as const) expect(readRange(dates, dates.format(dates.parseRange(range), { style }))).toBe(range);
    }
  });
});
