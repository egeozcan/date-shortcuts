import { describe, expect, it } from 'vitest';
import { defineLocale } from '../src/index';
import { engine } from './helpers';

/** What the first suggestions are for unfinished input. "Now" is Wednesday, May 15, 2024, 10:00. */
const DATES: [locale: string, input: string, expected: string[]][] = [
  // The last word is in none of the phrases, but in the vocabulary.
  ['en', '3 days b', ['3 days before today']], ['en', 'in tw', ['in two days', 'in twelve days']], ['en', 'june 15t', ['june 15th']],
  ['en', 'prev ', ['prev Friday', 'prev week', 'prev month']], ['en', 'half p', ['half past 11', 'half past 12', 'half past 1']],
  ['en', 'quarter to ', ['quarter to 11']], ['en', 'friday j', ['friday june 7', 'friday july 5']], ['nl', 'een week g', ['een week geleden']],
  ['tr', 'bir hafta ö', ['bir hafta önce']],
  // An article.
  ['en', 'end of the', ['end of the month', 'end of the week', 'end of the quarter', 'end of the year']],
  ['en', 'end of the m', ['end of the month']], ['en', 'on the 2', ['on the 2nd']], ['de', 'Ende des ', ['Ende des Monats']],
  // The form of a word depends on the one before.
  ['de', 'vor ', ['vor 2 Tagen', 'vor 2 Wochen']], ['de', 'vor einer', ['vor einer Woche', 'vor einer Stunde']],
  ['de', 'Freitag nächste', ['Freitag nächster Woche']], ['fr', 'il y a un ', ['il y a un jour', 'il y a un mois', 'il y a un an']],
  ['pt', 'daqui', ['daqui a 2 dias']], ['es', 'hace u', ['hace un día', 'hace una semana']],
  // Only what goes with an amount or a day.
  ['en', 'in 3 d', ['in 3 days', 'in 3 business days']], ['de', '17. M', ['17. Mai', '17. März']], ['pt', '17 de m', ['17 de maio', '17 de março']],
  ['en', 'tomorrow at 5', ['tomorrow at 5pm', 'tomorrow at 5am']],
  ['en', '15th of the ', ['15th of the month']], ['en', 'a week a', ['a week ago']], ['en', 'in ha', ['in half an hour']],
  ['en', 'third t', ['third tuesday of next month', 'third thursday of next month']], ['en', 'q', ['q1', 'q2', 'q3', 'q4']],
  ['en', 'start of the ', ['start of the month', 'start of the week']], ['de', 'erster Montag des ', ['erster Montag des Monats']],
  ['es-MX', 'mañana a las 9', ['mañana a las 9am']], ['pt', 'dia 15 do ', ['dia 15 do mês']],
  ['en', 'this w', ['this week', 'this weekend']], ['en', 'eo', ['eow', 'eom', 'eoy']], ['en', 'the last of ', ['the last of the month']],
  ['en', 'first monday of ', ['first monday of May', 'first monday of June']], ['en', 'wed, may 2', ['wed, may 22', 'wed, may 29']],
  ['en', 'lst week', ['last week']], ['en', 'this wek', ['this week']],
  // Counting on from a day, or within a span.
  ['es', 'dentro de 3', ['dentro de 3 días', 'dentro de 3 semanas', 'dentro de 3 meses']], ['es', 'dentro de dos ', ['dentro de dos días']],
  ['es', '3 días después del v', ['3 días después del viernes']], ['es', '2 semanas a partir del l', ['2 semanas a partir del lunes']],
  ['pt', 'dentro de 3 ', ['dentro de 3 dias', 'dentro de 3 semanas']], ['fr', '3 jours après v', ['3 jours après vendredi']],
  ['de', '3 Tage vor F', ['3 Tage vor Freitag']], ['it', '3 giorni dopo v', ['3 giorni dopo venerdì']],
  ['de', 'Mitte n', ['Mitte nächster Woche', 'Mitte nächsten Monats']],
  // Something else that four digits can be, and a word that lacks a letter.
  // Months after the day of a range, hours after "at", and the rest of numeric dates.
  ['es', 'a las 5 de ', ['a las 5 de la mañana', 'a las 5 de la tarde']], ['es', 'a las 17:', ['a las 17:00', 'a las 17:30']],
  ['de', 'um 17:', ['um 17:00']], ['en', 'at 17:', ['at 17:00']], ['en', '5/', ['5/16', '5/17']], ['en-GB', '17/', ['17/5', '17/6']],
  ['en', '2024-', ['2024-05-15', '2024-06-01']], ['en', '2024-0', ['2024-01-01', '2024-06-01']], ['en', '2024-05-2', ['2024-05-2', '2024-05-20']],
  // Numbers in words, which agree with the unit.
  ['en', 'in t', ['in two days', 'in three days', 'in two weeks']], ['de', 'in d', ['in drei Tagen']], ['pt', 'em d', ['em dois dias', 'em duas semanas']],
  // Words that decide what can follow.
  ['en', 'by ', ['by Friday', 'by tomorrow', 'by end of month']], ['it', 'entro ', ['entro venerdì', 'entro 2 settimane']],
  ['fr', "d'ici ", ["d'ici demain", "d'ici la fin du mois"]], ['fr', 'vendredi en ', ['vendredi en huit']],
  ['en', '0930', ['0930', '09:30']], ['en', 'tody', ['today']],
];

