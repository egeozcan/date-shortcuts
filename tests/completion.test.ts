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
  // Something else that four digits can be, and a word that lacks a letter.
  ['en', '0930', ['0930', '09:30']], ['en', 'tody', ['today']],
];

const RANGES: typeof DATES = [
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
    ['it', 'fino a ', /a prossim/], ['pt', 'até ', /até próxim/],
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
