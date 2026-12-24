/** Turns a locale into a table from what people type to what it means. */

import type { DateOrder, DayPart, Locale, Unit } from './locale';
import { fold } from './text';

export type Edge = 'start' | 'end';

/** What a word or number means. The grammar only ever sees these, never the words of a language. */
export type Meaning =
  | { type: 'number'; value: number; digits: string }
  | { type: 'ordinal'; value: number }
  | { type: 'sign'; value: 1 | -1 }
  /** `padded` is set if the hour starts with a zero. */
  | { type: 'clock'; hour: number; minute: number; second: number; padded: boolean }
  | { type: 'date'; year?: number; twoDigitYear?: boolean; month: number; day?: number }
  | { type: 'isoWeek'; year: number; week: number; weekday?: number }
  | { type: 'instant'; instant: number }
  | { type: 'unit'; unit: Unit; short: boolean }
  | { type: 'month'; month: number }
  | { type: 'weekday'; weekday: number }
  | { type: 'relativeDay'; days: number }
  | { type: 'now' }
  | { type: 'relative'; value: -1 | 0 | 1 }
  | { type: 'ago' }
  | { type: 'in' }
  | { type: 'before' }
  | { type: 'after' }
  | { type: 'edge'; edge: Edge }
  /** An edge and its period in one word: "eom". */
  | { type: 'periodEdge'; edge: Edge; unit: Unit }
  | { type: 'time'; seconds: number }
  | { type: 'meridiem'; pm: boolean }
  | { type: 'hourMark' }
  | { type: 'quarterMark' }
  | { type: 'nthWorkday' }
  | { type: 'toDate'; unit: 'week' | 'month' | 'quarter' | 'year' }
  | { type: 'snap' }
  | { type: 'to' }
  | { type: 'from' }
  | { type: 'and' }
  | { type: 'since' }
  | { type: 'until' }
  /** `at` marks words that a time follows. */
  | { type: 'filler'; at?: true };

/** A shortcut of the user: text in the same language, or a function that returns such text. */
export type Shortcut = string | ((context: { today: string }) => string);

export interface Vocabulary {
  /** Folded phrase to its possible meanings, most likely first. */
  phrases: Map<string, Meaning[]>;
  shortcuts: Map<string, Shortcut>;
  /** Length of the longest phrase or shortcut. */
  longest: number;
  ordinalSuffixes: string[];
  ordinalDot: boolean;
  order: DateOrder;
}

/** Abbreviations that work in every language. */
const UNIVERSAL: Record<string, Meaning> = {
  sow: { type: 'periodEdge', edge: 'start', unit: 'week' },
  eow: { type: 'periodEdge', edge: 'end', unit: 'week' },
  som: { type: 'periodEdge', edge: 'start', unit: 'month' },
  eom: { type: 'periodEdge', edge: 'end', unit: 'month' },
  soq: { type: 'periodEdge', edge: 'start', unit: 'quarter' },
  eoq: { type: 'periodEdge', edge: 'end', unit: 'quarter' },
  soy: { type: 'periodEdge', edge: 'start', unit: 'year' },
  eoy: { type: 'periodEdge', edge: 'end', unit: 'year' },
  sod: { type: 'periodEdge', edge: 'start', unit: 'day' },
  eod: { type: 'periodEdge', edge: 'end', unit: 'day' },
  wtd: { type: 'toDate', unit: 'week' },
  mtd: { type: 'toDate', unit: 'month' },
  qtd: { type: 'toDate', unit: 'quarter' },
  ytd: { type: 'toDate', unit: 'year' },
  '@': { type: 'filler', at: true },
};

export type Times = Record<DayPart, number>;