const RANGES: typeof DATES = [
  ['es', 'del 3 al 7 de ', ['del 3 al 7 de mayo', 'del 3 al 7 de junio']], ['es', 'del 3 de junio al 7 de ', ['del 3 de junio al 7 de junio']],
  ['es', 'hasta el 1 de ', ['hasta el 1 de junio']], ['pt', 'de 3 de junho a 7 de ', ['de 3 de junho a 7 de junho']], ['pt', 'até 1 de ', ['até 1 de junho']],
  ['de', 'vom 3', ['vom 3. bis 7. Juni']], ['fr', 'du 3 a', ['du 3 au 7 juin']], ['es', 'del 3', ['del 3 al 7 de junio']], ['pt', 'de 3 a', ['de 3 a 7 de junho']],
  ['de', 'von d', ['von dienstag bis Freitag']], ['nl', 'van d', ['van donderdag tot vrijdag']], ['en', 'mon - fri n', ['mon - fri next week']],
  ['en', 'first 3', ['first 3 days of May']], ['en', 'first we', ['first week of May', 'first weekend of May']], ['es', 'de 9 a 17h', ['de 9 a 17h']],
  ['en', 'in the l', ['in the last 7 days', 'in the last month']], ['en', 'within the ', ['within the next 7 days', 'within the next month']],
  ['de', 'innerhalb der ', ['innerhalb der nächsten 7 Tage']], ['es', 'en la última ', ['en la última semana']], ['it', "nell'", ["nell'ultima settimana"]],
  ['en', 'from tom', ['from tomorrow to Friday']], ['en', 'from j', ['from june to July']], ['en', 'week to', ['week to date']],
  ['en', '9 - ', ['9 - 5pm', '9 - tomorrow']], ['en', '9-5 f', ['9-5 friday']], ['en', '10pm - 2am f', ['10pm - 2am friday']],
  ['en', 'first h', ['first half of May', 'first half of the year']],
  ['pt', 'de junho a ', ['de junho a julho', 'de junho a agosto']], ['pt', 'de junho a agost', ['de junho a agosto']],
  ['pt', 'de segunda a ', ['de segunda a sexta-feira']], ['pt', 'de hoje a s', ['de hoje a sexta-feira', 'de hoje a sábado']],
  ['pt', '1/6 a ', ['1/6 a sexta-feira']], ['pt', 'até o dia ', ['até o dia 1 de maio']], ['pt', 'nos últimos ', ['nos últimos 2 dias']],
  ['de', 'in den letzten ', ['in den letzten 2 Tagen', 'in den letzten 2 Wochen']], ['de', 'in den letzten 7 ', ['in den letzten 7 Tagen']],
  ['de', 'seit dem ', ['seit dem 1. Juni']], ['de', 'vom 1.6. ', ['vom 1.6.', 'vom 1.6. bis Freitag']], ['de', '1.6.-', ['1.6.-Freitag']],
  ['es', 'entre el lunes ', ['entre el lunes y viernes']], ['es', 'primera q', ['primera quincena de mayo']],
  ['fr', 'entre le ', ['entre le vendredi et samedi', 'entre le lundi et le vendredi']], ['fr', 'dans les 7 ', ['dans les 7', 'dans les 7 prochains jours']],
  ['fr', 'du 1er juin ', ['du 1er juin', 'du 1er juin au vendredi']], ['fr', 'première q', ['première quinzaine de mai']],
  ['it', 'negli ultimi 7 ', ['negli ultimi 7 giorni']], ['nl', 'laatste 7 ', ['laatste 7 dagen']], ['tr', 'önümüzdeki 2 ', ['önümüzdeki 2 gün']],
  ['en', 'may 1 - ', ['may 1 - today', 'may 1 - tomorrow', 'may 1 - Friday']], ['en', 'last 24 ho', ['last 24 hours']],
  ['en', 'today u', ['today until tomorrow', 'today until Friday']], ['en', 'past ', ['past week', 'past month', 'past year']],
  ['en', 'rest of ', ['rest of the week']], ['en', 'from june 5 ', ['from june 5 to next month']],
  ['en', 'week of ', ['week of May 19', 'week of May 26']], ['en', 'year t', ['year to date']], ['en', 'first 3 days of ', ['first 3 days of May', 'first 3 days of June']],
  ['en', '2 weeks starting ', ['2 weeks starting today']], ['de', 'heute b', ['heute bis Freitag', 'heute bis morgen']],
  ['de', 'Juni bis ', ['Juni bis Juli', 'Juni bis August']], ['de', 'seit ', ['seit Freitag', 'seit 3 Tagen']],
  ['fr', 'depuis la ', ['depuis la semaine dernière']], ['fr', "jusqu'à ", ["jusqu'à vendredi", "jusqu'à samedi", "jusqu'à demain"]],
  ['es', 'desde el ', ['desde el viernes']], ['es', 'junio a ', ['junio a julio']], ['pt', 'até p', ['até a próxima semana', 'até o próximo mês']],
  ['it', 'fino al ', ['fino al prossimo mese']], ['tr', 'salıdan c', ['salıdan cumaya']], ['nl', 'vandaag tot ', ['vandaag tot morgen']],
];

