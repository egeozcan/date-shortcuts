/** Turns a locale into a table from what people type to what it means. */

import { dateSeparator, gregorian, isDayFirst, type DateOrder, type DayPart, type Locale, type Unit } from './locale';
import { fold, spell } from './text';

export type Relative = -2 | -1 | 0 | 1 | 2;
export type Edge = 'start' | 'middle' | 'end';

/** What a word or number means. The grammar only ever sees these, never the words of a language. */
export type Meaning =
  | { type: 'number'; value: number; digits: string }
  /** `weekday` is set if the word names one too: "quinta" is the fifth and Thursday in Portuguese. */
  | { type: 'ordinal'; value: number; digits?: true; weekday?: true }
  | { type: 'sign'; value: 1 | -1 }
  /** `padded` is set if the hour starts with a zero, and `comma` for "17,30", which is only a time after "at". */
  | { type: 'clock'; hour: number; minute: number; second: number; padded: boolean; comma?: true }
  /**
   * `dotted` is set for "5.10", which is a time after "at", and `dashed` for "9-5", which is a range after a day.
   * `unusual` ones have another separator than dates in the language usually have.
   */
  | { type: 'date'; year?: number; twoDigitYear?: boolean; month: number; day?: number; dotted?: true; dashed?: true; unusual?: true }
  | { type: 'isoWeek'; year: number; week: number; weekday?: number }
  | { type: 'instant'; instant: number }
  /**
   * Some words for units have another meaning, which decides where they can stand. `glued` ones only count right
   * after a number: "2a" is two years in Spanish, but "2 a 5" is a range. `mark` ones are also in `hourMark`,
   * and `at` ones in `at`. `clock` is set for "horas", which goes with times, too. `plural` is only set where the
   * phrases of the language say so: "{day|days}".
   */
  | { type: 'unit'; unit: Unit; short: boolean; glued?: true; mark?: true; at?: true; clock?: true; plural?: true; singular?: true; whole?: true }
  /** "calendar", "full" or "entire", as in "last 3 full months": those that a calendar shows, and not the last 90 days or so. */
  | { type: 'whole' }
  /** `unit` is set if the word is a unit too: "sett" is September or a week in Italian. */
  | { type: 'month'; month: number; unit?: true }
  /** The year in "May '25". */
  | { type: 'shortYear'; year: number }
  | { type: 'weekday'; weekday: number }
  | { type: 'relativeDay'; days: number }
  | { type: 'now' }
  /**
   * 2 is the one after the next. `coming` is the closest one ahead for days, and the next one for everything else.
   * A `rolling` one ends or begins now: "past month", "within the next month". `nearby` is set if the word can also be
   * about another date, as in the Turkish "1 hazirandan önceki cuma", the Friday before June 1.
   */
  | { type: 'relative'; value: Relative; coming?: true; rolling?: true; counts?: true; nearby?: true; following?: true }
  /** An `alone` one can stand before a unit without a number. */
  | { type: 'ago'; alone?: true }
  /** `suffix` words only come after an amount: "3 days later". `later` ones do not say "from now". */
  /** `article` is set for the Italian "entro il", which has one in it. */
  | { type: 'in'; suffix?: true; later?: true; within?: true; until?: true; by?: true; article?: true }
  | { type: 'before' }
  /** "2 weeks starting Monday". */
  | { type: 'starting' }
  /** "week ending Friday". */
  | { type: 'ending' }
  /** "for", as in "Friday for 3 days". */
  | { type: 'lasting' }
  /** `from` is set if the word also begins a range: "Friday from 2 to 4". */
  | { type: 'after'; from?: true }
  | { type: 'edge'; edge: Edge }
  /** "the first half of June". `unit` is set if the word says which half: "quinzaine", "Halbjahr". */
  | { type: 'half'; unit?: 'month' | 'year' }
  /** An edge and its period in one word: "eom". */
  | { type: 'periodEdge'; edge: Edge; unit: Unit }
  /** `part` is set for the parts of the day that an hour can go with: "9 in the evening". Noon and midnight are `twelve`. */
  /** `isDay` where the word means a day as well, like the Spanish "mañana". */
  | { type: 'time'; seconds: number; part?: true; twelve?: true; isDay?: true; isNight?: true }
  /** Minutes after or before a full hour: "half past", "y cuarto". */
  /** `isHalf` is set for the "half" in "a half hour", unlike the one in "2 and a half hours". */
  | { type: 'minutes'; value: number; isHalf?: true }
  /** What stands behind the hour and the minutes in Turkish: "5'i 10 geçe", "5'e 10 var". */
  | { type: 'minuteMark'; value: 1 | -1 }
  /** `seconds` is the time for "tomorrow am", where nothing says which hour. */
  | { type: 'meridiem'; pm: boolean; seconds?: number }
  | { type: 'hourMark' }
  | { type: 'quarterMark' }
  | { type: 'nthWorkday' }
  | { type: 'toDate'; unit: 'week' | 'month' | 'quarter' | 'year' }
  | { type: 'snap' }
  /** `isEnding` is set for the Turkish "9'dan 17'ye", where the numbers are hours. */
  /** `day` is set where only a day can follow, unlike an hour: the French "au". */
  /** `onDay` is set for words with the article of a day: "du" and "au" in "du 17 au soir au 20 au matin". */
  | { type: 'to'; isEnding?: true; day?: true; onDay?: true }
  | { type: 'from'; onDay?: true }
  | { type: 'and' }
  /** The "zum" in "in der Nacht zum Samstag", which begins on Friday. */
  | { type: 'eve' }
  | { type: 'since'; orFrom?: true; onDay?: true }
  /** `at` is set if only a time can follow: "hasta las". */
  /** `dative` is set for endings that only hours have in front of "until": the Turkish "5'e kadar". Days are "5'ine kadar". */
  | { type: 'until'; at?: true; by?: true; dative?: true; onDay?: true }
  /**
   * `at` marks words that a time follows, `on` those that a day follows, and `and` those that only join amounts:
   * "1 year and 2 months". `to` is set if the same word also connects a range, such as the French "à", and `mark` for
   * dots and commas. `ending` is set for endings that mean "from", such as the Turkish "-dan". `latest` words include all
   * of a period, unlike "by June", and `hourly` ones are articles that only hours have: the Italian "le" in "dopo le 17".
   */
  | { type: 'filler'; latest?: true; hourly?: true; at?: true; to?: true; on?: true; and?: true; by?: true; mark?: true; ending?: true; day?: true; onDay?: true; dative?: 'ending' | 'until' };

