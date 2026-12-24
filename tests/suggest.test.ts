import { describe, expect, it } from 'vitest';
import type { DateShortcuts, Suggestion } from '../src/index';
import { engine, random } from './helpers';

const en = engine();
const texts = (suggestions: Suggestion[]) => suggestions.map(({ text }) => text);

describe('suggest', () => {
  it('offers useful dates before anything is typed', () => {
    const suggestions = en.suggest('');
    expect(suggestions).toHaveLength(8);
    expect(suggestions[0]).toMatchObject({
      text: 'today', completion: '', label: 'Wed, May 15, 2024', hint: 'today', result: { iso: '2024-05-15' },
    });
    expect(texts(suggestions)).toContain('tomorrow');
  });

  it.each([
    ['t', 'today', 'oday'],
    ['tom', 'tomorrow', 'orrow'],
    ['TOM', 'TOMorrow', 'orrow'],
    ['fri', 'friday', 'day'],
    ['next f', 'next friday', 'riday'],
    ['next', 'next Friday', ' Friday'],
    ['3', '3', ''],
    ['3 d', '3 days', 'ays'],
    ['1 d', '1 day', 'ay'],
    ['in 3', 'in 3 days', ' days'],
    ['in three w', 'in three weeks', 'eeks'],
    ['+3', '+3d', 'd'],
    ['eom -', 'eom -1d', '1d'],
    ['end of', 'end of month', ' month'],
    ['5p', '5pm', 'm'],
    ['5:3', '5:30pm', '0pm'],
    ['tomorrow 5', 'tomorrow 5pm', 'pm'],
    ['tomorrow m', 'tomorrow morning', 'orning'],
    ['jun', 'june', 'e'],
    ['5/17/', '5/17/2024', '2024'],
    ['5/17', '5/17/2024', '/2024'],
  ])('completes "%s" to "%s"', (input, text, completion) => {
    expect(en.suggest(input)[0]).toMatchObject({ text, completion });
  });

  it('does not offer what still waits for a time', () => {
    const texts = (input: string) => engine().suggest(input).map(({ text }) => text);
    expect(texts('tomorrow at')).toEqual(['tomorrow at 9am', 'tomorrow at 12pm', 'tomorrow at 5pm']);
    expect(texts('tomorrow at 5')[0]).toBe('tomorrow at 5pm');
  });

  it('offers years behind a day and a month', () => {
    expect(texts(en.suggest('june 5 2'))).toEqual(expect.arrayContaining(['june 5 2pm', 'june 5 2024', 'june 5 2025']));
  });

  it('finds words in the middle of a phrase', () => {
    expect(texts(en.suggest('friday'))).toContain('last Friday');
    expect(texts(en.suggest('month'))).toContain('end of month');
    expect(texts(en.suggest('end next mon'))[0]).toBe('end of next month');
    expect(en.suggest('month')[0]!.completion).toBe('');
  });

  it('forgives typing mistakes, but only when nothing else fits', () => {
    expect(texts(en.suggest('tommorow'))[0]).toBe('tomorrow');
    expect(texts(en.suggest('nxet week'))[0]).toBe('next week');
    expect(texts(en.suggest('wendesday'))[0]).toBe('Wednesday');
    expect(texts(en.suggest('monday'))).not.toContain('Sunday');
    expect(en.suggest('xyzzy')).toEqual([]);
  });

  it('puts the weekday that comes soonest first', () => {
    expect(texts(en.suggest('')).filter((text) => /^\w+day$/.test(text) && text !== 'today')).toEqual(['Friday']);
    expect(engine({ now: new Date('2024-05-18T10:00:00Z') }).suggest('next ')[0]!.text).toBe('next Monday');
  });

  it('respects the limit', () => {
    expect(en.suggest('', { limit: 3 })).toHaveLength(3);
    expect(en.suggest('', { limit: 0 })).toEqual([]);
    expect(en.suggest('', { limit: 30 }).length).toBeGreaterThan(20);
  });

  it('never repeats a result', () => {
    for (const input of ['', 't', 'next', '3', 'fri', 'end']) {
      const results = en.suggest(input, { limit: 50 }).map(({ result }) => result.iso);
      expect(new Set(results).size).toBe(results.length);
    }
  });

  it('works in other languages', () => {
    const first = (locale: string, input: string) => engine({ locale }).suggest(input)[0]!.text;
    expect(first('de', 'näch')).toBe('nächsten Freitag');
    expect(first('de', 'naech')).toMatch(/^nächste/);
    expect(first('de', 'mor')).toBe('morgen');
    expect(first('de', 'in 3 t')).toBe('in 3 tagen');
    expect(first('de', 'morgen 17')).toBe('morgen 17:00');
    expect(first('fr', 'apr')).toBe('après-demain');
    expect(first('fr', 'dem')).toBe('demain');
    expect(first('es', 'man')).toBe('manana');
    expect(first('it', 'dom')).toMatch(/^dom/);
    expect(first('nl', 'over 2 w')).toBe('over 2 weken');
    expect(first('pt', 'amanh')).toBe('amanhã');
    expect(first('tr', 'yar')).toBe('yarın');
    expect(first('tr', '3 g')).toMatch(/^3 gün/);
  });
});