const texts = (list: { text: string }[]) => list.map(({ text }) => text);

describe('completions', () => {
  it.each(DATES)('of a date in %s: "%s"', (locale, input, expected) => {
    const list = texts(engine({ locale }).suggest(input));
    for (const text of expected) expect(list).toContain(text);
    expect(list[0]).toBe(expected[0]);
  });

  it.each(RANGES)('of a range in %s: "%s"', (locale, input, expected) => {
    expect(texts(engine({ locale }).suggestRange(input))).toEqual(expect.arrayContaining(expected));
  });

  it.each([
    ['en', 'tomorrow at 5', /days|weeks/], ['en', 'in 3 d', /december/], ['en', 'last 7 d', /december/], ['en', 'on the 2', /the 2 days/],
    ['en', 'end of the m', /march|may/], ['en', 'may 13 - ', / in \d| ago/], ['en', 'may 13-', /-in \d| ago/], ['en', 'today u', /until$/],
    ['en', 'week of m', /mid/], ['de', 'seit d', /diese[rs]? /], ['de', 'vor ei', /ein Tag|eine Woche/], ['es', 'desde el ', /\d:/],
    ['es', 'desde la ', /el |las |lunes/], ['es', '17 de m', /mes|martes|mañana/], ['fr', 'depuis ', /depuis semaine/], ['de', 'Juni bis ', /bis Juni/],
    ['it', 'fino a ', /a prossim/], ['pt', 'até ', /até próxim/], ['es', 'del 3 al 7 de ', /hoy|mañana|viernes/], ['es', 'de 9 a 17h', /horas/],
    ['en', 'in t', /in this /], ['en', 'within the ', /friday|night|workday/i], ['en', 'by ', /last|this/], ['en', 'weekend a', /now|tonight|morning/],
    ['de', 'vom 3', /3 (?:Tage|Wochen)/], ['en', 'from 3', /days|weeks|May to/], ['de', 'in d', /diese|nächste Freitag/], ['it', 'negli ', /settimana|ora$/],
  ])('leave out what nobody would write in %s: "%s"', (locale, input, wrong) => {
    const dates = engine({ locale });
    for (const text of texts([...dates.suggest(input), ...dates.suggestRange(input)])) expect(text).not.toMatch(wrong);
  });

  it('are the same with a default time', () => {
    const [dates, plain] = [engine({ defaultTime: '09:00' }), engine()];
    for (const input of ['mon - ', 'may 20 - ', 'from mon to ', 'june 1-']) {
      expect(texts(dates.suggestRange(input))).toEqual(texts(plain.suggestRange(input)));
    }
    // "tomorrow 9am" is missing there, since "tomorrow" says the same.
    for (const input of ['5pm ', 'may 17 2', 'next ']) expect(texts(dates.suggest(input))).toEqual(texts(plain.suggest(input)));
  });

  it('write months the way they are written after a day', () => {
    const polish = engine({ locale: defineLocale({ tag: 'pl', phrases: ['{month}', '{d} {month}'] }) });
    expect(texts(polish.suggest('17 m'))).toContain('17 maja');
    expect(texts(polish.suggest('ma'))).toContain('maj');
  });

  it('do not need a string', () => {
    expect(texts(engine().suggest(null as never))).toEqual(texts(engine().suggest('')));
  });

  it('check the continuations of a locale', () => {
    expect(() => defineLocale({ tag: 'pl', continuations: { od: ['{day}'] } })).toThrow(/^continuations: "\{day\}"/);
  });
});