/** A shortcut of the user: text in the same language, or a function that returns such text. */
export type Shortcut = string | ((context: { today: string }) => string);

export interface Vocabulary {
  /** Folded phrase to its possible meanings, most likely first. */
  phrases: Map<string, Meaning[]>;
  /** The meanings of each spelling, for phrases that only differ in their accents: "št" and "st" in Slovak. */
  spellings: Map<string, Map<string, Meaning[]>>;
  shortcuts: Map<string, Shortcut>;
  /** Shortcuts that need the accent on their first word: the Portuguese "à 1" is an hour, and "a 1" goes on until a day. */
  accented: Set<string>;
  /** Length of the longest phrase or shortcut. */
  longest: number;
  ordinalSuffixes: string[];
  ordinalDot: boolean;
  order: DateOrder;
  hour12: boolean;
  /** Order of day and month in dates that do not start with the year. */
  shortOrder: 'dmy' | 'mdy';
  /** What stands between the numbers of such a date: "/", "." or "-". */
  separator: string;
  /** What stands before the fraction of a number. */
  decimal: string;
  /** Whether a number after a month is a day, as in "May 24". Elsewhere it can be a year: "Mai 24". */
  dayAfterMonth: boolean;
  /** Whether a dot follows the year: "1. lipnja 2024." */
  yearDot: boolean;
}

