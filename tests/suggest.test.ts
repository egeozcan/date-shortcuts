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
    expect(texts(en.suggest('end next mo'))).toContain('end next month');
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
    expect(first('es', 'man')).toBe('mañana');
    expect(first('de', 'ma')).toBe('mai');
    expect(engine({ locale: 'es' }).suggest('mana')[0]!.completion).toBe('na');
    expect(first('it', 'dom')).toMatch(/^dom/);
    expect(first('nl', 'over 2 w')).toBe('over 2 weken');
    expect(first('pt', 'amanh')).toBe('amanhã');
    expect(first('tr', 'yar')).toBe('yarın');
    expect(first('tr', '3 g')).toMatch(/^3 gün/);
  });
});

describe('what comes first', () => {
  const list = (locale: string, input: string) => texts(engine({ locale }).suggest(input));

  it.each([
    // Something that is complete stays as it is.
    ['de', 'letzter Freitag im Monat', 'letzter Freitag im Monat'],
    ['nl', 'laatste dag van de maand', 'laatste dag van de maand'],
    ['tr', 'yarın', 'yarın'],
    // After a day comes a month.
    ['es', '17 de ma', '17 de mayo'],
    ['fr', 'le 17 ma', 'le 17 mai'],
    ['fr', 'vendredi 17 ma', 'vendredi 17 mai'],
    ['it', '17 ma', '17 maggio'],
    ['pt', '17 de ma', '17 de maio'],
    ['nl', 'vrijdag 17 me', 'vrijdag 17 mei'],
    // After a week comes a day of it.
    ['de', 'nächste Woche Mon', 'nächste Woche Montag'],
    ['fr', 'lundi de la s', 'lundi de la semaine prochaine'],
    ['es', 'último día del m', 'último día del mes'],
    ['pt', 'último dia do mê', 'último dia do mês'],
    // Words that depend on the gender.
    ['de', 'in einer', 'in einer Woche'],
    ['es', 'en una', 'en una semana'],
    ['fr', 'dans une', 'dans une semaine'],
    ['it', 'tra una', 'tra una settimana'],
    ['pt', 'em uma', 'em uma semana'],
    ['it', 'la p', 'la prossima settimana'],
    ['es', 'la p', 'la próxima semana'],
    ['fr', 'la p', 'la semaine prochaine'],
    // Small words on their own.
    ['de', 'am', 'am Freitag'],
    ['de', 'Ende des', 'Ende des Monats'],
    ['de', 'übermorgen u', 'übermorgen um 9:00'],
    ['fr', 'le', 'le vendredi'],
    ['es', 'el', 'el viernes'],
    ['it', 'domani all', 'domani alle 9:00'],
    ['nl', 'over e', 'over een dag'],
    ['pt', 'na', 'na sexta-feira'],
    // Numbers.
    ['en', 'in 2', 'in 2 days'],
    ['en', 'in 20', 'in 20 days'],
    ['en', '5/5/198', '5/5/1980'],
    ['en', 'midn', 'midnight'],
    ['fr', 'ce soir à 2', 'ce soir à 2:00'],
  ])('in %s, "%s" leads to "%s"', (locale, input, text) => {
    expect(list(locale, input)[0]).toBe(text);
  });

  it('spells what it completes', () => {
    expect(list('de', '17. Ma')).toEqual(expect.arrayContaining(['17. Mai', '17. März']));
    expect(list('fr', 'demain à')).toContain('demain après-midi');
    expect(list('fr', 'deb')[0]).toBe('début du mois');
  });

  it('offers no times after an unfinished phrase', () => {
    expect(list('en', 'first monday of ').join()).not.toMatch(/of \d/);
    expect(list('en', 'may 17 ').join()).not.toMatch(/days|weeks/);
  });

  it('looks back where dates are in the past', () => {
    const past = texts(engine({ prefer: 'past' }).suggest('', { limit: 30 }));
    expect(past).toEqual(expect.arrayContaining(['today', 'yesterday', 'last week']));
    expect(past).not.toContain('tomorrow');
  });
});

describe('suggestRange', () => {
  it.each([
    ['2pm - ', ['2pm - 3pm', '2pm - 4pm']],
    ['fri 5pm - ', ['fri 5pm - 6pm', 'fri 5pm - 7pm']],
    ['tomorrow 2-', ['tomorrow 2-3pm', 'tomorrow 2-4pm']],
    ['2pm - 3', ['2pm - 3pm']],
    ['10pm - 6a', ['10pm - 6am']],
    ['from ', ['from Monday to Friday']],
    ['from m', ['from monday to Friday']],
    ['between ', ['between Monday and Friday']],
  ])('ends "%s" with something likely', (input, expected) => {
    expect(texts(en.suggestRange(input)).slice(0, expected.length)).toEqual(expected);
  });

  it('keeps the start where it is', () => {
    for (const { result } of en.suggestRange('may 20 -')) expect(result.start.iso).toBe('2024-05-20');
  });

  it('offers useful ranges before anything is typed', () => {
    expect(texts(en.suggestRange(''))).toEqual(expect.arrayContaining(['this week', 'last 7 days', 'this month']));
  });

  it.each([
    ['last 1', 'last 14 days', '4 days'],
    ['last 10 d', 'last 10 days', 'ays'],
    ['this m', 'this month', 'onth'],
    ['mon - f', 'mon - friday', 'riday'],
    ['mon-f', 'mon-friday', 'riday'],
    ['mon to f', 'mon to friday', 'riday'],
    ['mon..f', 'mon..friday', 'riday'],
    ['since mo', 'since monday', 'nday'],
    ['9am - 5', '9am - 5pm', 'pm'],
    ['mon -', 'mon - Friday', ' Friday'],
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
    // The part behind the cursor goes with what was typed, even without its accents.
    if (suggestion.completion) expect([typed, dates.safeParse(typed + suggestion.completion)]).toEqual([typed, { ok: true, value: suggestion.result }]);
  }
  for (const suggestion of dates.suggestRange(input)) {
    expect([input, suggestion.text, dates.safeParseRange(suggestion.text)]).toEqual([
      input, suggestion.text, { ok: true, value: suggestion.result },
    ]);
    if (suggestion.completion) expect([typed, dates.safeParseRange(typed + suggestion.completion)]).toEqual([typed, { ok: true, value: suggestion.result }]);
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
