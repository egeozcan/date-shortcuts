import { describe, expect, it } from 'vitest';
import { createDateShortcuts } from '../src/index';
import { engine, read } from './helpers';

const en = engine();
const texts = (suggestions: { text: string }[]) => suggestions.map(({ text }) => text);

describe('an hour that happens twice', () => {
  // On November 3, 2024, clocks in New York went back from 2:00 to 1:00.
  const at = (iso: string) => createDateShortcuts({ timeZone: 'America/New_York', now: new Date(iso) });

  it.each(['2024-11-03T05:30:00Z', '2024-11-03T06:30:00Z'])('can be read back at %s', (iso) => {
    const dates = at(iso);
    const now = dates.parse('now');
    expect(now.date.toISOString()).toBe(new Date(iso).toISOString());
    expect(at('2024-01-01T00:00:00Z').parse(now.iso).date).toEqual(now.date);
  });
});

describe('options', () => {
  it('take tags with Unicode extensions', () => {
    expect(engine({ locale: 'de-DE-u-hc-h12' }).parse('morgen').iso).toBe('2024-05-16');
    expect(engine({ locale: 'en-u-ca-buddhist-nu-arab' }).format(en.parse('may 17'))).toContain('2024');
  });

  it('name themselves in their errors', () => {
    expect(() => engine({ shortcuts: { x: '' } })).toThrow(/^shortcuts:/);
    expect(() => engine({ shortcuts: { '': 'today' } })).toThrow(/^shortcuts:/);
    expect(() => engine({ timeZone: 'Mars/Base' })).toThrow(/^timeZone:/);
    expect(() => engine({ min: '2024-06-01', max: '2024-05-01' })).toThrow(/^min:.* is after max/);
  });

  it('may have a fixed maximum that has passed', () => {
    expect(read(engine({ min: 'today', max: '2024-01-01' }), 'today')).toBe('too_late');
  });

  it('keep holidays from an iterator for copies', () => {
    const dates = engine({ holidays: new Set(['2024-05-16']).values() });
    expect(read(dates, '+1bd')).toBe('2024-05-17');
    expect(read(dates.with({ prefer: 'past' }), '+1bd')).toBe('2024-05-17');
  });
});

describe('an abbreviation with a dot', () => {
  it('is no workday on a Saturday', () => {
    const now = new Date('2024-05-18T10:00:00Z');
    expect(read(engine({ now }), 'in 5 min.')).toBe('2024-05-18T10:05');
    expect(read(engine({ now, locale: 'de' }), 'in 5 Min.')).toBe('2024-05-18T10:05');
    expect(read(engine({ now, locale: 'es' }), 'en 2 sem.')).toBe('2024-06-01');
    // The dot after anything else still moves it.
    expect(read(engine({ now }), 'today.')).toBe('2024-05-17');
  });
});