describe('suggestRange', () => {
  it('offers useful ranges before anything is typed', () => {
    expect(texts(en.suggestRange(''))).toEqual(expect.arrayContaining(['this week', 'last 7 days', 'this month']));
  });

  it.each([
    ['last 1', 'last 1 day', ' day'],
    ['last 10 d', 'last 10 days', 'ays'],
    ['this m', 'this month', 'onth'],
    ['mon - f', 'mon - friday', 'riday'],
    ['mon-f', 'mon-friday', 'riday'],
    ['mon to f', 'mon to friday', 'riday'],
    ['mon..f', 'mon..friday', 'riday'],
    ['since mo', 'since monday', 'nday'],
    ['9am - 5', '9am - 5pm', 'pm'],
    ['mon -', 'mon - today', ' today'],
  ])('completes "%s" to "%s"', (input, text, completion) => {
    expect(en.suggestRange(input)[0]).toMatchObject({ text, completion });
  });

  it('describes the length', () => {
    expect(en.suggestRange('last 7')[0]).toMatchObject({ label: 'Thu, May 9 – Wed, May 15, 2024', hint: '7 days' });
  });
});

/** What makes completion trustworthy: a suggestion is never anything but valid input for its own result. */
function check(dates: DateShortcuts, input: string): void {
  const typed = input.trimStart();
  for (const suggestion of dates.suggest(input)) {
    expect([input, suggestion.text, dates.safeParse(suggestion.text)]).toEqual([
      input, suggestion.text, { ok: true, value: suggestion.result },
    ]);
    if (suggestion.completion) expect(suggestion.text).toBe(typed + suggestion.completion);
  }
  for (const suggestion of dates.suggestRange(input)) {
    expect([input, suggestion.text, dates.safeParseRange(suggestion.text)]).toEqual([
      input, suggestion.text, { ok: true, value: suggestion.result },
    ]);
    if (suggestion.completion) expect(suggestion.text).toBe(typed + suggestion.completion);
  }
}

describe.each(['en', 'en-GB', 'de', 'es', 'fr', 'it', 'nl', 'pt', 'tr'])('every suggestion in %s', (locale) => {
  const dates = engine({ locale });

  it('can be parsed, whatever was typed', () => {
    const { integer, pick } = random(6);
    const { phrases, rangePhrases, months, weekdays } = dates.locale;
    const plain = [...phrases, ...rangePhrases].map((phrase) =>
      phrase
        .replace(/\{weekday[^}]*\}/, pick(weekdays)[0]!)
        .replace('{month}', pick(months)[0]!)
        .replace(/\{[nd]\}/, String(integer(1, 31)))
        .replace(/\{([^|]*)\|([^}]*)\}/, '$2'),
    );
    for (let i = 0; i < 120; i++) {
      const phrase = pick(plain);
      check(dates, phrase.slice(0, integer(0, phrase.length)) + pick(['', '', ' ', ' - ', ' 5', ' +', '.', '-']));
    }
    for (const input of ['5', '17', '5/', '5/1', '17.', '17.5', '17.5.', '2024-', '2024-05', '+', '-', '+1', '5:', '..', '20']) {
      check(dates, input);
    }
  });

  it('is reached letter by letter', () => {
    // Typing the start of any suggestion must keep the suggestion, or something that begins the same way.
    for (const { text } of dates.suggest('', { limit: 12 })) {
      for (let length = 1; length <= text.length; length++) {
        const typed = text.slice(0, length);
        expect([typed, dates.suggest(typed, { limit: 60 }).some((s) => s.text.startsWith(typed))]).toEqual([typed, true]);
      }
    }
  });
});
