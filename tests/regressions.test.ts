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

describe('suggestions', () => {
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
    expect(texts(en.suggestRange('9am -')).slice(0, 2)).toEqual(['9am - 12pm', '9am - 5pm']);
    expect(texts(en.suggestRange('fri 9 to '))[0]).toBe('fri 9 to 12pm');
  });

  it('respect accents where they are typed', () => {
    const de = engine({ locale: 'de' });
    expect(texts(de.suggest('mä'))[0]).toBe('märz');
    expect(texts(de.suggest('ma'))[0]).toBe('mai');
    expect(texts(de.suggest('heute in 14 ta'))[0]).toBe('heute in 14 tage');
  });
});
