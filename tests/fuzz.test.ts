import { describe, expect, it } from 'vitest';
import { DateShortcutError } from '../src/index';
import { engine, random } from './helpers';

const PIECES = [
  '1', '2', '12', '31', '99', '2024', '1730', '20240517', '0', '-', '+', '..', '.', ',', '/', ':', ' ', ' ', ' ', '@',
  '–', 'º', 'ß', 'İ', 'ı', '\u0301', '\u202f', '😀', '\0', '(', '"', 'e', 'x',
];

describe('no input whatsoever', () => {
  it.each(['en', 'de', 'es', 'fr', 'it', 'nl', 'pt', 'tr'])('throws anything but a DateShortcutError: %s', (locale) => {
    const dates = engine({ locale, timeZone: 'Europe/Berlin' });
    const { integer, pick } = random(7);
    const { words, units, months, weekdays, numbers, ordinals, dayParts, minutes, shortcuts } = dates.locale;
    const vocabulary = [
      ...Object.values(words).flat(), ...Object.values(units).flat(), ...months.flat(), ...weekdays.flat(),
      ...numbers.flat(), ...ordinals.flat(), ...Object.values(dayParts).flat(), ...Object.keys(minutes), ...Object.keys(shortcuts),
      'eom', 'soq', 'ytd', 'eod', 'sod',
    ];
    for (let i = 0; i < 4000; i++) {
      const input = Array.from({ length: integer(1, 7) }, () =>
        pick([() => pick(PIECES), () => pick(vocabulary), () => ` ${pick(vocabulary)} `])(),
      ).join('');
      for (const parse of [() => dates.parse(input), () => dates.parseRange(input)]) {
        try {
          const result = parse();
          const { start, end, until } = result.kind === 'range' ? result : { start: result, end: result, until: result.date };
          expect([input, start.date <= until, end.date <= until, start.iso.slice(0, 10) <= end.iso.slice(0, 10)]).toEqual([
            input, true, true, true,
          ]);
          // The ISO form is a valid input for the same result.
          const again = result.kind === 'range' ? dates.parseRange(result.iso) : dates.parse(result.iso);
          expect([input, again.iso]).toEqual([input, result.iso]);
        } catch (error) {
          if (!(error instanceof DateShortcutError)) throw error;
          expect([input, error.index >= 0, error.index + error.length <= input.length]).toEqual([input, true, true]);
        }
      }
      if (i % 20 === 0) expect(Array.isArray(dates.suggest(input)) && Array.isArray(dates.suggestRange(input))).toBe(true);
    }
    // Thousands of inputs take a few seconds on a slow machine.
  }, 30_000);

  it('takes long, even if it is made to be ambiguous', () => {
    const inputs = [
      'm '.repeat(40), '1 '.repeat(100), '1m'.repeat(40), 'mar '.repeat(20), '1-'.repeat(60), '- '.repeat(60),
      'a '.repeat(40), 'to '.repeat(30), 'mon to '.repeat(12), '1 m - '.repeat(12), '9'.repeat(200), '+1d'.repeat(26),
    ];
    for (const locale of ['en', 'es', 'fr']) {
      const dates = engine({ locale });
      for (const input of inputs) {
        const started = performance.now();
        dates.safeParse(input);
        dates.safeParseRange(input);
        dates.suggest(input);
        dates.suggestRange(input);
        expect([input, performance.now() - started < 1500]).toEqual([input, true]);
      }
    }
  });
});