export function createVocabulary(locale: Locale, shortcuts: Record<string, Shortcut>, times: Times): Vocabulary {
  const phrases = new Map<string, Meaning[]>();

  const add = (words: readonly string[] | undefined, meaning: Meaning | ((folded: string) => Meaning)) => {
    for (const word of words ?? []) {
      const folded = fold(word.trim());
      if (!folded) continue;
      for (const form of new Set([folded, folded.replace(/-/g, ' ')])) {
        const meanings = phrases.get(form) ?? [];
        const value = typeof meaning === 'function' ? meaning(form) : meaning;
        if (!meanings.some((known) => JSON.stringify(known) === JSON.stringify(value))) meanings.push(value);
        phrases.set(form, meanings);
      }
    }
  };

  // The order below matters where a word has several meanings: the grammar tries them first to last.
  const { words } = locale;
  add(words.now, { type: 'now' });
  add(words.today, { type: 'relativeDay', days: 0 });
  add(words.tomorrow, { type: 'relativeDay', days: 1 });
  add(words.yesterday, { type: 'relativeDay', days: -1 });
  add(words.dayAfterTomorrow, { type: 'relativeDay', days: 2 });
  add(words.dayBeforeYesterday, { type: 'relativeDay', days: -2 });
  locale.weekdays.forEach((names, weekday) => add(withDots(names, locale), { type: 'weekday', weekday }));
  locale.months.forEach((names, i) => add(withDots(names, locale), { type: 'month', month: i + 1 }));
  add(words.hourMark, { type: 'hourMark' });
  add([...(words.am ?? []), 'am', 'a.m.', 'a. m.'], { type: 'meridiem', pm: false });
  add([...(words.pm ?? []), 'pm', 'p.m.', 'p. m.'], { type: 'meridiem', pm: true });
  for (const [unit, names] of Object.entries(locale.units) as [Unit, string[]][]) {
    add(names, (form) => ({ type: 'unit', unit, short: form.length === 1 }));
  }
  add([...(words.quarterMark ?? []), 'q'], { type: 'quarterMark' });
  add(words.nthWorkday, { type: 'nthWorkday' });
  add(words.next, { type: 'relative', value: 1 });
  add(words.last, { type: 'relative', value: -1 });
  add(words.this, { type: 'relative', value: 0 });
  // Several languages have one word for "ago" and "before". "Before" needs something to follow, so try it first.
  add(words.before, { type: 'before' });
  add(words.after, { type: 'after' });
  add(words.ago, { type: 'ago' });
  add(words.in, { type: 'in' });
  add(words.start, { type: 'edge', edge: 'start' });
  add(words.end, { type: 'edge', edge: 'end' });
  locale.ordinals.forEach((names, i) => add(names, { type: 'ordinal', value: i + 1 }));
  locale.numbers.forEach((names, i) => add(names, { type: 'number', value: i + 1, digits: '' }));
  for (const [part, names] of Object.entries(locale.dayParts) as [DayPart, string[]][]) {
    add(names, { type: 'time', seconds: times[part] });
  }
  add(words.since, { type: 'since' });
  add(words.until, { type: 'until' });
  add(words.from, { type: 'from' });
  add(words.and, { type: 'and' });
  add(words.to, { type: 'to' });
  add(words.at, { type: 'filler', at: true });
  add(words.filler, { type: 'filler' });
  for (const [word, meaning] of Object.entries(UNIVERSAL)) add([word], meaning);

  const allShortcuts = new Map<string, Shortcut>();
  for (const [name, value] of [...Object.entries(locale.shortcuts), ...Object.entries(shortcuts)]) {
    const folded = fold(name.trim());
    if (!folded) throw new TypeError('A shortcut needs a name.');
    if (typeof value !== 'string' && typeof value !== 'function') {
      throw new TypeError(`The shortcut "${name}" must be a string or a function that returns one.`);
    }
    allShortcuts.set(folded, value);
  }

  let longest = 0;
  for (const phrase of [...phrases.keys(), ...allShortcuts.keys()]) longest = Math.max(longest, phrase.length);

  return {
    phrases,
    shortcuts: allShortcuts,
    longest,
    ordinalSuffixes: [...locale.ordinalSuffixes, 'º'].map(fold).sort((a, b) => b.length - a.length),
    ordinalDot: locale.ordinalDot,
    order: locale.order,
  };
}

/** Adds "Sa." to "Samstag" and "Sa" where abbreviations are written like that. */
function withDots(names: readonly string[], { abbreviationDot }: Locale): readonly string[] {
  if (!abbreviationDot) return names;
  const longest = Math.max(...names.map((name) => name.length));
  const short = names.filter((name) => name.length <= 4 && name.length < longest);
  return [...names, ...short.map((name) => `${name}.`)];
}