describe('suggestions', () => {
  it.each([
    ['en', 'from ', 'from Monday to Friday'], ['en', 'from fri to ', 'from fri to Saturday'], ['en', 'mon - ', 'mon - Friday'],
    ['en', 'between 9', 'between 9am and 5pm'], ['en', '3-5 d', '3-5 days'], ['en', 'tomorrow f', 'tomorrow from 9am to 5pm'],
    ['es', 'del lunes al ', 'del lunes al viernes'], ['es', 'de lunes a ', 'de lunes a viernes'], ['es', 'hasta el ', 'hasta el viernes'],
    ['es', 'de las 9 a las ', 'de las 9 a las 17:00'], ['fr', 'du lundi au ', 'du lundi au vendredi'], ['fr', "jusqu'au ", "jusqu'au mois prochain"],
    ['it', 'dal lunedì al ', 'dal lunedì al venerdì'], ['it', 'da lunedì a ', 'da lunedì a venerdì'], ['pt', 'das 9 às ', 'das 9 às 17:00'],
    ['de', 'von Montag bis ', 'von Montag bis Freitag'], ['nl', 'van maandag tot ', 'van maandag tot vrijdag'], ['tr', 'pazartesi - ', 'pazartesi - Cuma'],
  ])('continue a range in %s: "%s"', (locale, input, expected) => {
    expect(texts(engine({ locale }).suggestRange(input))).toContain(expected);
  });

  it('do not mix up the articles', () => {
    const [es, fr, it] = ['es', 'fr', 'it'].map((locale) => engine({ locale }));
    for (const text of texts(es!.suggestRange('hasta el '))) expect(text).not.toMatch(/ el (?:est|la |hoy|\d+:)/);
    for (const text of texts(fr!.suggestRange('du lundi au '))) expect(text).not.toMatch(/ au (?:ce|la |l'|demain|semaine|année|\d+:)/);
    for (const text of texts(it!.suggestRange('dal lunedì al '))) expect(text).not.toMatch(/ al (?:domenica|oggi|prossima|quest|\d+:)/);
  });

  it.each([
    ['tomorow 5pm', 'tomorrow 5pm'], ['5pm f', '5pm friday'], ['first monday of ', 'first monday of next month'], ['15th of ', '15th of May'],
    ['tomorrow at ', 'tomorrow at 9am'], ['this ', 'this morning'], ['in 3 b', 'in 3 business days'],
  ])('continue "%s" with "%s"', (input, expected) => {
    expect(texts(en.suggest(input))[0]).toBe(expected);
  });

  it.each([
    ['next week f', 'next week friday'], ['first monday of j', 'first monday of june'], ['a week from f', 'a week from friday'],
    ['3 days before e', '3 days before end of month'], ['on f', 'on friday'], ['next f', 'next friday'],
    ['tomorrow m', 'tomorrow morning'],
  ])('complete "%s" to "%s"', (input, expected) => {
    const [first] = en.suggest(input);
    expect(first).toMatchObject({ text: expected, completion: expected.slice(input.length) });
  });

  it.each(['tbd', 'none', 'due', 'mark', 'n/a', 'asap', 'whenever'])('do not make a date out of "%s"', (input) => {
    expect(en.suggest(input)).toEqual([]);
  });

  it('do not turn days into amounts', () => {
    for (const input of ['june 10-14', 'may 17-1', '2024-5']) {
      expect(texts(en.suggest(input)).filter((text) => /\d-\d+\s?(?:[dwmy]|days|weeks)$/.test(text))).toEqual([]);
      expect(texts(en.suggestRange(input)).filter((text) => /\d-\d+\s?(?:[dwmy]|days|weeks)$/.test(text))).toEqual([]);
    }
  });

  it('put the finished text first', () => {
    expect(texts(en.suggest('monday'))[0]).toBe('monday');
    expect(texts(en.suggest('mon'))[0]).toBe('monday');
  });

  it('end a time with a time', () => {
    expect(texts(en.suggestRange('9am -')).slice(0, 2)).toEqual(['9am - 5pm', '9am - 12pm']);
    expect(texts(en.suggestRange('fri 9 to '))[0]).toBe('fri 9 to 5pm');
  });

  it('respect accents where they are typed', () => {
    const de = engine({ locale: 'de' });
    expect(texts(de.suggest('mä'))[0]).toBe('märz');
    expect(texts(de.suggest('ma'))[0]).toBe('mai');
    expect(texts(de.suggest('heute in 14 ta'))[0]).toBe('heute in 14 tagen');
  });
});

describe('an engine', () => {
  it('can be taken apart', () => {
    const { parse, safeParse, parseRange, safeParseRange, suggest, suggestRange, format, hint, with: copy } = engine();
    expect(parse('tomorrow').iso).toBe('2024-05-16');
    expect(safeParse('tomorrow').ok && safeParseRange('mon - fri').ok).toBe(true);
    expect(parseRange('mon - fri').iso).toBe('2024-05-20/2024-05-24');
    expect(suggest('tom')[0]!.text).toBe('tomorrow');
    expect(suggestRange('this w')[0]!.text).toBe('this week');
    expect(format(parse('may 17'))).toContain('May 17');
    expect(hint(parse('tomorrow'))).toBe('tomorrow');
    expect(copy({ locale: 'de' }).parse('morgen').iso).toBe('2024-05-16');
  });

  it('reads results that went through JSON', () => {
    for (const result of [en.parse('tomorrow 5pm'), en.parseRange('mon - fri')]) {
      const copy = JSON.parse(JSON.stringify(result)) as typeof result;
      expect(en.format(copy)).toBe(en.format(result));
      expect(en.hint(copy)).toBe(en.hint(result));
    }
  });

  it('takes options that are undefined', () => {
    const options: { min?: string } = {};
    expect(engine({ min: options.min, prefer: undefined, defaultTime: undefined }).parse('tomorrow').iso).toBe('2024-05-16');
  });
});

describe('invisible characters', () => {
  it.each(['\u200emay 17\u200f', 'may\u200b 17', 'm\u00aday 17', '\ufeffmay 17', '\u2066may 17\u2069'])('are ignored: %j', (input) => {
    expect(read(en, input)).toBe('2024-05-17');
  });

  it('are counted in the position of an error', () => {
    const result = en.safeParse('\u200emay 17 xyz');
    expect(!result.ok && [result.error.index, result.error.length]).toEqual([8, 3]);
  });
});

it('shows a whole emoji in an error', () => {
  const result = en.safeParse('tomorrow 😀');
  expect(!result.ok && [result.error.message, result.error.index, result.error.length]).toEqual(['"😀" is not part of a date.', 9, 2]);
});

it('writes the first of a month like a French date', () => {
  const fr = engine({ locale: 'fr' });
  expect(fr.format(fr.parse('1er juin'))).toMatch(/1er juin/);
  expect(fr.format(fr.parse('2 juin'))).toMatch(/2 juin/);
});