/** An hour can go with these: "8 in the evening". Noon and midnight are times of their own. */
const PARTS = new Set<DayPart>(['morning', 'afternoon', 'evening', 'night']);

/** Abbreviations that work in every language. */
export const UNIVERSAL: Record<string, Meaning> = {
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
  const spellings: Vocabulary['spellings'] = new Map();

  const add = (words: readonly string[] | undefined, meaning: Meaning | ((folded: string) => Meaning)) => {
    for (const word of words ?? []) {
      const folded = fold(word.trim());
      if (!folded) continue;
      const spelling = spell(word.trim());
      for (const [form, written] of new Map([[folded, spelling], [folded.replace(/-/g, ' '), spelling.replace(/-/g, ' ')]])) {
        const meanings = phrases.get(form) ?? [];
        let value = typeof meaning === 'function' ? meaning(form) : meaning;
        const same = meanings.find((known) => JSON.stringify(known) === JSON.stringify(value));
        if (same) value = same;
        else meanings.push(value);
        phrases.set(form, meanings);
        const known = spellings.get(form) ?? new Map<string, Meaning[]>();
        spellings.set(form, known.set(written, [...(known.get(written) ?? []), value]));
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
  locale.weekdays.forEach((names, weekday) => add(withDots(names), { type: 'weekday', weekday }));
  const units = new Set(Object.values(locale.units).flat().map(fold));
  locale.months.forEach((names, i) =>
    add(withDots(names), (form) => ({ type: 'month', month: i + 1, ...(units.has(form) && { unit: true }) })),
  );
  add(words.hourMark, { type: 'hourMark' });
  const folded = (...lists: (string[] | undefined)[]) => new Set(lists.flatMap((list) => (list ?? []).map(fold)));
  const small = folded(words.to, words.from, words.and, words.at, words.on, words.filler);
  // "12 Uhr am Montag" is noon in German.
  const [am, pm] = meridiems(locale.tag);
  const isFree = (word: string) => !small.has(fold(word));
  add([...(words.am ?? []), ...['am', 'a.m.', 'a. m.', am].filter(isFree)], (form) => ({ type: 'meridiem', pm: false, ...(form.length > 1 && { seconds: times.morning }) }));
  add([...(words.pm ?? []), ...['pm', 'p.m.', 'p. m.', pm].filter(isFree)], (form) => ({ type: 'meridiem', pm: true, ...(form.length > 1 && { seconds: times.afternoon }) }));
  const marks = folded(words.hourMark);
  const ats = folded(words.at);
  const clocks = folded(words.hours);
  const [singulars, plurals] = formsOf(locale.phrases);
  const wholes = [...folded(words.whole)];
  for (const [unit, names] of Object.entries(locale.units) as [Unit, string[]][]) {
    add(names, (form) => ({
      type: 'unit',
      unit,
      short: form.length === 1,
      ...(form.length === 1 && small.has(form) && !marks.has(form) && { glued: true }),
      ...(marks.has(form) && { mark: true }),
      ...(ats.has(form) && { at: true }),
      ...(clocks.has(form) && { clock: true }),
      ...(plurals.has(form) && { plural: true }),
      ...(singulars.has(form) && { singular: true }),
      // "calendar months" and "Kalendermonate". A calendar day is a day like any other.
      ...(unit !== 'day' && wholes.some((word) => form !== word && form.startsWith(word)) && { whole: true }),
    }));
  }
  add(words.whole, { type: 'whole' });
  add([...(words.quarterMark ?? []), 'q'], { type: 'quarterMark' });
  add(words.nthWorkday, { type: 'nthWorkday' });
  // "last" stands before a number: "May last 3 days" are three days of May, and "el mes pasado 3 días" are not.
  const templates = [...locale.phrases, ...locale.rangePhrases, ...Object.entries(locale.continuations).flatMap(([head, list]) => list.map((next) => `${head} ${next}`))];
  const counting = new Set(templates.flatMap((template) => fold(/^(.*\S) \{n\}/.exec(template)?.[1] ?? '').split(' ').slice(-1)));
  // The Turkish "önceki" comes from "önce", and "sonraki" from "sonra".
  const nearby = words.from?.length ? [] : [...folded(words.ago, words.later)];
  const followings = folded(words.following);
  const relative = (value: Relative, flags: { coming?: true; rolling?: true } = {}) =>
    (form: string): Meaning => ({
      type: 'relative', value, ...flags, ...(followings.has(form) && { following: true }), ...(counting.has(form.split(' ').at(-1)!) && { counts: true }), ...(nearby.some((word) => form.split(' ').at(-1)! !== word && form.split(' ').at(-1)!.startsWith(word)) && { nearby: true }),
    });
  // "in the last month" is up to now, but "in the last week of June" is not.
  add(words.past, relative(-1, { rolling: true }));
  add(words.ahead, relative(1, { rolling: true }));
  add(words.next, relative(1));
  add(words.coming, relative(1, { coming: true }));
  add(words.afterNext, { type: 'relative', value: 2 });
  add(words.last, relative(-1));
  add(words.beforeLast, { type: 'relative', value: -2 });
  add(words.this, { type: 'relative', value: 0 });
  // Several languages have one word for "ago" and "before". "Before" needs something to follow, so try it first.
  add(words.before, { type: 'before' });
  const froms = folded(words.from);
  add(words.after, (form) => ({ type: 'after', ...(froms.has(form) && { from: true }) }));
  add(words.eve, { type: 'eve' });
  add(words.starting, { type: 'starting' });
  add(words.ending, { type: 'ending' });
  add(words.lasting, { type: 'lasting' });
  // The Italian "prima settimana" is the first week, and not a week ago.
  const firsts = folded(locale.ordinals.flat());
  add(words.ago, (form) => ({ type: 'ago', ...(!firsts.has(form) && { alone: true }) }));
  const withins = folded(words.within);
  const untils = folded(words.until);
  const bys = folded(words.by);
  // "entro" and "entro il", "dentro de" and "dentro do".
  const hasArticle = (form: string) => [...folded(words.in)].some((other) => other !== form && other.length <= form.length && other.split(' ')[0] === form.split(' ')[0]);
  add(words.in, (form) => ({ type: 'in', ...(withins.has(form) && { within: true }), ...(withins.has(form) && hasArticle(form) && { article: true }), ...(untils.has(form) && { until: true }), ...(bys.has(form) && { by: true }) }));
  const nows = [...folded(words.now)];
  add(words.later, (form) => ({
    type: 'in', suffix: true, ...(withins.has(form) && { within: true }), ...(!nows.some((now) => form.split(' ').includes(now)) && { later: true }),
  }));
  add(words.start, { type: 'edge', edge: 'start' });
  add(words.middle, { type: 'edge', edge: 'middle' });
  add(words.end, { type: 'edge', edge: 'end' });
  add(words.half, { type: 'half' });
  add(words.halfMonth, { type: 'half', unit: 'month' });
  add(words.halfYear, { type: 'half', unit: 'year' });
  const weekdays = folded(...locale.weekdays);
  locale.ordinals.forEach((names, i) =>
    add(names, (form) => ({ type: 'ordinal', value: i + 1, ...(weekdays.has(form) && { weekday: true }) })),
  );
  locale.numbers.forEach((names, i) => add(names, { type: 'number', value: i + 1, digits: '' }));
  // Without its accents, the Turkish "geçe" is the word for the night, too.
  add(words.minutesPast, { type: 'minuteMark', value: 1 });
  add(words.minutesTo, { type: 'minuteMark', value: -1 });
  for (const [part, names] of Object.entries(locale.dayParts) as [DayPart, string[]][]) {
    const days = folded(words.tomorrow);
    add(names, (form) => ({ type: 'time', seconds: times[part], ...(PARTS.has(part) ? { part: true } : { twelve: true }), ...(days.has(form) && { isDay: true }), ...(part === 'night' && { isNight: true }) }));
  }
  for (const [phrase, value] of Object.entries(locale.minutes)) add([phrase], { type: 'minutes', value, ...(words.half?.includes(phrase) && { isHalf: true as const }) });
  const articles = folded(words.onDay);
  const onDay = (form: string) => articles.has(form) && { onDay: true as const };
  const openly = folded(words.sinceOrFrom);
  add([...(words.since ?? []), ...(words.sinceOrFrom ?? [])], (form) => ({ type: 'since', ...(openly.has(form) && { orFrom: true }), ...onDay(form) }));
  const datives = [...untils].filter((form) => form.startsWith("'"));
  add(words.until, (form) => ({ type: 'until', ...(ats.has(form) && { at: true }), ...(datives.includes(form) && { dative: true }), ...onDay(form) }));
  add(words.from, (form) => ({ type: 'from', ...onDay(form) }));
  const ands = words.and && [...words.and, '&'];
  add(ands, { type: 'and' });
  const days = folded(words.untilDay);
  add(words.to, (form) => ({ type: 'to', ...(form.startsWith("'") && { isEnding: true }), ...(days.has(form) && { day: true }), ...onDay(form) }));
  const tos = folded(words.to);
  // "hasta las 18" is never just at six.
  add(words.at?.filter((word) => !untils.has(fold(word))), (form) => ({ type: 'filler', at: true, ...(tos.has(form) && { to: true }) }));
  add(words.on, { type: 'filler', on: true });
  add(ands, { type: 'filler', and: true });
  const latest = folded(words.latest);
  add([...(words.by ?? []), ...(words.latest ?? [])], (form) => ({ type: 'until', ...(!latest.has(form) && { by: true }), ...(ats.has(form) && { at: true }), ...onDay(form) }));
  add([...(words.by ?? []), ...(words.latest ?? [])].filter((word) => !ats.has(fold(word))), (form) => ({ type: 'filler', by: true, ...(latest.has(form) && { latest: true }) }));
  const ons = folded(words.on);
  add(words.filler?.filter((word) => !ons.has(fold(word))), (form) => ({
    type: 'filler', ...((tos.has(form) && tos.has(`'${form}`)) || (form.startsWith("'") && tos.has(form)) ? { ending: true } : {}), ...(ats.has(form) && { hourly: true }), ...(days.has(form) && { day: true }), ...onDay(form),
    // "'e" is the ending of "'e kadar".
    ...(datives.includes(form) ? { dative: 'until' as const } : datives.some((word) => word.startsWith(`${form} `)) && { dative: 'ending' as const }),
  }));
  for (const [word, meaning] of Object.entries(UNIVERSAL)) add([word], meaning);
  for (const { word, at } of smallWords(locale.tag)) {
    // "kl." and "kl".
    for (const form of [word, word.replace(/\.$/, '')]) {
      const known = phrases.get(fold(form));
      // A word that a language gave another meaning to is still the one before an hour: the Romanian "la" and "la 14:30".
      if (!known) add([form], at ? { type: 'filler', at } : { type: 'filler' });
      else if (at && !known.some((meaning) => 'at' in meaning && meaning.at)) {
        const plain = known.find((meaning) => meaning.type === 'filler' && Object.keys(meaning).length === 1);
        if (plain) Object.assign(plain, { at });
        else add([form], { type: 'filler', at });
      }
    }
  }

  const allShortcuts = new Map<string, Shortcut>();
  const accented = new Set<string>();
  for (const [name, value] of [...Object.entries(locale.shortcuts), ...Object.entries(shortcuts)]) {
    const folded = fold(name.trim());
    if (!folded) throw new TypeError('shortcuts: a shortcut needs a name.');
    if (typeof value !== 'string' && typeof value !== 'function') {
      throw new TypeError(`shortcuts: "${name}" must be a string or a function that returns one.`);
    }
    if (typeof value === 'string' && !value.trim()) throw new TypeError(`shortcuts: "${name}" stands for nothing.`);
    allShortcuts.set(folded, value);
    if (/^[^\0-\x7f] /.test(name)) accented.add(folded);
    else accented.delete(folded);
  }

  let longest = 0;
  for (const phrase of [...phrases.keys(), ...allShortcuts.keys()]) longest = Math.max(longest, phrase.length);

  for (const [form, known] of spellings) if (known.size === 1) spellings.delete(form);

  return {
    phrases,
    spellings,
    shortcuts: allShortcuts,
    accented,
    longest,
    ordinalSuffixes: [...locale.ordinalSuffixes, 'º', 'ª'].map(fold).sort((a, b) => b.length - a.length),
    ordinalDot: locale.ordinalDot,
    order: locale.order,
    hour12: locale.hour12,
    separator: dateSeparator(locale.tag),
    decimal: decimalSeparator(locale.tag),
    dayAfterMonth: locale.phrases.some((phrase) => /\{month\} \{d\}/.test(phrase)),
    yearDot: hasYearDot(locale.tag),
    shortOrder: locale.order === 'ymd' ? (isDayFirst(locale.tag) ? 'dmy' : 'mdy') : locale.order,
  };
}

function decimalSeparator(tag: string): string {
  return new Intl.NumberFormat(tag, { numberingSystem: 'latn' }).formatToParts(0.5).find(({ type }) => type === 'decimal')?.value ?? '.';
}

/** The words that only stand in front of a bar in "{day|days}", and those that only stand behind one. */
function formsOf(phrases: readonly string[]): [singulars: Set<string>, plurals: Set<string>] {
  const pairs = phrases.flatMap((phrase) => [...phrase.matchAll(/\{([^|{}]+)\|([^{}]+)\}/g)]);
  const ones = pairs.map(([, one]) => fold(one!));
  const others = pairs.flatMap(([, , forms]) => forms!.split('|').map(fold));
  const without = (forms: string[], excluded: string[]) => new Set(forms.filter((form) => !excluded.includes(form)));
  return [without(ones, others), without(others, ones)];
}

/** What Intl puts between the parts of a date, so that it can be read back: "1 januari 2024 kl. 17:05". */
function smallWords(tag: string): { word: string; at: boolean }[] {
  const parts = new Intl.DateTimeFormat(gregorian(tag), {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).formatToParts(0);
  return parts.flatMap(({ type, value }, i) =>
    type === 'literal'
      ? (value.match(/\p{L}[\p{L}\p{M}]*\.?/gu) ?? []).map((word) => ({ word, at: parts[i + 1]?.type === 'hour' }))
      : [],
  );
}

/** The names of the halves of the day, as Intl writes them. */
function meridiems(tag: string): [am: string, pm: string] {
  const format = new Intl.DateTimeFormat(gregorian(tag), { hour: 'numeric', hourCycle: 'h12', timeZone: 'UTC' });
  const name = (hour: number) =>
    format.formatToParts(hour * 3_600_000).find(({ type }) => type === 'dayPeriod')?.value ?? 'am';
  const [am, pm] = [name(9), name(21)];
  // Some languages have more than two of them, which are parts of the day.
  return am === name(1) && pm === name(13) ? [am, pm] : ['am', 'pm'];
}

function hasYearDot(tag: string): boolean {
  const parts = new Intl.DateTimeFormat(gregorian(tag), { year: 'numeric', month: 'long', day: 'numeric' }).formatToParts(0);
  return parts[parts.findIndex(({ type }) => type === 'year') + 1]?.value.startsWith('.') ?? false;
}

/** Adds "Sa." to "Samstag" and "Sa". Whether an abbreviation ends with a dot is a matter of taste in most languages. */
function withDots(names: readonly string[]): readonly string[] {
  const longest = Math.max(...names.map((name) => name.length));
  const short = names.filter((name) => name.length <= 4 && name.length < longest);
  return [...names, ...short.map((name) => `${name}.`)];
}
