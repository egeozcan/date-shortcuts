import { describe, expect, it } from 'vitest';
import { engine, random } from './helpers';

const TAGS = [
  'en', 'en-GB', 'en-AU', 'en-CA', 'en-IN', 'en-ZA', 'de', 'de-AT', 'de-CH', 'es', 'es-MX', 'es-AR', 'es-US', 'fr',
  'fr-CA', 'fr-CH', 'it', 'it-CH', 'nl', 'nl-BE', 'pt', 'pt-PT', 'tr',
];

describe('format', () => {
  it('writes dates the way the locale does', () => {
    const write = (locale: string, input = '5/17/2024') => {
      const iso = engine().parse(input).iso;
      const dates = engine({ locale });
      return dates.format(dates.parse(iso));
    };
    expect(write('en')).toBe('Fri, May 17, 2024');
    expect(write('en-GB')).toBe('Fri, 17 May 2024');
    expect(write('de')).toBe('Fr., 17. Mai 2024');
    expect(write('fr')).toBe('ven. 17 mai 2024');
    expect(write('tr')).toBe('17 May 2024 Cum');
    expect(write('en', '5/17/2024 5pm').replace(/\s/g, ' ')).toBe('Fri, May 17, 2024, 5:00 PM');
    expect(write('de', '5/17/2024 5pm')).toBe('Fr., 17. Mai 2024, 17:00');
  });

  it('has a long style', () => {
    const dates = engine();
    expect(dates.format(dates.parse('fri'), { style: 'long' })).toBe('Friday, May 17, 2024');
  });

  it('leaves out what both ends of a range have in common', () => {
    const dates = engine();
    const write = (input: string) => dates.format(dates.parseRange(input)).replace(/[\u202f\u2009]/g, ' ');
    expect(write('today')).toBe('Wed, May 15, 2024');
    expect(write('mon - fri')).toBe('Mon, May 20 – Fri, May 24, 2024');
    expect(write('12/28 - 1/3')).toBe('Sat, Dec 28, 2024 – Fri, Jan 3, 2025');
    expect(write('fri 9am - 5pm')).toBe('Fri, May 17, 2024, 9:00 AM – 5:00 PM');
  });

  it.each(TAGS)('writes only what it can read back: %s', (locale) => {
    const dates = engine({ locale });
    const { integer, pick } = random(5);
    const pad = (value: number) => String(value).padStart(2, '0');
    const day = (year: number) => `${year}-${pad(integer(1, 12))}-${pad(integer(1, 28))}`;
    const time = () => pick(['', `T${pad(integer(0, 23))}:${pad(integer(0, 59))}`, `T${pad(integer(0, 23))}:00:${pad(integer(1, 59))}`]);

    for (let i = 0; i < 150; i++) {
      // Other years could be a time, like 1730.
      const year = pick([integer(2400, 9998), integer(1900, 2198), integer(1950, 2080), 2024]);
      for (const style of ['short', 'long'] as const) {
        const date = dates.parse(day(year) + time());
        const text = dates.format(date, { style });
        expect([text, dates.safeParse(text)]).toEqual([text, { ok: true, value: date }]);

        const ends = [day(year), day(pick([year, year + 1]))].sort();
        const [a, b] = pick([['', ''], [`T${pad(integer(0, 11))}:30`, `T${pad(integer(12, 23))}:45`]]);
        const range = dates.parseRange(`${ends[0]}${a}/${pick([ends[0], ends[1]])}${b}`);
        const written = dates.format(range, { style });
        const back = dates.safeParseRange(written);
        expect([written, back.ok && back.value.iso]).toEqual([written, range.iso]);
      }
    }
  });
});

describe('hint', () => {
  const en = engine();

  it.each([
    ['today', 'today'], ['tomorrow', 'tomorrow'], ['yesterday', 'yesterday'], ['+5d', 'in 5 days'],
    ['+13d', 'in 13 days'], ['+3w', 'in 3 weeks'], ['3 weeks ago', '3 weeks ago'], ['+4m', 'in 4 months'],
    ['+3y', 'in 3 years'], ['+30min', 'in 30 minutes'], ['+3h', 'in 3 hours'], ['tomorrow 5pm', 'tomorrow'],
    ['now', 'this minute'],
  ])('%s is %s', (input, expected) => expect(en.hint(en.parse(input))).toBe(expected));

  it.each([
    ['today', '1 day'], ['last 7 days', '7 days'], ['mon - fri', '5 days'], ['9am - 5pm', '8 hours'],
    ['9:15 - 10:00', '45 minutes'], ['fri 5pm - sun 5pm', '2 days'], ['2024', '366 days'],
  ])('%s lasts %s', (input, expected) => expect(en.hint(en.parseRange(input))).toBe(expected));

  it('uses the language of the locale', () => {
    const de = engine({ locale: 'de' });
    expect(de.hint(de.parse('+3d'))).toBe('in 3 Tagen');
    expect(de.hint(de.parse('übermorgen'))).toBe('übermorgen');
    expect(de.hint(de.parseRange('letzte 7 Tage'))).toBe('7 Tage');
  });
});
