/**
 * Completion. Candidates are generated generously, from the phrases of the locale and from patterns for
 * numbers, and then every one of them has to pass the parser. That is why no suggestion can ever be invalid.
 */

import { fromEpochDay, isoWeekStart, isoWeekYear, mod, toEpochDay, weekdayOf, type EpochDay } from './calendar';
import type { Locale, Unit } from './locale';
import { editDistance, fold } from './text';
import type { DateResult, RangeResult, Suggestion, SuggestOptions } from './types';
import { UNIVERSAL, type Meaning, type Vocabulary } from './vocabulary';
import { DAY_MS } from './zone';

export type Mode = 'date' | 'range';

type Result = DateResult | RangeResult;

/** One consistent view of the engine: all candidates of a call are read at the same "now". */
export interface Session {
  today: EpochDay;
  now: number;
  /** The first day that is allowed, if it is still to come, and the last one, if it has been. */
  first: EpochDay | null;
  last: EpochDay | null;
  /** Whether a date is more likely to be in the past, as a date of birth is. */
  isPast: boolean;
  /** The month of today, 1 to 12, and its year. */
  month: number;
  year: number;
  /** The current hour, 0 to 23. */
  hour: number;
  /** Returns null for anything that is not a valid result. */
  read(text: string, mode: Mode): Result | null;
  /** The day of a date with a time, as an ISO date, where times are not allowed. */
  dayOf(text: string): string | null;
  format(result: Result): string;
  hint(result: Result): string;
}

interface Candidate {
  text: string;
  cost: number;
  /** Phrases that only differ in the weekday or month; they should not crowd out everything else. */
  group?: string;
  /** Restricts what the text may be read as, where another reading would be a surprise. */
  accept?: (result: Result) => boolean;
  /** The month that it ends with. */
  month?: number;
}

interface Phrase {
  template: string;
  /** Position in the list of the locale, which says how useful the phrase is. */
  index: number;
  weekday?: number;
  month?: number;
  /** One of the shorthands of the locale, which only stand on their own. */
  isShorthand?: boolean;
  /** The second weekday of "from {weekday} to {until}". */
  last?: number;
}

/** What the finished part of the input ends with, which says what is likely to come next. */
type Context = 'number' | 'month' | 'week' | 'small' | 'unit' | 'time' | 'other';

interface Amount {
  value: number;
  /** As it was typed: "3" or "three". */
  text: string;
  isDefault?: true;
}

/** A text in the ways that it is compared. */
interface Forms {
  folded: string;
  squashed: string;
  list: string[];
}

const DEFAULT_AMOUNT: Amount = { value: 2, text: '2', isDefault: true };
const DEFAULT_RANGE_AMOUNT: Amount = { value: 3, text: '3', isDefault: true };

const COST = {
  accent: 0.3, punctuation: 0.1, skip: 1, skipFiller: 0.2, inside: 0.6, inexact: 1, fuzzy: 4, continuation: 3,
} as const;
/** How much later the second weekday or month comes compared to the next phrase in the list. */
const EXPANSION_STEP = 12;
const MAX_PER_GROUP = 2;
const MAX_LENGTH = 80;
/** How many words the unfinished part at the end can have; "last Friday of the next month" has six. */
const MAX_TAIL_WORDS = 8;
/** Upper bound for the candidates that are parsed in one call. */
const MAX_READS = 120;
/** How many words of the vocabulary are tried with everything that can follow them. */
const MAX_CONTINUED = 8;
/** More than all phrases of a language with a few different numbers in them. */
const MAX_FORMS = 4000;
/** "5000 days" is allowed, but nobody needs to have it completed. */
const MAX_AMOUNT = 999;
/** The keys next to those of "am" and "pm". */
const SLIPS = { am: /^(?:[qswz]m|a[nkj])$/, pm: /^(?:[ol]m|p[nkj])$/ };
/** "du le vendredi" and "de el viernes": the two words are written as one. */
const UNCONTRACTED =
  /(?:^|\s)(?:(?:de|a|à|jusqu'à|di|da|em|en(?! el )|du|au|del|al|dal|do|ao|no) (?:le|les|el|il|i|gli|o|os) |(?:du|au|del|al|dal|do|da|ao|no) (?:la |a |as |l'))/iu;
/** "from Monday" goes to Friday, and "from Friday" to Sunday. */
const lastWeekday = (first: number): number => (first === 0 ? 4 : first < 5 ? 5 : 0);
/** Ends with an article, which hours do not take: "au 9:00". */
const AFTER_ARTICLE = /(?:^|\s|')(?:du|au|del|al|dal|do|ao|no|le|el|il|o|the) $/iu;
/** Words with an article in them, which agree with what follows: "la semana", but "el mes". Those that go together share a line. */
const ARTICLES: Record<string, string[]> = {
  de: ['der', 'die', 'das', 'den', 'des', 'zur', 'dem im am zum vom beim'],
  es: ['el del al', 'la', 'los', 'las'],
  fr: ['le du au', 'la', 'les aux'],
  it: ['il del al dal nel', 'lo dello allo dallo nello', 'la della alla dalla nella', 'i dei ai dai nei', 'gli degli agli dagli negli', 'le delle alle dalle nelle'],
  nl: ['het'],
  pt: ['o do ao no', 'os dos aos nos', 'as nas', 'da na'],
};
/** What says which half of the day an hour is in: the morning, the afternoon and the evening. */
const PARTS_AFTER_HOUR: Record<string, [string, string, string]> = {
  de: ['morgens', 'nachmittags', 'abends'],
  es: ['de la mañana', 'de la tarde', 'de la noche'],
  fr: ['du matin', "de l'après-midi", 'du soir'],
  it: ['di mattina', 'del pomeriggio', 'di sera'],
  nl: ["'s ochtends", "'s middags", "'s avonds"],
  pt: ['da manhã', 'da tarde', 'da noite'],
};
/** Languages where "this" and "next" agree with what comes after them. */
const INFLECTED = /^(?:de|es|fr|it|pt)/;
/** Waits for an article before a noun: "17 de mes pasado" is wrong. */
const BEFORE_ARTICLE = /(?:^|\s)(?:de|di) $/iu;
/** Articles that names of months do not have: "end of the March", "Ende des März". */
const BEFORE_NOUN = /(?:^|\s)(?:the|der|dem|des|das|die|het|la|las|los|les) $/iu;
/** Only a period can follow after these: "15th of the ", "erster Montag des ", "fin du ", "fim da ". */
const BEFORE_PERIOD = /\S\s+(?:of the|des|du|del|della|dello|do|da|van de|van het) $/iu;
/** These have an article in them, which hours do not take: "vom Montag", but "von 9 bis 17 Uhr". */
const CONTRACTED = /^(?:du|vom|del|dal|dalla|dall'|do|da)$/;
/** "im Monatsende" is wrong, unlike "im Monat". */
/** "la quinzaine de août" and "fin de avril" lack an apostrophe. */
const UNELIDED = /(?:^|\s)(?:de|le|la|jusque) [aeiouyàâéèêh]/iu;
/** "menos cuarto" and "moins le quart" come after the hour. */
const MINUS = /^(?:menos|moins|meno)$/;
/** Lengths that people ask for, by what they begin with: "last 1" is on its way to "last 14 days". */
const COMMON_AMOUNTS: Partial<Record<Unit, readonly number[]>> = {
  day: [30, 14, 90, 60, 10, 28], month: [12, 18, 24], hour: [24, 48, 12], minute: [30, 15, 45],
};
const BEFORE_EDGE = /(?:^|\s)im $/iu;
/** Prepositions and articles that do not go together in a language, although each can be read. */
const UNGRAMMATICAL: Record<string, RegExp> = {
  de: /(?:^|\s)(?:von|ab|bis|seit|vor|nach) (?:erster|zweiter|dritter|letzter)(?!\S)/iu,
  es: /(?:^|\s)de (?:a|aquí)(?!\S)/iu,
  fr: /(?:^|\s)(?:(?<=\S )au cours|la fin (?!d(?:$|e$|e |'|u$|u |es$|es ))\S|à (?:reste|l'année|la semaine)(?!\S))/iu,
  it: /(?:^|\s)alla fine (?!d|settimana)/iu,
  nl: /(?:^|\s)het (?:laatste|volgende|afgelopen|komende) (?!uur|jaar|weekend|kwartaal|half)/iu,
  pt: /(?:^|\s)\p{L}+-\d/iu,
};
/** An end that moves the start further than this belongs to another range: "May 20 - " is no "May 20 to today". */
const MAX_MOVE = 100 * DAY_MS;

/** Words between other words. */
const SMALL_WORDS = new Set<Meaning['type']>(['to', 'from', 'and', 'since', 'until']);

const SHIFT_UNITS: readonly Unit[] = ['day', 'week', 'month', 'year', 'workday', 'hour', 'minute'];

export class Suggester {
  private readonly weekdays: string[];
  private readonly months: string[];
  /** As they are written after a day, which is another form in some languages: "maj", but "17 maja". */
  private readonly monthsOfDays: string[];
  private readonly plural: Intl.PluralRules;
  /** "one", "few" and "many", in the order in which counting reaches them. */
  private readonly pluralCategories: Intl.LDMLPluralRule[] = [];
  private readonly phrases: Record<Mode, Phrase[]>;
  /** All of them, folded, in the singular and in the plural. */
  private readonly beginnings: string[];
  /** What can follow certain words, by those words, the longest first. */
  private readonly continuations: { key: string; written: string; phrases: Phrase[] }[];
  private readonly forms = new Map<string, Forms>();
  private readonly rendered = new Map<Phrase, string>();
  /** What follows small words within the phrases: "month" and "week" after "of the". */
  private readonly periods = new Map<string, Set<string>>();
  /** What follows articles within the phrases: "semana" and "próxima" after "la". */
  private readonly nouns = new Map<string, Set<string>>();
  /** "this" and "next" with the weekdays that they agree with: "este 6". */
  private readonly agreeing = new Set<string>();
  /** Whether a month needs a small word after "end": "fin de mayo", but "Ende Mai". */
  private readonly needsOf: boolean;
  /** Whether small words lose their vowel before another one: "d'août". */
  private readonly elides: boolean;
  private readonly hasArticles: boolean;

  constructor(
    private readonly locale: Locale,
    private readonly vocabulary: Vocabulary,
    shortcutNames: readonly string[],
  ) {
    this.weekdays = displayNames(locale, 'weekday');
    this.months = displayNames(locale, 'month');
    this.monthsOfDays = displayNames(locale, 'month', { day: 'numeric' });
    this.plural = new Intl.PluralRules(locale.tag);
    for (let i = 1; i <= 100; i++) {
      const category = this.plural.select(i);
      if (!this.pluralCategories.includes(category)) this.pluralCategories.push(category);
    }
    const edges = locale.phrases.filter((phrase) => /^\p{L}+ (?:\p{L}+ )?\{month\}$/u.test(phrase) && this.has(words(phrase)[0]!, 'edge'));
    this.needsOf = edges.length > 0 && edges.every((phrase) => phrase.split(' ').length > 2);
    this.elides = locale.tag.startsWith('fr');
    this.hasArticles = /^(?:en|de|es|fr|it|nl|pt|tr|ca|gl|oc)(?![a-z])/i.test(locale.tag);
    const dates = [...shortcutNames, ...locale.phrases];
    // "la 1" is only there to be understood.
    const shorthands = Object.keys(locale.shortcuts).filter((name) => !/^\S+ \d+$/.test(name)).map((template, i): Phrase => ({
      template, index: dates.length + i, isShorthand: true,
    }));
    const all = [...dates, ...locale.rangePhrases];
    this.beginnings = [...new Set([0, 1, 2, 3, 4, 5].flatMap((form) => all.map((phrase) => fold(withForm(phrase, form)))))];
    this.continuations = Object.entries(locale.continuations)
      .map(([head, phrases]) => ({ key: fold(head), written: lower(head), phrases: expand(phrases) }))
      .sort((a, b) => b.key.length - a.key.length);
    for (const articles of ARTICLES[locale.tag.slice(0, 2)] ?? []) {
      const after = new Set<string>();
      for (const article of articles.split(' ')) this.nouns.set(article, after);
    }
    const continued = Object.entries(locale.continuations).flatMap(([head, phrases]) => phrases.map((phrase) => `${head} ${phrase}`));
    for (const phrase of [...all, ...continued]) {
      for (const [, word, days] of phrase.matchAll(/(?<!\bder )(?<!\S)(\S+) \{weekday(?::([\d,]+))?[^}]*\}/gu)) {
        for (const day of days?.split(',') ?? [0, 1, 2, 3, 4, 5, 6]) this.agreeing.add(`${fold(word!)} ${day}`);
      }
    }
    for (const phrase of [...all, ...continued]) {
      phrase.split(' ').forEach((word, i, list) => {
        // The German "der nächste Freitag" says nothing about "nach der nächsten Woche".
        if (i > (locale.tag.startsWith('de') ? 1 : 0)) this.nouns.get(fold(list[i - 1]!))?.add(fold(word));
      });
    }
    for (const phrase of locale.phrases) {
      const [, small, rest] = /\s(of the|des|du|del|della|dello|do|da|van de|van het) ([^{}]+)$/iu.exec(phrase) ?? [];
      const [first = ''] = words(rest ?? '');
      if (!small || !(this.has(first, 'unit') || this.has(first, 'relative'))) continue;
      const list = this.periods.get(fold(small)) ?? new Set();
      this.periods.set(fold(small), list.add(rest!));
    }
    this.phrases = {
      date: [...expand(dates), ...shorthands],
      range: expand([...shortcutNames, ...locale.rangePhrases, ...locale.phrases]),
    };
  }

  suggest<T extends Result>(input: string, mode: Mode, session: Session, options: SuggestOptions = {}): Suggestion<T>[] {
    const own = this.find<T>(input, mode, session, options);
    const typed = String(input ?? '').trimStart();
    // The German "zwischen dem 3" waits for "und".
    const isDay = own.length === 0 && mode === 'range' && /^\D+ \d{1,2}\.?$/u.test(typed);
    const next = isDay ? `${typed.replace(/\.$/, '')}${this.dayTemplate()?.startsWith('{d}.') ? '.' : ''} ` : this.withSpace(typed, mode, session);
    if (next === null) return own;
    const later = this.find<T>(next, mode, session, options).filter(({ text }) => fold(text).startsWith(fold(typed)))
      .map((suggestion) => ({ ...suggestion, completion: this.completionOf(typed, suggestion.text, suggestion.result, mode, session) }));
    const seen = new Set<string>();
    // "week of" waits for the same as "week of ", but the French "semaine de" is on its way to "semaine dernière".
    const longer = own.filter(({ text }) => fold(text).startsWith(fold(typed)));
    if (next.trimEnd() === typed && longer.length > 0 && this.ownContinuations(next) === null && !(['to', 'and', 'until', 'since'] as const).some((type) => this.endsWith(typed, type))) return own;
    const all = next.trimEnd() === typed && own[0]?.text !== typed ? [...later, ...own] : [...longer, ...later, ...own];
    return all.filter(({ text, result }) => !seen.has(result.iso) && !seen.has(text) && seen.add(result.iso).add(text)).slice(0, options.limit ?? 8);
  }

  /** "o" is an article in Portuguese, and an hour follows it in Polish. */
  private matches(pattern: RegExp, text: string): boolean {
    return this.hasArticles && pattern.test(text);
  }

  /** What an input that ends with a small word goes on with: "mon to" with "mon to " and "monday t" as well. Or null. */
  private withSpace(typed: string, mode: Mode, session: Session): string | null {
    const [, head = '', tail = ''] = /^(.*(?:\S\s+|['’]))(\p{L}+)$/u.exec(typed) ?? [];
    if (!tail || typed.length > MAX_LENGTH || this.isNth(`${typed} `)) return null;
    // The French "vendredi a" is on its way to "vendredi à", and the Italian "dalle 9 a" to "dalle 9 alle".
    const { from = [], to: joints = [], until = [], since = [], and = [], filler = [], start = [], middle = [], end = [] } = this.locale.words;
    const isWritten = [...from, ...joints, ...until, ...since, ...and, ...filler, ...start, ...middle, ...end].some((word) => lower(word).split(/[\s'’]/).includes(lower(tail)));
    if ((mode === 'range' && this.beforeEnd(typed, session) !== null) || (this.has(fold(tail), 'to') && !isWritten)) return null;
    const isEdge = this.has(fold(tail), 'edge') && ['since', 'until', 'from'].some((type) => this.endsWith(head, type as Meaning['type']));
    if (isEdge || (this.awaitsMore(typed) && !this.awaitsTime(head))) return `${typed} `;
    const [to = ''] = joints;
    if (mode !== 'range' || to.startsWith("'") || !fold(to).startsWith(fold(tail))) return null;
    if (session.read(head.trim(), 'date')?.kind === 'date') return `${head}${continueWith(tail, to)} `;
    // "dal 3 giugno a" goes on with "al".
    const isFrom = this.has(words(head)[0] ?? '', 'from') && session.read(this.withoutFrom(head).trim(), 'date')?.kind === 'date';
    const joint = isFrom ? (this.jointAfter(head) ?? to) : '';
    return fold(joint).startsWith(fold(tail)) ? `${head}${continueWith(tail, joint)} ` : null;
  }

  /** What goes behind the cursor. Nothing, where that would not say the same: "geç" and "gece" are no accents apart. */
  private completionOf(typed: string, text: string, result: Result, mode: Mode, session: Session): string {
    const length = typed ? prefixLength(typed, text) : null;
    if (length === null) return '';
    const rest = text.slice(length);
    const isSame = !/[^\0-\x7f]/.test(typed) || lower(typed + rest) === lower(text) || session.read(typed + rest, mode)?.iso === result.iso;
    return isSame ? rest : '';
  }

  private find<T extends Result>(input: string, mode: Mode, session: Session, options: SuggestOptions = {}): Suggestion<T>[] {
    const limit = options.limit ?? 8;
    // "jan -" waits for the same as "jan - ".
    const written = String(input ?? '').trimStart();
    const typed = mode === 'range' ? written.replace(/(\S\s(?:[-–→]|[-=]>))$/u, '$1 ') : written;
    const suggestions: Suggestion<T>[] = [];
    if (typed.length > MAX_LENGTH || !(limit > 0)) return suggestions;
    const seen = new Set<string>();

    const toSuggestion = (text: string, result: Result): Suggestion<T> => ({
      text,
      completion: this.completionOf(written, text, result, mode, session),
      label: session.format(result),
      hint: session.hint(result),
      result: result as T,
    });
    const complete = typed.trimEnd();
    const add = (text: string, result: Result): boolean => {
      if (seen.has(result.iso)) {
        // "fri" is complete, but "friday" is the better way to say the same.
        const [first] = suggestions;
        // "3 days" in a range is not better as "3 days ending Friday".
        const isAmount = mode === 'range' && /^\d+ ?\p{L}{3,}\s*$/u.test(typed) && words(text).length > words(complete).length;
        const isWordCompleted = !isAmount && /^(?:\S+$|\p{L})/u.test(text.slice(prefixLength(typed, text) ?? text.length)) && !this.endsWithHourMark(typed);
        if (first?.text === complete && isWordCompleted && first.result.iso === result.iso && this.meansSame(typed, text)) {
          suggestions[0] = toSuggestion(text, result);
        }
        return false;
      }
      seen.add(result.iso);
      suggestions.push(toSuggestion(text, result));
      return true;
    };

    // "de lunes a" can be read, but only without its last word.
    const isOpen = mode === 'range' && ((complete !== typed && this.endsWithConnector(typed)) || this.beforeEnd(typed, session) !== null);
    if (complete && !isOpen && !this.awaitsMore(complete)) {
      const result = session.read(complete, mode);
      if (result) add(complete, result);
    }

    let reads = 0;
    /** Ranges without a length, which few people look for: "now", "today 9am". */
    const moments: [text: string, result: Result][] = [];
    const take = (candidates: Candidate[]): void => {
      candidates.sort((a, b) => a.cost - b.cost);
      const tried = new Set<string>();
      const perGroup = new Map<string, number>();
      const postponed: Candidate[] = [];
      const read = ({ text, accept }: Candidate): boolean => {
        if (tried.has(text)) return false;
        tried.add(text);
        reads++;
        // Nothing separates "all'" from what follows it.
        const result = (/['’] /.test(text) && !/['’] /.test(typed)) || this.isStrange(text, typed) ? null : session.read(text, mode);
        if (result === null || (accept && !accept(result))) return false;
        if (result.kind === 'range' && !isRange(result) && hasTime(result.start)) {
          moments.push([text, result]);
          return false;
        }
        return add(text, result);
      };
      const flush = (): void => {
        for (const candidate of postponed.splice(0)) {
          if (suggestions.length >= limit || reads >= MAX_READS) return;
          read(candidate);
        }
      };
      for (const candidate of candidates) {
        if (suggestions.length >= limit || reads >= MAX_READS) return;
        // "mediados de julio" is one of many, but closer than "a mediados de mayo".
        if (candidate.cost >= COST.inexact && !fold(candidate.text).startsWith(fold(typed))) flush();
        if (suggestions.length >= limit || reads >= MAX_READS) return;
        const { group } = candidate;
        const count = group === undefined ? 0 : (perGroup.get(group) ?? 0);
        if (count >= MAX_PER_GROUP) postponed.push(candidate);
        else if (read(candidate) && group !== undefined) perGroup.set(group, count + 1);
      }
      flush();
    };

    const found = suggestions.length;
    // "in den letzten " leads to ranges only.
    const isClosed = typed.endsWith(' ') && this.ownContinuations(typed) !== null;
    // "first Monday of" waits for a month, and needs no other word that begins like "of".
    const isNth = this.isNth(`${complete} `) && !this.awaitsTime(`${complete} `) && !this.endsWith(`${complete} `, 'to');
    const candidates = this.candidates(typed, mode, session, false);
    if (isNth) {
      // "of the month" is a phrase of its own.
      const listed = this.candidates(typed.trimEnd(), mode, session, false).filter(({ text }) => text.startsWith(typed) && words(text.slice(typed.length)).some((word) => this.has(word, 'unit')));
      candidates.splice(0, candidates.length, ...listed.map((candidate) => ({ ...candidate, cost: candidate.cost - 1 })), ...this.candidates(`${complete} `, mode, session, false));
    }
    take(candidates);
    // A single word with a mistake is more likely than one that is in none of the phrases.
    const isWord = !/\s\S/.test(typed);
    if (isClosed) return suggestions;
    if (suggestions.length === 0) take(this.fromLimits(typed, session));
    if (suggestions.length === 0 && !isWord) take(this.fromWords(typed, mode, session));
    // Only look for typing mistakes when the input leads nowhere as it is, however long it took to find out.
    if (suggestions.length === 0) reads = Math.min(reads, MAX_READS / 2);
    if (suggestions.length === found && found === 0) take(this.candidates(typed, mode, session, true));
    if (suggestions.length === 0 && isWord) take(this.fromWords(typed, mode, session));
    if (suggestions.length === 0) {
      // "tomorow 5pm" has its mistake in front of something that is right.
      // "3 days after" waits for a day.
      const isOpenAmount = complete === typed && /\s/.test(typed) && ['before', 'after', 'starting'].some((type) => this.endsWith(typed, type as Meaning['type']));
      if (isOpenAmount) take(this.candidates(`${typed} `, mode, session, false));
      const corrected = suggestions.length > 0 ? typed : this.correct(typed);
      if (corrected !== typed) {
        const result = this.awaitsMore(corrected) ? null : session.read(corrected.trimEnd(), mode);
        if (result) add(corrected.trimEnd(), result);
        take(this.candidates(corrected, mode, session, false));
      }
    }
    if (suggestions.length === 0) {
      // "17/5" and "17/5/2024" where people write the month first, and the other way around.
      const turned = complete.replace(/(?<!\d)(\d{1,2})([./-])(\d{1,2})(?=\2(?:\d{2}|\d{4})(?!\d)|\s|$)/g, '$3$2$1');
      // A copied "May 24, 2024 3:30 PM" where only a day is asked for.
      const day = turned === complete && mode === 'date' && /\d/.test(complete) ? session.dayOf(complete) : null;
      if (turned !== complete || day) take([{ text: day ?? turned, cost: 0 }]);
    }
    const [own] = suggestions;
    if (own?.text === complete && suggestions.length > 1 && /[^\d\s+-]\s\p{L}$/u.test(complete)) {
      // The Spanish "a finales d" can be read as the end of the day, but is on its way to something else.
      suggestions.push(suggestions.shift()!);
    }
    for (const [text, result] of moments) if (suggestions.length - found < 3 && suggestions.length < limit) add(text, result);
    return suggestions;
  }

  /**
   * For what is not the beginning of any phrase, but of a word that the parser knows: "3 days b", "friday j",
   * "previous ". Completes the word, and goes on from there if that is not enough.
   */
  private fromWords(typed: string, mode: Mode, session: Session): Candidate[] {
    const result: Candidate[] = [];
    const { words: { following, latest, ...small }, units, minutes, numbers, dayParts } = this.locale;
    const joints = mode === 'range' ? [small.to, small.until, small.and] : [];
    // "eo" is on its way to "eom", "eow" and so on.
    const abbreviations = Object.keys(UNIVERSAL).filter((word) => /^\p{L}{3}$/u.test(word)).map((word) => [word]);
    const groups: (string[] | undefined)[] = [...joints, ...Object.values(small), ...Object.values(units), ...Object.keys(minutes).map((word) => [word]), ...numbers.map((names, i) => (i < 31 ? names : names.filter((name) => !/[\s-]/.test(name)))), ...Object.values(dayParts), ...(/^\p{L}{2}$/u.test(typed) ? abbreviations : /\seo$/i.test(typed) ? [['eod']] : [])];
    const swapped = this.fromOtherWords(typed, mode, session);
    if (swapped.length > 0) return swapped;
    const [, day, suffix] = /(\d{1,2})(\p{L}*)$/u.exec(typed) ?? [];
    if (day) {
      // "June 15t".
      const text = this.locale.ordinalSuffixes.filter((name) => name.startsWith(fold(suffix!)));
      // "June 2t" is on its way to "June 2nd" as well.
      const own = this.locale.tag.startsWith('en') ? text.length > 0 && Number(day) <= 31 && ordinalOf(Number(day)) : text[0];
      if (own && suffix) result.push({ text: typed.slice(0, typed.length - suffix.length) + own, cost: 0 });
      return result;
    }
    const start = this.withoutFrom(typed);
    if (mode === 'range' && typed.endsWith(' ') && this.has(words(typed)[0] ?? '', 'from') && !this.endsWithConnector(typed) && !this.endsWithOf(typed) && session.read(start.trim(), 'date')) {
      // "from June 5 " goes on with "to".
      const joint = this.jointAfter(typed);
      return joint ? this.candidates(`${typed}${joint} `, mode, session, false) : [];
    }
    // The last word, or the last two of them: "prior t".
    const starts = [...typed.matchAll(/(?<![\p{L}'’])\p{L}/gu)].slice(-2).map(({ index }) => index);
    const next: Candidate[] = [];
    let continued = 0;
    for (const start of starts) {
      const [head, tail] = [typed.slice(0, start), typed.slice(start)];
      const isWhole = / $/.test(tail);
      for (const group of groups) {
        // "à partir " is not finished either.
        const own = isWhole ? group?.find((word) => fold(word) === fold(tail).trim()) : undefined;
        const name = own ?? group?.find((word) => fold(word).startsWith(fold(tail)));
        if (!name) continue;
        // "il primo lunedì dalle" waits for two times.
        if (mode === 'date' && head && (this.locale.words.at ?? []).includes(name) && !this.atWords(mode).includes(name)) continue;
        // "3 days afternoon" and "2 Wochen vorgestern" say nothing.
        if (head && this.contextOf(head) === 'unit' && (['time', 'relativeDay'] as const).some((type) => this.has(fold(name), type))) continue;
        // And so does "20. Mai binnen 2 Tagen".
        if (head && this.isWithin(name) && session.read(head.trim(), 'date')) continue;
        // "erster Montag im spätestens" says nothing.
        if (this.isNth(head) && (['until', 'since', 'in'] as const).some((type) => this.has(fold(name), type))) continue;
        // "last twenty past" and "next following" say nothing, and "last two weeks" does.
        if (this.endsWith(head, 'relative') && (['minutes', 'relative', 'after', 'before', 'from'] as const).some((type) => this.has(fold(name), type))) continue;
        // "first twenty-five past 11" says nothing.
        if (this.endsWith(head, 'ordinal') && this.has(fold(name), 'minutes')) continue;
        if (this.endsWithHourMark(typed)) continue;
        const text = own ? typed : head + continueWith(tail, name);
        // "week of mid" says nothing.
        if (head && this.endsWith(text, 'edge')) continue;
        // "today until " waits for more, and so does "3 days by ", which is less likely than "3 days before ".
        const isOpen = this.awaitsMore(text) || this.endsWith(text, 'starting');
        // "il domani" is no way to write tomorrow.
        const after = this.nouns.get(words(head).at(-1) ?? '');
        if (after && (this.isAdverb(name) || this.has(fold(name), 'minutes') || (this.locale.words.at ?? []).some((word) => fold(word) === fold(name)))) continue;
        if (after && this.has(fold(name), 'time') && !after.has(fold(name))) continue;
        const extra = this.endsWith(text, 'filler') || this.endsWith(text, 'minutes') ? 1 : 0;
        // "Friday penultimate" and "June 5 last" say nothing, unlike the Spanish "viernes pasado".
        const isAfterDay = this.has(words(head).at(-1) ?? '', 'weekday') || /\d\s$/.test(head);
        const isRolling = /[ ']/.test(name) && this.vocabulary.phrases.get(fold(name))?.some((meaning) => meaning.type === 'relative' && meaning.rolling);
        if (isAfterDay && this.has(fold(name), 'relative') && !this.isListed(`{weekday} ${name}`)) continue;
        // Where the locale says what follows, a synonym may need another form: "negli ultimi", but "nell'ultima".
        const isOwn = isRolling && this.ownContinuations(`${head}${name} `) !== null;
        const isArticle = this.nouns.has(words(name).at(-1)!);
        const synonyms = !isOwn && !isArticle && (this.has(fold(name), 'relative') || this.has(fold(name), 'in')) ? synonymsOf(name, group!) : [];
        // "year this coming" says nothing.
        if (!own && !isOpen && !(head && this.has(fold(name), 'relative'))) result.push({ text, cost: 0 });
        const complete = `${text.trimEnd()} `;
        // "previous " continues like "last ".
        [name, ...synonyms].slice(0, 4).forEach((synonym, i) => {
          if (continued++ >= MAX_CONTINUED) return;
          const known = `${head}${synonym} `;
          for (const candidate of this.candidates(known, mode, session, false)) {
            if (!candidate.text.startsWith(known)) continue;
            // "within the next Friday" says nothing.
            const rest = candidate.text.slice(known.length);
            if (isRolling && (this.namesDay(rest) || !words(rest).some((word) => this.has(word, 'unit')))) continue;
            next.push({ ...candidate, text: complete + candidate.text.slice(known.length), cost: candidate.cost + 1 + i / 2 + extra });
          }
        });
      }
      for (const [i, month] of this.months.entries()) {
        // "Friday j" to "Friday June 7".
        if (!head || this.isAmount(head) || this.isPartOf(head) || /(?:^|\s)\d+\s\p{L}{3,}\s$/u.test(head) || !fold(month).startsWith(fold(tail).trim())) continue;
        for (let date = 1; date <= 7; date++) {
          const [first, last] = this.vocabulary.shortOrder === 'mdy' ? [isWhole ? tail.trim() : continueWith(tail, month), date] : [date, month];
          next.push({
            text: `${head}${first} ${last}`, cost: 1 + mod(i + 1 - session.month, 12) / 10 + date / 1000, group: month,
            // The first one that falls on the day of the week, and not one in some other year.
            accept: (value) => Math.abs((value.kind === 'range' ? value.start : value).date.getTime() - session.now) < 366 * DAY_MS,
          });
        }
      }
      if (next.length > 0 || result.length > 0) break;
    }
    return [...result, ...next];
  }

  /** "fri" to "Friday June 14" where the first day that is allowed is June 10, and the next Friday is too early. */
  private fromLimits(typed: string, session: Session): Candidate[] {
    const bound = session.first ?? session.last;
    const template = this.dayTemplate();
    if (bound === null || !template || !/^\p{L}+\.?$/u.test(typed)) return [];
    const step = session.first === null ? -1 : 1;
    return Array.from({ length: 14 }, (_, i) => bound + step * i).flatMap((date, i) => {
      const { month, day } = fromEpochDay(date);
      const name = this.locale.weekdays[weekdayOf(date)]!.find((word) => fold(word).startsWith(fold(typed)));
      return name ? [{ text: `${continueWith(typed, name)} ${template.replace('{d}', String(day)).replace('{month}', this.monthsOfDays[month - 1]!)}`, cost: i / 100 }] : [];
    });
  }

  /**
   * "third t" continues like "first t": "third Tuesday of the month". The Italian "fra 3 " continues like "tra 3 ", if
   * only that is in the phrases.
   */
  private fromOtherWords(typed: string, mode: Mode, session: Session): Candidate[] {
    const { in: ins = [], within = [] } = this.locale.words;
    const before = [...ins, ...within].filter((name) => fold(typed).startsWith(`${fold(name)} `)).sort((a, b) => b.length - a.length)[0];
    if (before && !this.isListed(`${before} `, '{n}')) {
      const other = ins.find((name) => this.isListed(`${name} `, '{n}'));
      const known = other + typed.slice(before.length);
      const found = other ? this.candidates(known, mode, session, false).filter(({ text }) => text.startsWith(known) && text !== known) : [];
      if (found.length > 0) return found.map((candidate) => ({ ...candidate, text: typed.slice(0, before.length) + candidate.text.slice(other!.length) }));
    }
    const [word = ''] = /^(?:\p{L}+|\d\p{L}+)(?=\s)/u.exec(typed) ?? [];
    const isOrdinal = /^\d/.test(word) ? this.locale.ordinalSuffixes.includes(fold(word.slice(1))) : this.has(fold(word), 'ordinal');
    if (!word || !isOrdinal) return [];
    const [first = []] = this.locale.ordinals;
    for (const other of first.filter((name) => fold(name) !== fold(word))) {
      const known = other + typed.slice(word.length);
      const found = this.candidates(known, mode, session, false).filter(({ text }) => text.startsWith(known) && text !== known);
      if (found.length > 0) return found.map((candidate) => ({ ...candidate, text: word + candidate.text.slice(other.length) }));
    }
    return [];
  }

  /** Replaces words that mean nothing by what they probably should be. */
  private correct(typed: string): string {
    return typed.replace(/\p{L}{2,}/gu, (word, start: number) => {
      const folded = fold(word);
      const isLast = start + word.length === typed.length;
      if (!isLast && [...this.vocabulary.phrases.keys()].some((known) => known.split(' ').includes(folded))) return word;
      if (!isLast && folded.length > 2) {
        // "nex fri 5pm" and "tomorro 5pm" lack the end of a word.
        const [whole] = [...this.vocabulary.phrases.keys()].filter((known) => known.startsWith(folded) && !known.includes(' ') && known.length <= folded.length + 2).sort((a, b) => a.length - b.length);
        if (whole) return this.spelling(whole);
      }
      const half = (['am', 'pm'] as const).find((name) => folded.length === 2 && /\d$/.test(typed.slice(0, start)) && SLIPS[name].test(folded) && this.has(name, 'meridiem'));
      if (half) return this.meridiem(half);
      if (folded.length < 4) {
        // "teh", "tow" and "5mp" have two letters the wrong way around.
        if (isLast && [...this.vocabulary.phrases.keys()].some((known) => known.startsWith(folded))) return word;
        const turned = Array.from({ length: folded.length - 1 }, (_, i) => folded.slice(0, i) + folded[i + 1] + folded[i] + folded.slice(i + 2));
        turned.push(folded.replace(/(\p{L})\1/u, '$1'));
        const right = turned.find((known) => known !== folded && this.vocabulary.phrases.has(known));
        return right ? this.spelling(right) : word;
      }
      let best = word;
      let fewest = Infinity;
      for (const known of this.vocabulary.phrases.keys()) {
        if (isLast && known.startsWith(folded)) return word;
        const mistakes = known.includes(' ') ? null : typo(folded, known, false, /\S\s+\S/.test(typed));
        if (mistakes === null || mistakes >= fewest) continue;
        fewest = mistakes;
        best = this.spelling(known);
      }
      return best;
    });
  }

  /** A word as the locale writes it, with its accents. */
  private spelling(folded: string): string {
    const { weekdays, months, units, words: small, dayParts, numbers } = this.locale;
    const lists = [weekdays.flat(), months.flat(), numbers.flat(), ...[units, small, dayParts].flatMap((group) => Object.values(group))];
    return lists.flat().find((name) => fold(name) === folded) ?? folded;
  }

  private candidates(typed: string, mode: Mode, session: Session, fuzzy: boolean): Candidate[] {
    const result: Candidate[] = [];
    const named = (head: string) => words(head).filter((word) => !this.isFiller(word));
    this.fromPhrases('', typed, mode, session, fuzzy, result);
    // In a range, a dash with a space before it waits for the other half, and nothing is subtracted.
    if (mode === 'date' || !/[+-]\s|\s-(?!\d)|\d\.-/.test(typed)) this.fromSigns(typed, session, result);
    this.fromTimes('', typed, -0.041, result);
    this.fromDayParts('', typed, 0.09, mode, result);
    this.fromYears(typed, session, result);
    if (!fuzzy) this.fromDays(typed, session, result);
    if (!fuzzy) this.fromDaysOfMonth(typed, result);
    if (!fuzzy) this.fromNumericDates(typed, session, result);
    if (!fuzzy) this.fromSpacedMinutes(typed, session, result);
    if (!fuzzy) this.fromEdge(typed, mode, session, result);
    if (!fuzzy) this.fromNextDays(typed, session, result);
    if (!fuzzy) this.fromNumberNames(typed, result);
    if (!fuzzy) this.fromPartsAfterHour(typed, result);
    if (!fuzzy) this.fromNthWeekday(typed, mode, session, result);
    if (!fuzzy) this.fromNumbers('', typed, session, result);
    if (!fuzzy) this.fromWeekNumbers(typed, session, result);
    if (!fuzzy && /\S\s/.test(typed) && !this.ownContinuations(typed)) {
      // "tot en " to "tot en met vrijdag".
      const [longer] = this.continuations.filter(({ key }) => key.startsWith(fold(typed)) && key.length > typed.trimEnd().length);
      // "the week o" to "the week of May 19".
      if (/\S$/.test(typed) && longer?.phrases.every(({ template }) => template.includes('{d}'))) result.push(...this.candidates(`${continueWith(typed, longer.written)} `, mode, session, false));
      longer?.phrases.forEach((phrase) => {
        const text = this.render(phrase, DEFAULT_AMOUNT);
        if (text) result.push({ text: continueWith(typed, `${longer.written} ${text}`), cost: this.rank(phrase, session, 'other') / 1000 + (this.isListed(typed) ? 1 : -1), ...groupOf(phrase) });
      });
    }
    // "1º " to "1º de maio".
    const [, date, ending] = /^(\d{1,2})(\D+?)\s+$/u.exec(typed) ?? [];
    const template = this.dayTemplate();
    if (!fuzzy && ending && !ending.startsWith("'") && this.vocabulary.ordinalSuffixes.includes(fold(ending)) && template?.startsWith('{d}') && !this.saysFrom(typed)) {
      this.monthsOfDays.forEach((month, i) => {
        const offset = mod(i + 1 - session.month - (Number(date) <= fromEpochDay(session.today).day ? 1 : 0), 12);
        if (offset < 5) result.push({ text: typed + template.replace(/^\S+ /, '').replace('{month}', month), cost: offset / 100 });
      });
    }
    if (mode === 'range') this.fromAmounts(typed, result);
    if (mode === 'range' && !fuzzy) this.fromSpans(typed, result);
    if (mode === 'range' && !fuzzy) this.fromStart(typed, session, result);

    // Everything before a space can be a finished part that is only waiting for its continuation.
    const heads = [...typed.matchAll(/\s+/gu)].slice(-MAX_TAIL_WORDS).map(({ 0: space, index }) => typed.slice(0, index + space.length));
    // After "first Friday of the ", nothing but a period makes sense.
    const last = heads.findLastIndex((head) => this.fromWeeks(head, '', session) !== null || this.periodsAfter(head) !== undefined);
    // The "y" in "entre las 9 y " goes on to the other hour, and not to "y media".
    const late = fuzzy || (mode === 'range' && this.isBetween(words(typed)[0] ?? '')) ? -1 : heads.findLastIndex((head) => this.fromLastMinutes(head, typed.slice(head.length), session, result));
    if (late >= 0) return result;
    for (const head of heads.slice(fuzzy ? 0 : Math.max(last, 0))) {
      const tail = typed.slice(head.length);
      const weeks = fuzzy ? null : this.fromWeeks(head, tail, session);
      if (weeks) {
        result.push(...weeks);
        continue;
      }
      if (mode === 'range' && !fuzzy && this.endsWith(head, 'lasting')) {
        const start = session.read(this.withoutEnd(head), 'date');
        if (start?.kind === 'date') {
          this.fromLengths(head, tail, hasTime(start), result);
          continue;
        }
      }
      if (mode === 'range' && this.endsWith(head, 'from') && !this.endsWithOf(head)) this.fromHours(head, tail, session, result);
      if (mode === 'range' && !fuzzy && this.fromSecondHour(head, tail, session, result)) continue;
      if (mode === 'range' && this.endsWithConnector(head)) {
        const first = this.withoutEnd(head);
        const start = this.asHour(first, session);
        const ends: Candidate[] = [];
        // "from " waits for both halves.
        if (start.trim()) {
          // "de las 9 a las " waits for an hour. The French "à" goes with days too.
          const isForHours = this.isForHours(head);
          const [joint = '', ...article] = this.jointAfter(head)?.split(' ') ?? [];
          if (!tail && !fuzzy && article.length > 0 && head.endsWith(` ${joint} `)) {
            // "entre las 9 y " to "entre las 9 y las 17:00".
            result.push(...this.candidates(`${head}${article.join(' ')} `, mode, session, false));
            continue;
          }
          const context = this.contextOfStart(start, session);
          const begin = session.read(start.trim(), 'date');
          // After "Jan - ", February comes first.
          const from = context === 'month' && begin?.kind === 'date' ? { ...session, month: mod(begin.month, 12) + 1 } : session;
          if (!isForHours) this.fromPhrases(head, tail, 'date', from, fuzzy, ends, context);
          // "friday to " is more likely about the weekend than about one day of it.
          const [weekday] = context === 'week' && !tail && !isForHours && begin?.kind === 'date' ? this.weekdaysAfter(head, begin) : [];
          if (weekday) ends.push({ text: head + weekday, cost: -0.5 });
          // "3 to 5 days", but not "9 to 1 day".
          const [least = ''] = /^\d{1,2}$/.exec(start.trim()) ?? [];
          if (least) ends.splice(0, ends.length, ...ends.filter(({ text }) => {
            const [amount = '', unit = ''] = words(text.slice(head.length));
            return !(this.has(unit, 'unit') || this.has(words(text.slice(head.length)).slice(1).join(' '), 'unit')) || Number(amount) > Number(least);
          }));
          this.dropUnusual(head, tail, start, ends);
          // "q1 - q2" and "2023 - 2024".
          const [, sign, count = ''] = /^(\p{L}?)([1-4]|(?:19|20)\d\d)$/u.exec(start.trim()) ?? [];
          if (!fuzzy && !isForHours && (sign ? count.length === 1 : count.length === 4)) {
            const others = [1, 2, 3].map((step) => Number(count) + step).filter((other) => !sign || other <= 4).map((other) => `${sign}${other}`);
            ends.push(...others.filter((text) => text.startsWith(tail)).map((text, i) => ({ text: head + text, cost: i / 100 - 0.5 })));
          }
          if (from !== session) ends.splice(0, ends.length, ...ends.filter(({ month }) => month === undefined || mod(month, 12) + 1 !== from.month));
          if (begin?.kind === 'date' && context !== 'month') {
            // "June 3 - 5 May" would last for eleven months.
            const isLong = (value: Result) => value.kind === 'range' && value.end.date.getTime() - value.start.date.getTime() > 330 * DAY_MS;
            // "June 3 to June" says nothing.
            ends.splice(0, ends.length, ...ends.filter(({ text, month }) => month !== begin.month || /\d/.test(text.slice(head.length))));
            for (const candidate of ends) {
              if (candidate.month) candidate.accept = (value) => !isLong(value) && this.keepsStart(start, session)(value);
            }
            const isNamed = !hasTime(begin) && begin.precision === 'day' && /\d/.test(start) && words(start).some((word) => this.has(word, 'month') || /\d[./-]\d/.test(start));
            if (isNamed && !isForHours && !fuzzy) {
              ends.push(...this.daysFrom(begin).filter((text) => fold(text).startsWith(fold(tail))).map((text, i) => ({ text: head + continueWith(tail, text), cost: i / 100 - 0.01 })));
            }
          }
          if (!fuzzy) this.fromNumbers(head, tail, session, ends);
          // In "from 9 to", the 9 is more likely an hour than a day.
          const isHour = /^\d{1,2}$/.test(start.trim()) && Number(start) <= 23;
          const isDay = start.trim() === first.trim();
          const times: Candidate[] = [];
          // "du 1 au " is about days.
          if (!isHour || isDay || !this.matches(CONTRACTED, words(first)[0] ?? '')) this.fromEndTimes(head, tail, isHour ? `${start.trim()}:00` : start, session, times);
          // "vrijdag 14 tot " may be about two hours as well as about the 14th.
          if (!this.locale.hour12 && !fuzzy && !isHour && /\s(?:1?\d|2[0-3])\s*$/.test(start) && this.has(words(start).at(-2) ?? '', 'weekday')) {
            const hours: Candidate[] = [];
            this.fromEndTimes(head, tail, `${start.trim()}:00`, session, hours);
            times.push(...hours.sort((a, b) => a.cost - b.cost).slice(0, 3));
          }
          // "du 3 au " to "du 3 au 7 juin".
          const [, day] = /^(?:\p{L}+ )?(\d{1,2})\.?$/u.exec(start.trim()) ?? [];
          if (day && !tail && !isForHours) ends.push(...this.daysAfter(Number(day), session).map((text, i) => ({ text: head + text, cost: i / 100 - (isDay && isHour && !this.matches(AFTER_ARTICLE, head) && Number(day) <= 12 ? -0.05 : isDay ? 0.06 : 0.02) })));
          // "9 - " may be both.
          ends.push(...(isHour && isDay ? times.sort((a, b) => a.cost - b.cost).slice(0, 3).map((time) => ({ ...time, accept: isRange })) : times));
        } else if (this.isForHours(head) && !this.ownContinuations(head)) {
          // "hasta las " waits for an hour.
          this.fromTimes(head, tail, 0, ends);
        } else {
          // "del lunes al viernes" is a phrase of its own, and "del lunes a viernes" is wrong.
          if (!this.endsWith(head, 'from') || !this.isListed(head, '{weekday')) this.fromPhrases(head, tail, 'range', session, fuzzy, ends);
          const { to = [], and = [] } = this.locale.words;
          const joins = (this.isBetween(head) ? and : to).map((word) => ` ${word} `);
          for (const candidate of ends) candidate.cost += COST.continuation;
          if (this.endsWith(head, 'from') && !this.ownContinuations(head)) {
            // "from this week" leads nowhere, unlike "from Monday to Friday", and "dalle" only goes with hours.
            const isFull = ({ text }: Candidate) =>
              joins.some((word) => text.includes(word)) && !this.has(words(text.slice(head.length))[0] ?? '', 'from');
            const full = this.awaitsTime(head) ? [] : ends.filter(isFull);
            // "entre le " already begins "entre le lundi et le vendredi".
            const isPhrase = words(tail).every((word) => this.nouns.has(word)) && this.beginnings.some((phrase) => phrase.startsWith(fold(typed)));
            if (full.length === 0 && tail && !fuzzy && !isPhrase && !this.awaitsTime(head)) full.push(...this.fromStarts(head, tail, session));
            ends.splice(0, ends.length, ...full);
          } else if (tail && !fuzzy && this.meaningsAtEnd(head).some((meaning) => meaning.type === 'since' && meaning.orFrom) && !this.awaitsTime(head)) {
            // The Italian "dal 1 giugno" is not "since" while June is still to come.
            if (!ends.slice(0, 12).some(({ text }) => session.read(text, 'range'))) ends.push(...this.fromStarts(head, tail, session));
          }
        }
        const accept = this.keepsStart(start, session);
        for (const candidate of ends) candidate.accept ??= accept;
        result.push(...ends);
      } else {
        const periods = fuzzy ? undefined : this.periodsAfter(head);
        if (periods) {
          periods.forEach((text, i) => {
            if (fold(text).startsWith(fold(tail))) result.push({ text: head + continueWith(tail, text), cost: 0.2 + i / 100 });
          });
          continue;
        }
        const before = session.read(head.trimEnd(), mode);
        const context = this.contextOf(head);
        const isAt = this.awaitsTime(head);
        const isInNth = this.isNth(head) && (tail !== '' || this.endsWith(head, 'in'));
        if (!fuzzy && ((tail && this.isPartOf(head)) || isInNth)) this.fromMonths(head, tail, session, result, COST.inside + 0.1);
        const own = this.ownContinuations(head);
        // "3 days after " waits for a day, "2 hours after " for a time, and "first Monday of " for a month.
        const isAnchor = ['before', 'after', 'starting'].some((type) => this.endsWith(head, type as Meaning['type']));
        const isElapsed = named(head).some((word) => this.vocabulary.phrases.get(word)?.some((meaning) => meaning.type === 'unit' && ['hour', 'minute'].includes(meaning.unit)));
        const hasNoTime = (isAnchor && !isElapsed) || this.isNth(head) || (named(head).length === 1 && this.has(named(head)[0]!, 'ordinal')) || /(?:^|\s)of $/i.test(head);
        if (!tail && before && !fuzzy) {
          // "mañana a " to "mañana a las 9:00".
          const last = `${words(head).at(-1) ?? ''} `;
          const at = this.atWords(mode).find((word) => fold(word).startsWith(last));
          if (at) this.fromTimes(`${head}${at.slice(last.length)} `, '', 0.1, result);
        }
        // "half past " waits for an hour, and for nothing else.
        if (this.endsWith(head, 'minutes') && !this.isLastMinutes(head)) {
          this.fromHoursAlone(head, tail, session, result);
          continue;
        }
        if (isAt && (before || head.trim() === typed.trim()) && !tail) this.fromTimes(head, '', 0, result);
        if (isAt && !fuzzy && !isAnchor && /^\p{L}+$/u.test(tail)) {
          // "tomorrow at q" to "tomorrow at quarter past 10".
          const names = Object.keys(this.locale.minutes).filter((name) => fold(name).startsWith(fold(tail)) && !this.isLastMinutes(`${name} `));
          names.slice(0, 3).forEach((name, i) => {
            const hours: Candidate[] = [];
            this.fromHoursAlone(`${head}${continueWith(tail, name)} `, '', session, hours);
            result.push(...hours.slice(0, 3).map((candidate) => ({ ...candidate, cost: candidate.cost + 0.1 + i / 10 })));
          });
        }
        // "um 17:".
        if (isAt && !before && /^\d/.test(tail)) this.fromTimes(head, tail, 0, result);
        // "a las 5 de " to "a las 5 de la tarde".
        if (!fuzzy && before && tail && !this.locale.hour12 && /(?:^|\D)(?:1[0-2]|[1-9]) $/.test(head) && hasTime(before.kind === 'range' ? before.start : before)) {
          // "a las 5 d" to "a las 5 de la tarde".
          for (const { key, written, phrases } of this.continuations) {
            if (!this.has(key, 'from') || !this.has(key, 'filler')) continue;
            phrases.filter(({ template }) => this.has(fold(template), 'time') && fold(`${written} ${template}`).startsWith(fold(tail)))
              .forEach(({ template }, i) => result.push({ text: head + continueWith(tail, `${written} ${template}`), cost: i / 100 - 0.1 }));
          }
        }
        if (!fuzzy && before && this.endsWithOf(head) && hasTime(before.kind === 'range' ? before.start : before)) {
          this.fromParts(head, tail, session, result);
          continue;
        }
        if (!fuzzy && ((mode === 'date' && !isAnchor && this.endsWith(head, 'in')) || (this.endsWith(head, 'ago') && named(head).length === 1))) this.fromNumberWords(head, tail, result);
        // "le mois " and "en el mes " only wait for the word that says which one, and those are phrases of their own.
        const [only, ...others] = named(head).filter((word) => !this.has(word, 'in'));
        if (only && others.length === 0 && this.has(only, 'unit')) continue;
        // "5pm " still needs a day.
        const { tomorrow: [tomorrow] = [] } = this.locale.words;
        const isTimed = before !== null && hasTime(before.kind === 'range' ? before.start : before);
        const isFramed = mode === 'range' && this.withoutFrom(head) !== head;
        const mark = this.locale.words.hourMark?.find((name) => name.length > 1 && !this.vocabulary.phrases.get(fold(name))?.some((meaning) => meaning.type === 'unit' && meaning.unit === 'hour' && meaning.short) && fold(name).startsWith(fold(tail)));
        if (isAt === false && isTimed && !fuzzy && tail && mark && /\d\s+$/.test(head)) {
          // "um 17 u" to "um 17 Uhr".
          result.push({ text: head + continueWith(tail, mark), cost: -0.5 });
        }
        // The German "morgen um 9 heute" can be read, because the first word is also the morning.
        const namesDay = named(head).some((word) => (['relativeDay', 'weekday', 'month', 'relative'] as const).some((type) => this.has(word, type)));
        if (isTimed && !isFramed && !fuzzy && !namesDay && tomorrow && !/^\d+$/.test(head.trim()) && session.read(`${head}${tomorrow}`, mode)) {
          const days: Candidate[] = [];
          this.fromPhrases(head, tail, 'date', session, 'prefix', days, 'unit');
          for (const candidate of days) {
            candidate.cost -= COST.inside;
            candidate.accept = (value) => hasTime(value.kind === 'range' ? value.start : value);
          }
          result.push(...days);
          continue;
        }
        if (before) {
          const isDay = before.kind === 'range' ? before.start.iso === before.end.iso : before.precision === 'day';
          if (!hasNoTime && (tail || (isDay && context !== 'small' && !this.isFiller(words(head).at(-1) ?? '')))) this.fromTimes(head, tail, 0, result);
          // "17 ma" is on its way to March or May, and not to the morning, and "2 weeks a" to "ago".
          // In "mon - fri n", a "next week" is more likely than the night.
          const isDays = before.kind === 'range' && !isDay && !hasTime(before.end);
          if (context !== 'number' && !hasNoTime) this.fromDayParts(head, tail, isDays ? 1 : context === 'other' || context === 'month' ? 0 : COST.inside + 0.2, mode, result, context !== 'unit');
          const isOf = !tail && context !== 'month' && this.isFiller(words(head).at(-1) ?? '') && !isAt &&
            !this.meaningsAtEnd(head).some((meaning) => meaning.type === 'filler' && (meaning.on || meaning.and));
          // "last 7 d" and "in 3 d" are about days, and "end of the m" about the month.
          if (((context === 'number' && tail && !fuzzy && !this.isAmount(head)) || isOf) && !this.matches(BEFORE_NOUN, head) && !this.saysFrom(head)) this.fromMonths(head, tail, session, result);
          if (mode === 'range' && isDay && tail && context !== 'number') this.fromHours(head, tail, session, result, true);
        }
        // "next week f" and "first Monday of j". After a full date, only "in 14 da" makes sense.
        const isOneDay = before?.kind === 'range' ? before.start.iso === before.end.iso : before?.precision === 'day' || before?.precision === 'minute';
        const isFull = isOneDay && !this.isFiller(words(head).at(-1) ?? '');
        const isListed = context === 'small' && this.isListed(head);
        // "2 weeks before " waits for a day as well.
        const isWaiting = own !== null || isAnchor;
        // "tomorrow at 5 days" says nothing, and neither does "last Friday next week".
        const isClosed = (isAt && !own) || this.isNamedWeekday(head);
        if (!fuzzy && (tail || isWaiting) && (!isListed || own) && !isClosed) {
          const following: Candidate[] = [];
          this.fromPhrases(head, tail, 'date', session, isFull && !isWaiting ? 'amount' : 'prefix', following, isWaiting ? 'unit' : context);
          if (own && before && isOneDay && this.endsWith(head, 'filler') && !words(head).slice(-2).some((word) => this.has(word, 'before') || this.has(word, 'after'))) {
            // Tomorrow has a morning, but no Friday.
            const dayOf = (value: Result) => (value.kind === 'range' ? value.start : value).iso.slice(0, 10);
            for (const candidate of following) candidate.accept = (value) => hasTime(value.kind === 'range' ? value.start : value) && dayOf(value) === dayOf(before);
          }
          // "weekend after now" says nothing.
          if (hasNoTime && !this.endsWith(head, 'ago')) for (const candidate of following) candidate.accept ??= (value) => !hasTime(value.kind === 'range' ? value.start : value);
          result.push(...following);
        }
      }
    }
    if (mode === 'range') {
      // "mon-f", "mon..f" and "mon -", where nothing separates the dash from the second half yet.
      const glued = /^(.*[^\s\-–—.])(\s*)(-|–|—|\.\.)([^\s\-–—.]*)$/u.exec(typed) ?? /^(.*\d\.)(\s*)(-|–|—)([^\s\-–—.]*)$/u.exec(typed);
      // "2024-05-" is on its way to a day, and not to another month.
      if (glued && !(glued[2] === '' && glued[3] === '-' && /(?:^|\s)\d{4}(?:-\d{1,2})?$/.test(glued[1]!) && !/\D/.test(glued[4]!))) {
        const [, first, space, dash, tail] = glued as unknown as [string, string, string, string, string];
        const head = first + space + dash + (tail ? '' : space);
        const start = this.asHour(first, session);
        const others = result.splice(0);
        this.fromPhrases(head, tail, 'date', session, tail && !fuzzy ? 'prefix' : fuzzy, result, this.contextOfStart(start, session));
        this.dropUnusual(head, tail, start, result);
        // "3-5 days", but not "9-5 days".
        if (Number(start) >= Number(tail)) result.splice(0, result.length, ...result.filter(({ text }) => !words(text.slice(head.length)).slice(1).some((word) => this.has(word, 'unit'))));
        const times: Candidate[] = [];
        const isHour = /^\d{1,2}$/.test(start.trim()) && Number(start) <= 23;
        this.fromEndTimes(head, tail, isHour ? `${start.trim()}:00` : start, session, times);
        result.push(...(isHour ? times.sort((a, b) => a.cost - b.cost).slice(0, 3).map((time) => ({ ...time, accept: isRange })) : times));
        const accept = this.keepsStart(start, session);
        for (const candidate of result) candidate.accept ??= accept;
        result.push(...others);
        // The Portuguese "sexta-" is on its way to "sexta-feira".
        result.push(...this.weekdays.filter((name) => name.includes('-') && fold(name).startsWith(fold(typed))).map((name) => ({ text: continueWith(typed, name), cost: -1 })));
      }
      // A dash that ends up as a subtraction is not what "5pm - 7" is waiting for.
      for (const candidate of result) if (/\s-\s/.test(candidate.text)) candidate.accept ??= isRange;
    }

    if (mode === 'range' && !fuzzy) {
      this.fromTwoDays(typed, session, result);
      this.fromNextDay(typed, session, result);
      this.fromDayInCase(typed, session, result);
      this.fromTimedStart(typed, session, result);
      const known = this.beforeEnd(typed, session);
      if (known) return this.candidates(known, mode, session, false);
      // "mon-fir" is Friday, and not on its way to "first".
      const [, first = '', turned = ''] = /^(\p{L}+\.?\s?[-–]\s?)(\p{L}{3})$/u.exec(typed) ?? [];
      const last = turned && !this.has(fold(turned), 'weekday') ? this.locale.weekdays.findIndex((names) => names.some((name) => fold(name) === fold(turned[0]! + turned[2]! + turned[1]!))) : -1;
      if (last >= 0 && this.has(words(first)[0] ?? '', 'weekday')) result.push({ text: first + this.weekdays[last]!, cost: -1 });
    }
    // "Q4-2" is on its way to a year.
    if (/^\p{L}\d[-–]\d+$/u.test(typed)) result.splice(0, result.length, ...result.filter(({ text }) => !/\s/.test(text)));
    if (/\p{L}\S*\s\d{1,2}[-–]\d{1,2}$/u.test(typed) && words(typed).some((word) => (['month', 'weekday', 'relativeDay'] as const).some((type) => this.has(word, type)))) {
      // "June 1-7" has a month already, and "tomorrow 2-4" is about hours.
      const isMonth = ({ text }: Candidate) => words(text.slice(typed.length)).some((word) => this.has(word, 'month'));
      result.splice(0, result.length, ...result.filter((candidate) => !isMonth(candidate)));
    }

    if (!typed && session.isPast) {
      for (const candidate of result) {
        candidate.accept = (value) => (value.kind === 'range' ? value.start : value).date.getTime() <= session.now;
      }
    }

    // "on the 2" to "on the 2nd", and "the 15t" to "the 15th".
    const [, day, letter = ''] = /\bthe (\d{1,2})(\p{L}?)$/iu.exec(typed) ?? [];
    const suffix = day && this.locale.tag.startsWith('en') ? ordinalOf(Number(day)) : '';
    if (suffix && suffix.startsWith(fold(letter))) result.push({ text: typed + suffix.slice(letter.length), cost: 0 });

    // "0930" is the end of September first, but may be meant as a time.
    if (/^\d{4}$/.test(typed)) result.push({ text: `${typed.slice(0, 2)}:${typed.slice(2)}`, cost: 0, accept: (value) => hasTime(value.kind === 'range' ? value.start : value) });

    // Something complete can still be made more precise.
    const complete = /\S$/u.test(typed) && mode === 'date' ? session.read(typed, mode) : null;
    if (complete?.kind === 'date') {
      const isWord = !/(?<!\p{L})\p{L}$/u.test(typed);
      if (complete.precision === 'day' && isWord && !this.awaitsMore(typed)) this.fromTimes(`${typed} `, '', COST.continuation, result);
      if (complete.precision === 'month' || complete.precision === 'quarter') {
        this.addYears(`${typed} `, '', COST.continuation, session, result);
      }
    }
    return result;
  }

  /** What can follow "first Friday of the ", if that is what the input ends with. */
  private periodsAfter(head: string): string[] | undefined {
    if (['before', 'after', 'starting'].some((type) => this.endsWith(head, type as Meaning['type']))) return undefined;
    if (!this.matches(BEFORE_PERIOD, head) || (this.endsWithConnector(head) && this.contextOf(head) === 'week')) return undefined;
    const [, small = ''] = /\s(\S+(?: \S+)?) $/u.exec(head) ?? [];
    const periods = this.periods.get(fold(small)) ?? this.periods.get(words(head).at(-1) ?? '');
    if (!periods) return undefined;
    // Only months have a 15th.
    const isMonth = (word: string) => this.vocabulary.phrases.get(word)?.some((meaning) => meaning.type === 'unit' && meaning.unit === 'month');
    return /\d/.test(head) ? [...periods].filter((text) => words(text).some(isMonth)) : [...periods];
  }

  /** "week of " to "week of May 20" and "weekend of " to "weekend of May 18", with the first days of the next few weeks. */
  private fromWeeks(head: string, tail: string, session: Session): Candidate[] | null {
    const [filler, week, ...others] = words(head).reverse();
    const isUnit = (unit: Unit) => this.vocabulary.phrases.get(week ?? '')?.some((meaning) => meaning.type === 'unit' && meaning.unit === unit) ?? false;
    const isWeekend = isUnit('weekend');
    if (!(isWeekend || isUnit('week')) || !this.isFiller(filler!) || others.some((word) => !this.isFiller(word))) return null;
    // "semana del 13 de mayo", and not "semana de 13 de mayo".
    const contracted = /^d[ei]$/.test(filler!) ? { es: 'del', fr: 'du', it: 'del' }[this.locale.tag.slice(0, 2)] : undefined;
    if (contracted && tail) return null;
    // "week of mo" to "week of Monday".
    if (!isWeekend && /^\p{L}{2,}$/u.test(tail)) {
      const days = this.weekdays.filter((name) => fold(name).startsWith(fold(tail)));
      if (days.length > 0) return days.map((name, i) => ({ text: head + continueWith(tail, name), cost: i / 100 }));
    }
    const start = contracted ? head.replace(/\S+\s+$/u, `${contracted} `) : head;
    const template = this.dayTemplate();
    if (!template) return null;
    const first = isWeekend ? session.today + mod(6 - weekdayOf(session.today), 7) : session.today - mod(weekdayOf(session.today) - this.locale.weekStart, 7);
    return [0, 1, 2, 3, 4, 5].map((i) => {
      const { month, day } = fromEpochDay(first + 7 * i);
      const text = template.replace('{d}', String(day)).replace('{month}', this.monthsOfDays[month - 1]!);
      return { text: start + continueWith(tail, text), cost: i / 100 };
    }).filter(({ text }) => fold(text).startsWith(fold(start + tail)));
  }

  /** "KW " to "KW 20", with the numbers of the next few weeks. */
  private fromWeekNumbers(typed: string, session: Session, result: Candidate[]): void {
    const [, word = '', space = '', digit = ''] = /^(\p{L}{2,})(\s*)(\d?)$/u.exec(typed) ?? [];
    if (!this.vocabulary.phrases.get(fold(word))?.some((meaning) => meaning.type === 'unit' && meaning.unit === 'week')) return;
    const { today } = session;
    const current = Math.floor((today - isoWeekStart(isoWeekYear(today), 1)) / 7) + 1;
    // "Woche " is more likely on its way to "diese Woche".
    const extra = digit || word.length < 4 ? 0.5 : 2.5;
    for (let week = digit ? 1 : current; week <= 52; week++) {
      const text = String(week);
      const isNear = week >= current && week < current + (digit ? 10 : 4);
      if (isNear && text.startsWith(digit)) result.push({ text: `${word}${space || ' '}${text}`, cost: extra + (week - current) / 100 });
    }
  }

  /** "June 3 for " to "June 3 for 2 weeks". */
  private fromLengths(head: string, tail: string, isTimed: boolean, result: Candidate[]): void {
    const [, digits = '', gap = ' ', letters = ''] = /^(\d*)(\s*)(\p{L}*)$/u.exec(tail) ?? [];
    const amounts = digits ? [Number(digits)] : letters ? [] : isTimed ? [1, 2, 30] : [2, 3, 1];
    const units: readonly Unit[] = isTimed ? ['hour', 'minute'] : ['day', 'week', 'month', 'year'];
    const templates = units.flatMap((unit) => this.phrases.date.filter(({ template }) => {
      const [name = ''] = words(withForm(template, 0).replace('{n}', ''));
      return /^\{n\} (?:\{[^}]*\}|\p{L}+)$/u.test(template) && this.vocabulary.phrases.get(name)?.some((meaning) => meaning.type === 'unit' && meaning.unit === unit);
    }).slice(0, 1));
    templates.forEach((phrase, i) => amounts.forEach((value, j) => {
      if (!digits && (value === 30) !== (isTimed && i === 1)) return;
      const text = this.render(phrase, { value, text: String(value) })?.slice(String(value).length + 1);
      if (!text || !fold(text).startsWith(fold(letters))) return;
      const written = digits ? `${digits}${gap || ' '}${continueWith(letters, text)}` : `${value} ${text}`;
      result.push({ text: head + written, cost: i / 50 + j / 100, accept: isRange });
    }));
    // "june 1 for a week".
    const [one = []] = this.locale.numbers;
    const singles = letters && !digits ? this.phrases.date.filter(({ template }) => /^\p{L}+ \p{L}+$/u.test(template) && one.some((word) => fold(template).startsWith(`${fold(word)} `))) : [];
    singles.filter(({ template }) => fold(template).startsWith(fold(tail))).forEach(({ template }, i) => result.push({ text: head + continueWith(tail, template), cost: i / 100, accept: isRange }));
  }

  /** How a day of a month is written: "May 17", "17 May", "17. Mai" and "17 de mayo". */
  private dayTemplate(): string | undefined {
    const template = this.locale.phrases.find((phrase) => /^\{d\}\S*(?: \p{L}+)? \{month\}$|^\{month\} \{d\}$/u.test(phrase));
    // British English has the phrases of American English.
    return template === '{month} {d}' && this.vocabulary.shortOrder === 'dmy' ? '{d} {month}' : template;
  }

  /** "June 3 - " to "June 3 - June 7": a few days, one week and two. */
  private daysFrom(start: DateResult): string[] {
    const template = this.dayTemplate();
    if (!template) return [];
    const first = toEpochDay(start.year, start.month, start.day);
    return [4, 7, 14].map((days) => {
      const { month, day } = fromEpochDay(first + days);
      return template.replace('{d}', String(day)).replace('{month}', this.monthsOfDays[month - 1]!);
    });
  }

  /** The days that a stretch of days beginning on a weekday ends on: Friday or Sunday, and then the ones that follow. */
  private weekdaysAfter(typed: string, start: DateResult): string[] {
    const first = mod(toEpochDay(start.year, start.month, start.day) + 4, 7);
    const last = lastWeekday(first);
    const days = [last, ...[1, 2, 3, 4, 5, 6].map((i) => (first + i) % 7).filter((day) => day !== last)];
    // The Portuguese "a" is an article too, but not in "sexta-feira a domingo".
    return days.filter((day) => /(?:^|\s)a $/i.test(typed) || this.fitsArticle(typed, { template: '{weekday}', weekday: day }, this.weekdays[day]!)).map((day) => this.weekdays[day]!);
  }

  /** "wed, may 2" to "wed, may 22", and "Friday 1" to "Friday 17": days that fall on the day of the week. */
  private fromDays(typed: string, session: Session, result: Candidate[]): void {
    const [, head, digit] = /^((?:.*\D)?)(?<![:./+-])([1-3])$/u.exec(typed) ?? [];
    if (!head || !words(head).some((word) => this.has(word, 'weekday')) || words(head).some((word) => this.has(word, 'relative') || this.has(word, 'ordinal'))) return;
    const isNear = !words(head).some((word) => this.has(word, 'month'));
    const needsEnding = this.locale.tag.startsWith('en') && /\bthe $/i.test(head);
    for (let i = 0; i < 10; i++) {
      const day = Number(`${digit}${i}`);
      if (day > 31) return;
      result.push({
        text: `${typed}${i}${needsEnding ? ordinalOf(day) : ''}`,
        cost: 0.045 + i / 1000,
        accept: (value) => {
          const date = value.kind === 'range' ? value.start : value;
          return !hasTime(date) && Number(date.iso.slice(8, 10)) === day && Math.abs(date.date.getTime() - session.now) < (isNear ? 40 : 366) * DAY_MS;
        },
      });
    }
  }

  /** "june " to "june 1" and "june 1" to "june 10", where the month comes first. */
  private fromDaysOfMonth(typed: string, result: Candidate[]): void {
    const [, month = '', digit = ''] = /^(\p{L}+\.?) ([1-3]?)$/u.exec(typed) ?? [];
    if (!this.has(fold(month), 'month') || !this.dayTemplate()?.startsWith('{month}')) return;
    for (let i = 0; i < 10; i++) {
      const day = Number(digit + i);
      if (day > 0 && day <= 31) result.push({ text: `${month} ${day}`, cost: COST.continuation + 0.5 + i / 100 });
    }
  }

  /** "5/1" to "5/16" and, where the day comes first, "24/0" to "24/05": the next dates that begin like that. */
  private fromNumericDates(typed: string, session: Session, result: Candidate[]): void {
    const [, head = '', first, mark = '', digit] = /^((?:.*[^\d./-]|.*\s-)?)(\d{1,2})([./-])(\d)$/u.exec(typed) ?? [];
    const { shortOrder } = this.vocabulary;
    if (!first || (shortOrder !== 'mdy' && shortOrder !== 'dmy') || (mark === '-' && !head.trim() && shortOrder === 'mdy')) return;
    const isMonthFirst = shortOrder === 'mdy';
    const { year } = fromEpochDay(session.today);
    const dates = Array.from({ length: 10 }, (_, i) => `${digit}${i}`).flatMap((second) => {
      const [month, day] = isMonthFirst ? [Number(first), Number(second)] : [Number(second), Number(first)];
      if (month < 1 || month > 12 || day < 1 || day > 31) return [];
      const next = [year, year + 1].map((value) => toEpochDay(value, month, day)).find((value) => value >= session.today);
      return next === undefined ? [] : [{ second, away: next - session.today }];
    }).sort((a, b) => a.away - b.away);
    const isLong = (value: Result) => value.kind === 'range' && head.trim() !== '' && (!isRange(value) || value.end.date.getTime() - value.start.date.getTime() > 330 * DAY_MS);
    dates.filter(({ away }) => away < 200).slice(0, 5).forEach(({ second }, i) => {
      result.push({ text: `${typed.slice(0, -1)}${second}`, cost: COST.continuation - 2 + i / 100, accept: (value) => !isLong(value) });
    });
  }

  /** "la fin d" to "la fin du mois" and "am Ende " to "am Ende des Monats", which are phrases without their first word. */
  private fromEdge(typed: string, mode: Mode, session: Session, result: Candidate[]): void {
    const [, small = '', rest = '', word = ''] = /^(\p{L}+['’]?\s*)((\p{L}{3,}).*)$/u.exec(typed) ?? [];
    const { start = [], middle = [], end = [] } = this.locale.words;
    if (!rest || !this.isFiller(small.trim()) || ![...start, ...middle, ...end].some((name) => fold(name).startsWith(fold(word)))) return;
    for (const candidate of this.candidates(rest, mode, session, false)) {
      if (this.has(words(candidate.text)[0] ?? '', 'edge')) result.push({ ...candidate, text: small + candidate.text, cost: candidate.cost + 0.3 });
    }
  }

  /** "tomorrow at 9 3" to "tomorrow at 9 30". */
  private fromSpacedMinutes(typed: string, session: Session, result: Candidate[]): void {
    const [, head = '', digit] = /^(.*?)(?<![\d:./+-])(?:1?\d|2[0-3]) ([345])$/u.exec(typed) ?? [];
    if (!digit || !(this.awaitsTime(head) || session.read(head.trim(), 'date')?.kind === 'date')) return;
    result.push({ text: `${typed}${digit === '4' ? 5 : 0}`, cost: -0.5, accept: (value) => hasTime(value.kind === 'range' ? value.start : value) });
  }

  /** "on the " to "on the 17th": tomorrow and the days that things are often due on. */
  private fromNextDays(typed: string, session: Session, result: Candidate[]): void {
    if (!this.locale.tag.startsWith('en') || !/(?:^|\s)on the $/i.test(typed)) return;
    const { day } = fromEpochDay(session.today);
    const days = typed.trim().length > 6 ? [1, 15, 10, 20] : [1, 2, 3, 7].map((offset) => fromEpochDay(session.today + offset).day).concat(day < 14 ? 15 : 1);
    [...new Set(days)].forEach((next, i) => result.push({ text: `${typed}${next}${ordinalOf(next)}`, cost: i / 100 - 0.2 }));
  }

  /** "tw" to "two weeks" and "thr" to "three days". */
  private fromNumberNames(typed: string, result: Candidate[]): void {
    if (!/^\p{L}{2,}$/u.test(typed)) return;
    const templates = this.phrases.date.filter(({ template }) => /^\{n\} \{[^}]*\}$/.test(template)).slice(0, 3);
    this.locale.numbers.slice(1, 12).forEach((names, i) => {
      const name = names.find((word) => !word.includes(' ') && fold(word).startsWith(fold(typed)));
      if (!name) return;
      templates.forEach((phrase, j) => {
        const text = this.render(phrase, { value: i + 2, text: name });
        if (text) result.push({ text: continueWith(typed, text), cost: 0.05 + i / 20 + j / 100 });
      });
    });
  }

  /** "às 5 da " to "às 5 da tarde" and "um 5 uhr n" to "um 5 uhr nachmittags". */
  private fromPartsAfterHour(typed: string, result: Candidate[]): void {
    const [, head = '', at = '', digits, tail = ''] = /^((.*?)(\d{1,2})(?:[:.]\d{2}| ?h(?:\d{2})?| (?:uhr|uur|heures?|horas?))? )([\p{L}'’].*)$/iu.exec(typed) ?? [];
    const hour = Number(digits);
    if (!digits || hour < 1 || hour > 11 || !(this.awaitsTime(at) || /\d\D/.test(head.trimEnd()))) return;
    const isLikely = [hour > 4, hour < 7, hour > 4];
    PARTS_AFTER_HOUR[this.locale.tag.slice(0, 2)]?.forEach((part, i) => {
      if (isLikely[i] && fold(part).startsWith(fold(tail))) result.push({ text: head + continueWith(tail, part), cost: 0.01 + i / 100, accept: (value) => hasTime(value.kind === 'range' ? value.start : value) });
    });
  }

  /** "second tuesday" to "second tuesday of the month", and "le premier lundi d" to "le premier lundi du mois". */
  private fromNthWeekday(typed: string, mode: Mode, session: Session, result: Candidate[]): void {
    const list = [...typed.matchAll(/\S+/g)];
    const isNth = (word = '') => (this.has(fold(word), 'ordinal') || this.has(fold(word), 'relative')) && !this.has(fold(word), 'filler');
    const first = [0, 1, 2].find((i) => isNth(list[i]?.[0])) ?? -1;
    if (first < 0) return;
    const { workday = [] } = this.locale.units;
    const count = [1, 2].find((words) => {
      const name = fold(list.slice(first + 1, first + 1 + words).map(([word]) => word).join(' '));
      return this.has(name, 'weekday') || workday.some((word) => word.length > 2 && fold(word) === name);
    });
    const last = count && list[first + count];
    if (!last) {
      // "am ersten Mont" to "am ersten Montag des Monats", where the phrases have the word in another form.
      const [, start = '', part = ''] = /^(.*\s)(\p{L}+)$/u.exec(typed) ?? [];
      if (list.length !== first + 2 || (first === 0 && (part.length < 2 || !this.locale.tag.startsWith('en') || !this.has(fold(list[0]![0]), 'ordinal'))) || !part) return;
      this.weekdays.filter((name) => fold(name).startsWith(fold(part))).forEach((name, i) => {
        const following: Candidate[] = [];
        this.fromNthWeekday(`${start}${continueWith(part, name)}`, mode, session, following);
        result.push(...following.slice(0, 2).map((candidate, j) => ({ ...candidate, cost: 0.2 + i / 100 + j / 10 })));
      });
      return;
    }
    const end = last.index + last[0].length;
    const tail = typed.slice(end + 1);
    // "first Monday of " waits for a month.
    if (tail.endsWith(' ')) return;
    if (!tail && (mode === 'range' || /\s$/.test(typed) || !this.has(fold(list[first]![0]), 'ordinal'))) return;
    const names = workday.map((name) => fold(name));
    const rests = this.locale.phrases.flatMap((phrase) => {
      const [, nth = '', name = '', rest = ''] = /^(?:\S+ )??(\S+) (\{weekday[^}]*\}|\p{L}+|\p{L}+ \p{L}+) ((?:\p{L}|['’])[^{}]*)$/u.exec(phrase) ?? [];
      return isNth(nth) && (name.startsWith('{') || names.includes(fold(name))) ? [{ rest, isOwn: fold(nth) === fold(list[first]![0]) }] : [];
    }).sort((a, b) => Number(b.isOwn) - Number(a.isOwn));
    [...new Set(rests.map(({ rest }) => rest))].filter((rest) => fold(rest).startsWith(fold(tail)))
      .forEach((rest, i) => result.push({ text: typed.slice(0, end) + (tail ? ' ' + continueWith(tail, rest) : ` ${rest}`), cost: 0.02 + i / 100 - (tail ? 1 : 0) }));
    // "am ersten Montag i" to "am ersten Montag im Juni".
    const of = this.locale.rangePhrases.flatMap((phrase) => /\p{L} (\p{L}+) \{month\}$/u.exec(phrase)?.[1] ?? [])[0];
    if (tail && of && fold(tail) !== fold(of) && fold(of).startsWith(fold(tail))) {
      this.fromMonths(`${typed.slice(0, end)} ${continueWith(tail, of)} `, '', session, result, 0.1);
    }
  }

  /** "del 3" to "del 3 al 7 de junio". */
  private fromFirstDay(head: string, tail: string, session: Session): Candidate[] {
    const [, digits, dot = '', space, letters = ''] = /^(\d{1,2})(\.?)(?:(\s+)(\p{L}*))?$/u.exec(tail) ?? [];
    const joint = this.jointAfter(head);
    if (!digits || !joint || !fold(joint).startsWith(fold(letters)) || (dot && !this.locale.ordinalDot)) return [];
    const start = `${head}${digits}${this.locale.ordinalDot ? '.' : ''}${space ?? ' '}${continueWith(letters, joint)}`;
    return this.daysAfter(Number(digits), session).map((text, i) => ({ text: `${start} ${text}`, cost: i / 100 }));
  }

  /** What "from the 3rd to" is likely to go on with, where people write the day first: "7 June". */
  private daysAfter(day: number, session: Session): string[] {
    const template = this.locale.phrases.find((phrase) => /^\{d\}\S*(?: \p{L}+)? \{month\}$/u.test(phrase));
    if (!template || this.vocabulary.shortOrder !== 'dmy' || day < 1) return [];
    const { day: today } = fromEpochDay(session.today);
    return [0, 1].flatMap((offset) => {
      const month = mod(session.month - 1 + offset + (day < today ? 1 : 0), 12);
      const last = offset === 0 ? [4, 7] : [4];
      return (day > 24 ? [2] : last).map((length) => day + length).filter((end) => end <= (day > 24 ? 30 : 28)).map((end) => template.replace('{d}', String(end)).replace('{month}', this.monthsOfDays[month]!));
    });
  }

  /** "3-7 " and "del 3 al 7 " go on with a month rather than with "days". */
  private fromTwoDays(typed: string, session: Session, result: Candidate[]): void {
    const [, from = '', first, joint, last, letters] = /^(?:(\D+) )?(\d{1,2})\.?\s*(-|–|—|\s\D+\s)\s*(\d{1,2})\.? (\p{L}*)$/u.exec(typed) ?? [];
    const { at = [] } = this.locale.words;
    const start = Number(first);
    if (!joint || letters === undefined || start < 1 || Number(last) <= start || Number(last) > 31) return;
    if (/\p{L}/u.test(joint) && !this.endsWith(joint, 'to')) return;
    if (from && !this.has(fold(from), 'from')) return;
    const head = typed.slice(0, typed.length - letters.length);
    const isAmount = ({ text }: Candidate) => words(text.slice(head.length)).slice(0, 2).some((word) => this.has(word, 'unit') && !this.has(word, 'hourMark')) && text.startsWith(head);
    // "from 3 to 7 days" says nothing, and "3-7 days" is rare.
    if (from) result.splice(0, result.length, ...result.filter((candidate) => !isAmount(candidate)));
    else for (const candidate of result) if (isAmount(candidate)) candidate.cost += 1;
    // "dalle 9 alle 17" are hours.
    if (from && at.some((word) => fold(word) === fold(from))) return;
    const template = this.dayTemplate()?.replace(/^\{d\}\S* /, '') ?? '{month}';
    const name = template.includes('{d}') ? '{month}' : template;
    const { day: today } = fromEpochDay(session.today);
    this.monthsOfDays.forEach((month, i) => {
      const text = name.replace('{month}', month);
      const offset = mod(i + 1 - session.month - (start < today ? 1 : 0), 12);
      if (fold(text).startsWith(fold(letters)) && (letters || offset < 4)) result.push({ text: head + continueWith(letters, text), cost: offset / 100 - 0.5 });
    });
  }

  /** "today and " to "today and tomorrow", and "tomorrow a" to "tomorrow and Friday": only the day after can follow. */
  private fromNextDay(typed: string, session: Session, result: Candidate[]): void {
    const { and: ands = [], tomorrow = [], dayAfterTomorrow = [] } = this.locale.words;
    const [, head = '', tail = ''] = /^(\p{L}+(?: \p{L}+)?\s+)(\S.*)$/u.exec(typed) ?? [];
    const and = ands.find((word) => fold(`${word} `).startsWith(fold(tail).slice(0, word.length + 1)));
    if (!tail || !and || this.withoutFrom(typed) !== typed) return;
    const day = session.read(head.trim(), 'date');
    const [first = ''] = words(head);
    if (day?.kind !== 'date' || hasTime(day) || day.precision !== 'day' || !(this.has(first, 'relativeDay') || this.has(first, 'weekday'))) return;
    const next = toEpochDay(day.year, day.month, day.day) + 1;
    const names = [next === session.today + 1 ? tomorrow[0] : next === session.today + 2 ? dayAfterTomorrow[0] : undefined, this.weekdays[weekdayOf(next)]];
    const isWritten = fold(tail).startsWith(`${fold(and)} `);
    const days = names.filter((name) => name !== undefined).map((name) => `${and} ${name}`).filter((text) => fold(text).startsWith(fold(tail)));
    if (isWritten) result.splice(0);
    days.forEach((text, i) => result.push({ text: head + continueWith(tail, text), cost: i / 100 - (tail.length > 1 ? 1 : 0.02) }));
  }

  private isArticle(word: string): boolean {
    return this.matches(AFTER_ARTICLE, ` ${word} `);
  }

  /** The word for "to" that goes with a word for "from": "du lundi au vendredi". */
  private jointAfter(typed: string): string | undefined {
    const { from = [], to = [], and = [], at = [] } = this.locale.words;
    const start = fold(typed);
    const isBetween = this.isBetween(words(typed)[0] ?? '');
    const [first] = from.filter((name) => start.startsWith(`${fold(name)} `)).sort((a, b) => b.length - a.length);
    // "dalle 9 alle 17" and "entre las 9 y las 17".
    if (first && at.includes(first)) return isBetween ? [and[0], ...first.split(' ').slice(1)].join(' ') : to.find((name) => at.includes(name));
    const [own] = this.locale.rangePhrases.map((phrase) => /^(\S+(?: \S+)?) \{weekday[^}]*\} (.+) \{until\}$/.exec(phrase))
      .filter((match) => match !== null && start.startsWith(`${fold(match[1]!)} `)).sort((a, b) => b![1]!.length - a![1]!.length);
    return own?.[2] ?? (isBetween ? and : to)[0];
  }

  /** "entre las 9 y las " to "entre las 9 y las 17:00", where the word for "and" has an article. Returns false for anything else. */
  private fromSecondHour(head: string, tail: string, session: Session, result: Candidate[]): boolean {
    const { from = [], at = [] } = this.locale.words;
    const joint = fold(this.jointAfter(head) ?? '');
    const start = fold(head);
    const isHour = joint.includes(' ') && start.endsWith(` ${joint} `) && from.some((name) => at.includes(name) && start.startsWith(`${fold(name)} `));
    if (!isHour) return false;
    const first = this.withoutFrom(head.trim().split(/\s+/u).slice(0, -joint.split(' ').length).join(' '));
    this.fromEndTimes(head, tail, /^\d{1,2}$/.test(first) ? `${first}:00` : first, session, result);
    return true;
  }

  /** "from tom" to "from tomorrow to Friday". */
  private fromStarts(head: string, tail: string, session: Session): Candidate[] {
    const result: Candidate[] = [];
    const starts: Candidate[] = [];
    this.fromPhrases(head, tail, 'date', session, false, starts);
    // "from 3 days" is no way to begin.
    const isThis = (word = '') => this.vocabulary.phrases.get(word)?.some((meaning) => meaning.type === 'relative' && meaning.value === 0);
    const isRare = ([word, next = '']: string[]) => this.has(word ?? '', 'in') || (isThis(word) && this.has(next, 'weekday'));
    const usable = starts.filter(({ text }) => !isRare(words(text.slice(head.length))) && ((!/^\d/.test(tail) && !/^\d/.test(text.slice(head.length))) || (/\p{L}/u.test(tail) && !words(text.slice(head.length)).some((word) => this.has(word, 'unit')))));
    for (const candidate of usable) {
      // "from m" is more likely Monday to Friday than May to June, and "from this Friday" is rare.
      const first = words(candidate.text.slice(head.length)).find((word) => !this.nouns.has(word)) ?? '';
      candidate.cost += this.has(first, 'weekday') ? 0 : (['relative', 'unit', 'edge'] as const).some((type) => this.has(first, type)) ? 0.3 : 0.05;
    }
    for (const { text, cost } of usable.sort((a, b) => a.cost - b.cost).slice(0, 3)) {
      const next: Candidate[] = [];
      this.fromStart(`${text} `, session, next);
      result.push(...next.sort((a, b) => a.cost - b.cost).slice(0, 4).map((candidate, i) => ({ ...candidate, cost: candidate.cost + cost + i / 50 })));
    }
    return [...result, ...this.fromFirstDay(head, tail, session)];
  }

  /** "tomorrow 9am " to "tomorrow 9am to 5pm", and "3 days ago to" to "3 days ago to today". */
  private fromTimedStart(typed: string, session: Session, result: Candidate[]): void {
    const [, head = '', tail = ''] = /^(.*\S\s+)(\p{L}*)$/u.exec(typed) ?? [];
    if (!head || this.withoutFrom(typed) !== typed || this.endsWithConnector(head)) return;
    // "vendredi a" is on its way to "vendredi au dimanche", because "à" is written with an accent.
    if (tail && !this.locale.words.to?.includes(tail.toLowerCase())) return;
    const start = session.read(head.trim(), 'date');
    if (start?.kind !== 'date') return;
    const isDay = words(head).some((word) => (['weekday', 'relativeDay', 'month', 'date'] as const).some((type) => this.has(word, type)));
    if (!tail && !(hasTime(start) && isDay)) return;
    // The Spanish "a las" is about hours, and the Turkish "'dan" belongs to the word before it.
    const { to = [], at = [] } = this.locale.words;
    const joint = tail || (to.find((name) => at.includes(name)) ?? (to[0]?.startsWith("'") ? undefined : to[0]));
    if (!joint) return;
    for (const candidate of this.candidates(`${head}${joint} `, 'range', session, false)) {
      if (tail) result.push({ ...candidate, cost: candidate.cost + 0.5 });
      else if (/^\d/.test(candidate.text.slice(head.length + joint.length + 1))) result.push({ ...candidate, cost: candidate.cost + 0.5, accept: (value) => value.kind === 'range' && hasTime(value.end) && isRange(value) });
    }
  }

  /** The Turkish "3 hazirandan " to "3 hazirandan 7 hazirana": the end of the month's name is all that says "from" and "to". */
  private fromDayInCase(typed: string, session: Session, result: Candidate[]): void {
    const [, first, day, name = '', last, tail = ''] = /^(.*?(\d{1,2}) (\p{L}+) )(?:(\d{1,2})(?: (\p{L}*))?)?$/u.exec(typed) ?? [];
    if (!first) return;
    // The month itself, and the next one.
    const own = this.continuations.find(({ key }) => key === fold(name));
    const [same, next] = own?.phrases.map(({ template }) => template).filter((template) => template.startsWith('{d} ')) ?? [];
    const start = same && next ? session.read(first.trim(), 'date') : null;
    if (start?.kind !== 'date') return;
    const later = [4, 7, 14].map((days) => fromEpochDay(toEpochDay(start.year, start.month, start.day) + days));
    const ends = last ? [{ day: Number(last), month: Number(last) > Number(day) ? start.month : 0 }] : later;
    ends.forEach((end, i) => {
      const text = (end.month === start.month ? same! : next!).replace('{d}', String(end.day));
      if (fold(text).startsWith(fold(last ? `${last} ${tail}` : ''))) result.push({ text: first + text, cost: i / 100 - (last ? 0.5 : 0.05) });
    });
  }

  /** "dalle 9 a" and "dalle 9 al" are on their way to "dalle 9 alle ", and not to "altro ieri" or "aprile". */
  private beforeEnd(typed: string, session: Session): string | null {
    const [, begin = '', part = ''] = /^(\p{L}+ .*\S )(\p{L}{1,2})$/u.exec(typed) ?? [];
    if (part && this.isBetween(words(begin)[0]!) && !this.endsWithConnector(begin) && session.read(this.withoutFrom(begin).trim(), 'date')) {
      // "between May 20 a" waits for "and".
      const { and = [] } = this.locale.words;
      const word = and.find((name) => fold(name) !== fold(part) && fold(name).startsWith(fold(part)));
      if (word) return `${begin}${word} `;
    }
    const [, start = '', joint = ''] = /^(\p{L}+(?: \p{L}+)? \d{1,2}(?::\d\d)?h? )(\p{L}{1,2})$/u.exec(typed) ?? [];
    if (!joint || !this.has(words(start)[0]!, 'from') || !this.isForHours(/^\D+/.exec(start)![0])) return null;
    const word = this.jointAfter(start);
    return word && fold(word) !== fold(joint) && fold(word).startsWith(fold(joint)) ? `${start}${word} ` : null;
  }

  /** "from June 5 " to "from June 5 to June 7". */
  private fromStart(typed: string, session: Session, result: Candidate[]): void {
    const [first = ''] = words(typed);
    if (!typed.endsWith(' ') || !this.has(first, 'from') || this.endsWithConnector(typed) || this.endsWithOf(typed)) return;
    const start = session.read(this.withoutFrom(typed).trim(), 'date');
    if (start?.kind !== 'date') return;
    const joint = this.jointAfter(typed);
    if (words(typed).slice(1).some((word) => this.has(word, 'and') && !this.isArticle(word))) {
      // "entre le 3 et le " waits for a day.
      const [, day] = /(?:^|\s)(\d{1,2})\.?$/.exec(this.withoutFrom(typed).trim().replace(/\s+\S+\s+\S+$/u, '')) ?? [];
      const isWeekday = !/\d/.test(typed) && this.weekdays.some((name) => fold(typed).includes(` ${fold(name)} `));
      const days = isWeekday ? this.weekdaysAfter(typed, start) : day ? this.daysAfter(Number(day), session) : this.daysFrom(start);
      result.push(...days.map((text, i) => ({ text: typed + text, cost: i / 100 })));
      return;
    }
    if (joint) result.push(...this.candidates(`${typed}${joint} `, 'range', session, false));
  }

  /** "a las 5 de " to "a las 5 de la tarde": the last word is the beginning of one that parts of the day follow. */
  private fromParts(head: string, tail: string, session: Session, result: Candidate[]): void {
    const small = `${words(head).at(-1) ?? ''} `;
    for (const { key, written, phrases } of this.continuations) {
      if (!key.startsWith(small)) continue;
      for (const [i, { template }] of phrases.entries()) {
        const text = `${written.slice(small.length)} ${template}`;
        if (this.has(fold(template), 'time') && fold(text).startsWith(fold(tail))) {
          result.push({ text: head + continueWith(tail, text), cost: i / 100, accept: (value) => hasTime(value.kind === 'range' ? value.start : value) && session.now > 0 });
        }
      }
    }
  }

  /** "in t" to "in two days" and "in ten minutes". */
  private fromNumberWords(head: string, tail: string, result: Candidate[]): void {
    if (!/^\p{L}+$/u.test(tail)) return;
    const own = fold(head) + '{n} ';
    const templates = this.phrases.date.filter(({ template }) => fold(template).startsWith(own)).slice(0, 6);
    // Words for "one" have a gender, so the phrases with them are written out.
    const [one = []] = this.locale.numbers;
    this.phrases.date.filter(({ template }) => one.some((word) => fold(template).startsWith(`${fold(head)}${fold(word)} `)) && fold(template).startsWith(fold(head + tail)))
      .forEach(({ template }, i) => result.push({ text: continueWith(head + tail, template), cost: i / 100 }));
    const numbers = this.locale.numbers.slice(0, 20).map((names, i) => ({ value: i + 1, names })).slice(1).filter(({ names: [name = ' '] }) => !name.includes(' '));
    for (const [j, phrase] of templates.entries()) {
      const { template } = phrase;
      const unit = /\{([^{}|]+)\|/.exec(template)?.[1] ?? '';
      // The Portuguese "duas semanas" agrees with "uma semana".
      const gender = one.findIndex((word) => this.phrases.date.some((other) => fold(other.template) === `${fold(head)}${fold(word)} ${fold(unit)}`));
      let i = 0;
      for (const { value, names } of numbers) {
        const name = [names[gender], names[0]].find((candidate) => candidate && !candidate.includes(' '));
        const text = name && fold(name).startsWith(fold(tail)) ? this.render(phrase, { value, text: name }) : null;
        if (text) result.push({ text: continueWith(head + tail, text), cost: 0.05 + i++ / 25 + j / 25 + (value > 12 ? 1 : 0) });
      }
    }
  }

  /** "a las 5 y " to "a las 5 y media". Returns whether there is anything like that. */
  private fromLastMinutes(head: string, tail: string, session: Session, result: Candidate[]): boolean {
    if (!tail || this.endsWith(head, 'and')) return false;
    const names = Object.keys(this.locale.minutes).filter((name) => fold(name).startsWith(fold(tail)) && this.isLastMinutes(`${name} `));
    // "5pm and a half" says nothing.
    const at = names.length > 0 && !/\d ?[ap]m\s*$/i.test(head) ? session.read(head.trim(), 'date') : null;
    if (at?.kind !== 'date' || !hasTime(at)) return false;
    names.slice(0, 5).forEach((name, i) => result.push({ text: head + continueWith(tail, name), cost: i / 100 }));
    return tail.includes(' ');
  }

  /** True for "et demie", which comes after the hour. */
  private isLastMinutes(head: string): boolean {
    const list = words(head);
    const { count = 1 } = this.phraseAtEnd(head) ?? {};
    const first = list.at(-count) ?? '';
    const isPart = this.has(first, 'and') || this.matches(MINUS, first);
    // The "half" in "first half " is no half past.
    const previous = list.at(-count - 1) ?? '';
    return isPart || this.has(previous, 'ordinal') || this.has(previous, 'relative');
  }

  /** True for "in 3 " and "last 7 ", which wait for a unit, unlike "Friday 3 ". */
  private isAmount(head: string): boolean {
    const before = head.replace(/\d+\s+$/u, '');
    return before !== head && before.trim() !== '' && (this.endsWith(before, 'in') || this.isListed(before, '{n}'));
  }

  /** True for "last day of " and "start of ", which a month can follow. */
  private isPartOf(head: string): boolean {
    const [part = '', small = ''] = words(head).slice(-2);
    return this.isFiller(small) && !this.matches(BEFORE_NOUN, head) && (this.has(part, 'edge') || this.has(part, 'half') ||
      this.vocabulary.phrases.get(part)?.some((meaning) => meaning.type === 'unit' && ['day', 'workday', 'week', 'weekend'].includes(meaning.unit)) === true);
  }

  /** True for "first Monday of ". */
  private isNth(head: string): boolean {
    const list = words(head);
    const small = list.at(-1) ?? '';
    if (!(this.isFiller(small) || this.has(small, 'in'))) return false;
    return [1, 2].some((count) => {
      const [nth = '', name] = [list.at(-2 - count), list.slice(-1 - count, -1).join(' ')];
      const isCounted = this.has(name, 'weekday') || this.vocabulary.phrases.get(name)?.some((meaning) => meaning.type === 'unit' && meaning.unit === 'workday');
      return isCounted && (this.has(nth, 'ordinal') || this.has(nth, 'relative') || (/^\d+$/.test(list.at(-3 - count) ?? '') && this.locale.ordinalSuffixes.includes(nth)));
    });
  }

  /** True after "last Friday". */
  private isNamedWeekday(head: string): boolean {
    const [previous = '', last = ''] = words(head).slice(-2);
    return this.has(last, 'weekday') && this.has(previous, 'relative');
  }

  /** The next hours, for "half past ". */
  private fromHoursAlone(head: string, tail: string, session: Session, result: Candidate[]): void {
    for (let i = 1; i <= 12; i++) {
      const hour = String(((session.hour + i - 1) % 12) + 1);
      if (hour.startsWith(tail)) result.push({ text: `${head}${hour}`, cost: i / 100, accept: (value) => hasTime(value.kind === 'range' ? value.end : value) });
    }
  }

  /** "5/" to "5/17", or to "5/6" where the day comes first, and "2024-0" to "2024-05-17". */
  private fromNumbers(head: string, tail: string, session: Session, result: Candidate[]): void {
    const { year, month } = session;
    const { day: today } = fromEpochDay(session.today);
    const push = (text: string, i: number) => {
      if (text.startsWith(tail) && i < 40) result.push({ text: head + text, cost: 0.02 + i / 1000 });
    };
    const two = (value: number) => String(value).padStart(2, '0');
    const isShown = (separator: string) => separator === '/' || separator === this.vocabulary.separator;
    const [, first, separator] = /^(\d{1,2})([./-])$/.exec(tail) ?? [];
    if (first && separator && isShown(separator) && !(separator === '.' && this.locale.ordinalDot)) {
      const value = Number(first);
      const isMonthFirst = this.vocabulary.shortOrder === 'mdy';
      // In "5/20 - 5/", most days are before the first one.
      for (let i = 0; i < (head ? 31 : 5); i++) {
        if (isMonthFirst) push(`${tail}${(value === month ? today + 1 : 1) + i}`, i);
        else push(`${tail}${mod(month - 1 + i + (value < today ? 1 : 0), 12) + 1}`, i);
      }
    }
    const [, typed, middle, last] = /^(\d{4})-(?:(\d{0,2})|(\d{2})-\d?)$/.exec(tail) ?? [];
    if (!typed) return;
    const isNow = (wanted: number) => Number(typed) === year && wanted === month;
    if (last) {
      const from = isNow(Number(last)) && tail.endsWith('-') ? today : 1;
      for (let day = from; day <= 31; day++) push(`${typed}-${last}-${two(day)}`, day - from);
    } else if (middle !== undefined) {
      const from = Number(typed) === year && !middle ? month : 1;
      for (let wanted = from; wanted <= 12; wanted++) push(`${typed}-${two(wanted)}-${two(isNow(wanted) ? today : 1)}`, wanted - from);
    }
  }

  /** "3-5 d" and "3 to 5 d" to "3-5 days". */
  private fromAmounts(typed: string, result: Candidate[]): void {
    const match = /^(.*\d\s*(?:[-–—]|\s\p{L}+\s)\s*(\d+))(\s*)(\p{L}*)$/u.exec(typed);
    if (!match) return;
    const [, head, digits, gap, letters] = match as unknown as [string, string, string, string, string];
    if (!gap && !letters) return;
    const [, first] = /(\d+)\s*(?:[-–—]|\s\p{L}+\s)\s*\d+$/u.exec(head) ?? [];
    this.phrases.date.filter(({ template }) => /^\{n\} (?:\{[^}]*\}|\p{L}+)$/u.test(template)).forEach((phrase, i) => {
      const text = this.render(phrase, { value: Number(digits), text: digits })?.slice(digits.length + 1);
      if (first && Number(first) >= Number(digits)) return;
      if (text && fold(text).startsWith(fold(letters))) {
        result.push({ text: head + gap + continueWith(letters, text), cost: (letters ? 0.02 : 0.2) + i / 1000, accept: isRange });
      }
    });
  }

  /** "30 d" to "last 30 days" and "next 30 days", with the word in front that says which ones. */
  private fromSpans(typed: string, result: Candidate[]): void {
    const [, digits = '', letters = ''] = /^(\d{1,3})\s*(\p{L}+)\s*$/u.exec(typed) ?? [];
    if (!digits) return;
    for (const phrase of this.phrases.range) {
      if (!/^\p{L}+ \{n\} \{[^}]+\}$|^\{[^}]+\} \{n\} \{[^}]+\}$/u.test(phrase.template)) continue;
      const text = this.render(phrase, { value: Number(digits), text: digits });
      const [first = '', , unit = ''] = words(text ?? '');
      if (!text || !this.has(first, 'relative') || !unit.startsWith(fold(letters))) continue;
      // "3 weeks" itself says the same as "next 3 weeks".
      result.push({ text: continueWith(typed.trimEnd(), text.slice(first.length + 1)), cost: phrase.index / 1e5 }, { text, cost: 0.01 + phrase.index / 1e5 });
    }
  }

  /** "from 9" and "tomorrow f" to "from 9am to 5pm". */
  private fromHours(head: string, tail: string, session: Session, result: Candidate[], needsWord = false): void {
    const { words: vocabulary } = this.locale;
    const { from = [], at = [] } = vocabulary;
    // "de 9h à 17h" and "dalle 9 alle 17": the word for hours, where there is one.
    const word = needsWord
      ? (from.find((name) => at.includes(name)) ?? from[0])
      : from.filter((name) => fold(head).trim().endsWith(fold(name))).sort((a, b) => b.length - a.length)[0];
    // "2 Wochen ab 9:00" says nothing.
    if (!needsWord && this.contextOf(`${this.withoutEnd(head)} `) === 'unit') return;
    if (!word || this.matches(CONTRACTED, word) || (this.matches(AFTER_ARTICLE, head) && !at.includes(word)) || / la $/i.test(head) || (needsWord && !fold(word).startsWith(fold(tail)))) return;
    const until = this.jointAfter(`${word} `) ?? '-';
    const starts: Candidate[] = [];
    this.fromTimes(' ', needsWord ? '' : tail, 0, starts);
    const start = needsWord || !tail ? this.writeTime(9, 0) : starts[0]?.text.trim();
    const begin = start ? session.read(start, 'date') : null;
    if (begin?.kind !== 'date' || !begin.time) return;
    const hour = Number(begin.time.slice(0, 2));
    const ends = hour >= 6 && hour <= 10 ? [17, 12] : [hour + 1, hour + 2];
    ends.filter((end) => end < 24).forEach((end, i) => {
      result.push({
        text: `${head}${needsWord ? `${continueWith(tail, word)} ` : ''}${start} ${until} ${this.writeTime(end, 0)}`,
        cost: (needsWord || head.trim().includes(' ') ? -0.05 : 0.1) + i / 100,
        accept: isRange,
      });
    });
  }

  /** "tomorrow from 9" to "tomorrow 9", which can be read. */
  private withoutFrom(start: string): string {
    const list = start.trim().split(/\s+/u);
    for (let i = 0; i < list.length; i++) {
      for (let end = Math.min(i + 3, list.length); end > i; end--) {
        if (this.has(fold(list.slice(i, end).join(' ')), 'from')) return [...list.slice(0, i), ...list.slice(end)].join(' ');
      }
    }
    return start;
  }

  /** "Friday 9" to "Friday 9:00", if there is no Friday the 9th anywhere near. */
  private asHour(first: string, session: Session): string {
    const start = this.withoutFrom(first);
    const list = start.trim().split(/\s+/u);
    const hour = /^\d{1,2}$/.test(list.at(-1)!) ? Number(list.at(-1)) : 24;
    if (hour > 23 || !this.has(fold(list.at(-2) ?? ''), 'weekday')) return start;
    // "Freitag von 14 bis" and "venerdì dalle 14 alle" are about hours, unlike "Freitag 14".
    const word = words(first).at(-2) ?? '';
    const day = this.has(word, 'from') && !this.matches(CONTRACTED, word) ? null : session.read(start.trim(), 'date');
    const isNear = day?.kind === 'date' && !hasTime(day) && Math.abs(day.date.getTime() - session.now) < 40 * DAY_MS;
    return isNear ? start : `${start.trimEnd()}:00`;
  }

  /** True for "between ", which waits for an "and" and not for a "to". */
  private isBetween(head: string): boolean {
    const and = (this.locale.words.and ?? []).map((name) => ` ${fold(name)} `);
    const word = words(head).at(-1);
    return this.locale.rangePhrases.some((phrase) => words(phrase)[0] === word && and.some((name) => fold(phrase).includes(name)));
  }

  /** What to expect after the first half of a range. */
  private contextOfStart(start: string, session: Session): Context {
    if (this.endsWith(start, 'weekday')) return 'week';
    const begin = session.read(start.trim(), 'date');
    if (begin?.kind === 'date' && hasTime(begin)) return 'time';
    // "June - " goes on with July, and "3 June - " with a day.
    const isDay = begin?.kind === 'date' && begin.precision === 'day';
    return this.has(words(start).at(-1) ?? '', 'month') && !isDay ? 'month' : 'other';
  }

  private has(word: string, type: Meaning['type']): boolean {
    return this.vocabulary.phrases.get(word)?.some((meaning) => meaning.type === type) ?? false;
  }

  /** The time that a range ends at. If it starts at one, that is the most likely end. */
  private fromEndTimes(head: string, tail: string, start: string, session: Session, result: Candidate[]): void {
    if (this.matches(AFTER_ARTICLE, head) && !this.awaitsTime(head)) return;
    const begin = session.read(start, 'date');
    if (begin?.kind !== 'date' || !hasTime(begin)) {
      this.fromTimes(head, tail, 0.03, result);
      return;
    }
    const times: Candidate[] = [];
    if (tail) {
      this.fromTimes(head, tail, -0.1, times);
      if (/^[12]$/.test(tail)) {
        // "9 to 1" is on its way to "9 to 17" and "9 to 12", too.
        const [from] = begin.time!.split(':').map(Number) as [number];
        const last = this.locale.hour12 ? 12 : 23;
        [17, 18, 12, 13, 14, 15, 16, 10, 11, 19, 20, 21, 22, 23].filter((hour) => hour > from && hour <= last && String(hour).startsWith(tail))
          .forEach((hour, i) => times.push({ text: head + this.writeTime(hour, 0), cost: i / 200 - 0.03 }));
      }
    } else {
      // "2pm - " is likely to end an hour or two later, and "9am - " with the working day.
      const [hour, minute] = begin.time!.split(':').map(Number) as [number, number];
      const hours = [...(hour <= 10 ? [17 - minute / 60, 12 - minute / 60] : []), hour + 1, hour + 2, hour + 3];
      [...new Set(hours)].filter((end) => end > hour && end < 24).forEach((end, i) => {
        const minutes = Math.round(end * 60) + minute;
        times.push({ text: head + this.writeTime(Math.floor(minutes / 60), minutes % 60), cost: i / 100 - 0.05 });
      });
    }
    // The night is only meant if someone says so: "10pm - 6am".
    const isWritten = /\p{L}/u.test(tail);
    for (const candidate of times) {
      candidate.accept = (value) =>
        isRange(value) && value.kind === 'range' && value.end.time !== null &&
        (isWritten || value.end.iso.slice(0, 10) === value.start.iso.slice(0, 10));
    }
    result.push(...times);
  }

  private writeTime(hour: number, minute: number): string {
    const minutes = String(minute).padStart(2, '0');
    if (!this.locale.hour12) return `${hour}:${minutes}`;
    return `${hour % 12 || 12}${minute ? `:${minutes}` : ''}${this.meridiem(hour < 12 ? 'am' : 'pm')}`;
  }

  /** Written right after the hour, so the Spanish "de la madrugada" is not what is needed here. */
  private meridiem(half: 'am' | 'pm'): string {
    return this.locale.words[half]?.find((word) => !word.includes(' ')) ?? half;
  }

  /** Accepts ranges that start about where the first half on its own says. */
  private keepsStart(start: string, session: Session): (result: Result) => boolean {
    const begin = session.read(start.trimEnd(), 'date');
    return (value) => {
      if (!isRange(value) || value.kind !== 'range') return false;
      if (begin?.kind !== 'date') return true;
      const start = value.start.date.getTime();
      const { now, year } = session;
      // On May 15, "May 1 - Friday" has begun already, while "May 1" on its own is the next one.
      const isUnderWay = start <= now && (value.start.year === year || now - start <= MAX_MOVE);
      if (hasTime(begin)) return value.start.iso === begin.iso || (isUnderWay && value.start.time === begin.time);
      return isUnderWay || Math.abs(start - begin.date.getTime()) <= MAX_MOVE;
    };
  }

  private contextOf(head: string): Context {
    const list = words(head);
    while (list.length > 0 && this.isFiller(list.at(-1)!)) list.pop();
    let last = list.at(-1);
    if (last === undefined) return 'small';
    // "15th of ".
    if (this.locale.ordinalSuffixes.includes(last) && /^\d+$/.test(list.at(-2) ?? '')) last = list.at(-2)!;
    if (/^\d{1,2}$/.test(last)) return 'number';
    const meanings = this.vocabulary.phrases.get(last) ?? [];
    if (meanings.some(({ type }) => type === 'month')) return 'month';
    const isSmall = this.isFiller(words(head).at(-1)!);
    const unit = meanings.find((meaning) => meaning.type === 'unit');
    if (unit?.type === 'unit' && !isSmall) return unit.unit === 'week' && list.length > 1 && !/^\d+$/.test(list.at(-2)!) && !this.has(list.at(-2)!, 'number') ? 'week' : 'unit';
    return isSmall ? 'small' : 'other';
  }

  /** Whether the locale has phrases that begin with these small words, because the next word depends on them. */
  private isListed(head: string, next = ''): boolean {
    const start = fold(head) + next;
    return this.beginnings.some((phrase) => phrase.startsWith(start));
  }

  /** True if the last word of the input and the one that completes it mean the same: "fri" and "friday". */
  private meansSame(typed: string, text: string): boolean {
    const [word] = /\p{L}+$/u.exec(typed) ?? [];
    // One letter says too little: "17. M" is a day of the month, but rather on its way to May.
    if (word === undefined || word.length === 1) return true;
    const [completed] = /^\p{L}+/u.exec(text.slice(typed.length - word.length)) ?? [];
    const [a, b] = [word, completed ?? ''].map((value) => (this.vocabulary.phrases.get(fold(value)) ?? []).map(essence));
    return a!.some((meaning) => b!.includes(meaning));
  }

  /** The phrases that can follow this, if its last word decides about them. */
  private ownContinuations(head: string): Phrase[] | null {
    const text = fold(head).trim();
    // The Portuguese "a" and "à" are two words, and both may be typed without the accent.
    const isWritten = ({ written }: { written: string }) => lower(head).trim().endsWith(written);
    for (const { key, written, phrases } of this.continuations) {
      if (!isWritten({ written }) && this.continuations.some((other) => other.key === key && other.written !== written && isWritten(other))) continue;
      // Nothing is before "to " or "from " yet, but "since " and "until " need no more than this.
      const isJoint = this.has(key, 'from') || this.has(key, 'to');
      if (text === key) return isJoint && !this.has(key, 'since') && !this.has(key, 'until') ? null : phrases;
      // The German "vor" is also "before": "3 Tage vor Montag".
      if (text.endsWith(` ${key}`) && [...SMALL_WORDS, 'starting', 'filler', 'in', 'edge'].some((type) => this.has(key, type as Meaning['type']))) return phrases;
      // "3 Tage vor dem ", and "Tage vor " decides about the case as well.
      const list = key.split(' ');
      const decides = list.length > 1 || (!this.has(key, 'ago') && !this.has(key, 'in'));
      // "desde principios de ".
      if (text.endsWith(` ${key}`) && list.length > 1 && this.has(list[0]!, 'edge')) return phrases;
      if (text.endsWith(` ${key}`) && decides && [key, ...list].some((word) => this.has(word, 'before') || this.has(word, 'after'))) return phrases;
    }
    return null;
  }

  private endsWithConnector(head: string): boolean {
    if (/(?:-|–|—|\.\.|[-=]>|→)\s*$/.test(head)) return true;
    if (this.endsWithOf(head)) return false;
    return this.meaningsAtEnd(head).some(({ type }) => SMALL_WORDS.has(type));
  }

  /** True for "17h", which is complete: nobody writes "17horas". */
  private endsWithHourMark(typed: string): boolean {
    const [, mark = ''] = /\d(\p{L})$/u.exec(typed) ?? [];
    return this.has(fold(mark), 'hourMark');
  }

  /** True for the "de" in "del 3 al 7 de " and "hasta fin de ", which waits for a month and begins nothing. */
  private endsWithOf(head: string): boolean {
    const is = (...types: Meaning['type'][]) => types.some((type) => this.endsWith(head, type));
    const isPart = this.isPartOf(head) && words(head).length > 2;
    return (isPart || /\d\S*\s+\p{L}+\s*$/u.test(head)) && is('from') && is('filler') && !is('to', 'and', 'since', 'until');
  }

  private endsWith(head: string, type: Meaning['type']): boolean {
    return this.meaningsAtEnd(head).some((meaning) => meaning.type === type);
  }

  /** What the longest phrase at the end means. */
  /** True for the Turkish "9'dan" and "20'sinden", which another day or hour comes after. */
  private saysFrom(text: string): boolean {
    const last = text.replace(/^.*\d['’]\p{L}*(?=\p{L}{3}\s*$)/u, '');
    return this.meaningsAtEnd(last).some((meaning) => meaning.type === 'filler' && meaning.ending);
  }

  private meaningsAtEnd(text: string): Meaning[] {
    return this.phraseAtEnd(text)?.meanings ?? [];
  }

  private phraseAtEnd(text: string): { count: number; meanings: Meaning[] } | null {
    const list = fold(text).trim().split(' ');
    for (let count = Math.min(3, list.length); count > 0; count--) {
      const meanings = this.vocabulary.phrases.get(list.slice(-count).join(' '));
      if (meanings) return { count, meanings };
    }
    return null;
  }

  /** "viernes a las " to "viernes". */
  private withoutEnd(head: string): string {
    const { count } = this.phraseAtEnd(head) ?? { count: 1 };
    return head.trim().split(/\s+/u).slice(0, -count).join(' ');
  }

  private fromPhrases(
    head: string,
    tail: string,
    mode: Mode,
    session: Session,
    /** `prefix` only takes phrases that begin like the input, and `amount` only those of them with a number. */
    matching: boolean | 'prefix' | 'amount',
    result: Candidate[],
    context: Context = 'other',
  ): void {
    // "+3" and "5/2" are not the beginning of a phrase, even though "3 days" has a 3 in it.
    if (/[+:/–—]|^\s*-|\d[.-]\d|\.\./.test(tail)) return;
    const wanted = words(tail);
    if (tail && wanted.length === 0) return;
    const amount = this.amountIn(wanted);
    if (matching === 'amount' && !amount) return;
    const own = this.ownContinuations(head);
    if (own) {
      const isAfterNth = this.isNth(head);
      own.forEach((phrase) => {
        // "first Monday of the morning" says nothing.
        if (isAfterNth && words(phrase.template).some((word) => this.has(word, 'time'))) return;
        const text = this.render(phrase, amount ?? DEFAULT_AMOUNT);
        const cost = text === null ? null : this.match(tail, wanted, text, matching === true);
        if (text !== null && cost !== null) result.push({ text: head + continueWith(tail, text), cost: cost + this.rank(phrase, session, context) / 1000, ...groupOf(phrase), ...(phrase.month && { month: phrase.month }) });
      });
      return;
    }
    const isInside = typeof matching === 'string';
    const isListed = isInside && this.isListed(head);
    const areDaysListed = isInside && this.isListed(head, '{weekday');
    const previous = words(head).at(-1) ?? '';
    const isAfterSmall = isInside && this.isFiller(previous) && !this.has(previous, 'and');
    const isAfterNumber = isInside && context === 'number';
    const isInAmount = isAfterNumber && this.isAmount(head);
    const isNoun = isInside && this.matches(AFTER_ARTICLE, head);
    const isUntil = this.endsWith(head, 'until');
    const isAfterNth = isAfterSmall && this.isNth(head);
    // The French "après" also starts "after 3 days".
    const isIn = (text: string) => this.endsWith(text, 'in') && ![text, head].some((other) => (['until', 'after', 'before'] as const).some((type) => this.endsWith(other, type)));
    const isAfterIn = isInside && isIn(head);
    const isAfterInThe = isInside && isAfterSmall && isIn(head.replace(/\S+\s*$/u, ''));
    for (const phrase of this.phrases[mode]) {
      const text = this.render(phrase, amount ?? (mode === 'range' ? DEFAULT_RANGE_AMOUNT : DEFAULT_AMOUNT));
      if (text === null || (matching === 'amount' && !phrase.template.includes('{n}'))) continue;
      // "heute in 3 Tage" is wrong, because it is "in 3 Tagen".
      if (isInside && phrase.template.startsWith('{n}') && this.isListed(`${previous} `, '{n}')) continue;
      // "from on Monday" and "fin août", but "fines de agosto".
      if (head && phrase.weekday !== undefined && this.endsWith(head, 'from') && this.isOn(phrase.template)) continue;
      if (isInside && phrase.month && phrase.template.startsWith('{month') && ((this.needsOf && this.has(previous, 'edge')) || (this.elides && this.has(previous, 'half')))) continue;
      // "on the 2 days", "end of the March", "17 de martes" and "17 de mes pasado".
      if (isAfterSmall && phrase.template.startsWith('{n}')) continue;
      if (isInside && phrase.template.startsWith('{month') && this.matches(BEFORE_NOUN, head)) continue;
      if (isAfterNumber && (phrase.template.startsWith('{weekday') || (this.matches(BEFORE_ARTICLE, head) && !phrase.month))) continue;
      if (isInside && this.matches(BEFORE_ARTICLE, head) && this.isNoun(text)) continue;
      if (isInAmount && phrase.month) continue;
      if (head && phrase.isShorthand) continue;
      if (isInside && this.matches(BEFORE_EDGE, head) && wordCount(text) === 1 && !phrase.month && !this.isNoun(text)) continue;
      // "since 2 weeks starting Friday" is too much.
      if (head && this.startsPeriod(phrase.template)) continue;
      // Gender and number depend on what comes before: "las últimas 3 semanas", but "los últimos 3 días".
      if ((isListed && /^\{[nd]\}/.test(phrase.template)) || (areDaysListed && phrase.template.startsWith('{weekday}'))) continue;
      if (head && !this.fitsArticle(head, phrase, text)) continue;
      // "Ende die nächste Woche" and "nach der nächste Freitag" are in the wrong case.
      if (this.locale.tag.startsWith('de') && /\p{L}\s+$/u.test(head) && /^(?:der|die|das) /i.test(text)) continue;
      // "au demain" and "first Monday of now" say nothing.
      if (isNoun && this.isAdverb(text)) continue;
      if (isAfterNth && !phrase.month && !this.isPeriod(text)) continue;
      // "in this Friday" and "in der nächste Freitag".
      if (isAfterIn && (phrase.weekday !== undefined || this.has(this.formsOf(text).list[0] ?? '', 'relative'))) continue;
      // "within the next Friday" and "in der letzte Arbeitstag".
      if ((isAfterInThe || (isAfterIn && this.isFiller(this.formsOf(text).list[0] ?? ''))) && this.namesDay(text)) continue;
      if (((isInside && context === 'unit') || context === 'time') && phrase.template.includes('{n}')) continue;
      // After something that is complete already, an amount needs a word that connects it: "Friday in 2 weeks".
      if (matching === 'amount' && (phrase.template.startsWith('{n}') || this.isWithin(text))) continue;
      // The number in "May 17" is a day.
      if (context === 'month' && phrase.template.includes('{n}')) continue;
      let cost = this.match(tail, wanted, text, matching === true);
      if (cost === null || (isInside && cost >= COST.inexact)) continue;
      const isExpected = context === 'week' && phrase.weekday !== undefined && phrase.template.startsWith('{weekday');
      if (isInside && !isExpected) cost += COST.inside;
      // "entro la settimana scorsa" is rare.
      if (isUntil && words(text).some((word) => this.vocabulary.phrases.get(word)?.some((meaning) => meaning.type === 'relative' && meaning.value < 0))) cost += 1;
      let rank = this.rank(phrase, session, isInside ? 'other' : context);
      // Two letters of a weekday say which one it is, so "th" is Thursday before it is "this morning", even on a Wednesday.
      if (!head && phrase.template === '{weekday}' && /^\p{L}{2,}$/u.test(tail)) rank = phrase.index + (rank - phrase.index) / 100;
      if (head && !this.matches(UNCONTRACTED, head) && this.matches(UNCONTRACTED, `${head}${text} `)) continue;
      if (head && this.elides && !UNELIDED.test(head) && UNELIDED.test(`${head.slice(-10)}${text}`)) continue;
      result.push({ text: head + continueWith(tail, text), cost: cost + rank / 1000, ...groupOf(phrase), ...(phrase.month && { month: phrase.month }) });
      if (mode === 'range' && amount && /^[1-9]$/.test(amount.text) && !isInside) this.fromCommonAmounts(phrase, amount, tail, head, cost + rank / 1000, result);
    }
  }

  /** False for "la mes pasado" and "del prossima settimana", after an article that never comes before such a word. */
  private fitsArticle(head: string, { template, weekday }: Pick<Phrase, 'template' | 'weekday'>, text: string): boolean {
    const [article = '', ...others] = words(head).reverse();
    const after = this.nouns.get(article);
    // "la 1 mayo" is wrong where "el 1 mayo" is right.
    if (after && template.startsWith('{d}') && !after.has('{d}')) return ![...this.nouns.values()].some((others) => others.has('{d}'));
    if (!after || template.startsWith('{d}') || (others.length === 0 && this.locale.tag.startsWith('de'))) return true;
    const [first = ''] = fold(text).split(' ');
    return [...after].some((word) => {
      const [, forms] = /^\{(.+\|.+)\}$/.exec(word) ?? [];
      if (forms) return forms.split('|').includes(first);
      const [day, days] = /^\{weekday(?::([\d,]+))?\}$/.exec(word) ?? [];
      if (day && template.startsWith('{weekday')) return days?.split(',').includes(String(weekday)) ?? true;
      return word === first || (word === '{n}' && /^\d/.test(first));
    });
  }

  /** "last 1" to "last 14 days" and "last 9" to "last 90 days". */
  private fromCommonAmounts(phrase: Phrase, amount: Amount, tail: string, head: string, cost: number, result: Candidate[]): void {
    if (!tail.endsWith(amount.text) || phrase.month || !phrase.template.includes('{n}')) return;
    const unit = words(withForm(phrase.template, 1)).flatMap((word) => this.vocabulary.phrases.get(word) ?? []).find((meaning) => meaning.type === 'unit');
    if (unit?.type !== 'unit') return;
    const values = (COMMON_AMOUNTS[unit.unit] ?? []).filter((value) => String(value).startsWith(amount.text));
    values.slice(0, amount.value === 1 ? 2 : 1).forEach((value, i) => {
      const text = this.render(phrase, { value, text: String(value) });
      // Nobody writes "last 1 day".
      if (text && fold(text).startsWith(fold(tail))) result.push({ text: head + continueWith(tail, text), cost: cost + (amount.value === 1 ? -0.02 : 0.03) + i / 100, accept: isRange });
    });
  }

  /** True for "within 2 days". */
  private isWithin(text: string): boolean {
    const [first = ''] = words(text);
    return this.vocabulary.phrases.get(first)?.some((meaning) => meaning.type === 'in' && meaning.within) ?? false;
  }

  /** True for "on Monday". */
  private isOn(template: string): boolean {
    const [first = ''] = template.split(' ');
    return this.vocabulary.phrases.get(fold(first))?.some((meaning) => meaning.type === 'filler' && meaning.on) ?? false;
  }

  /** Lower is better. */
  private rank({ template, index, weekday, month, last }: Phrase, session: Session, context: Context): number {
    let rank = index;
    // The weekday after tomorrow comes first, tomorrow itself last; months start with the current one.
    if (weekday !== undefined) rank += EXPANSION_STEP * mod(weekday - (last === undefined ? weekdayOf(session.today) + 2 : 1), 7);
    // The first of the current month is over: "1er {month}".
    if (month !== undefined) rank += EXPANSION_STEP * mod(month - session.month - (/^1\S* \{month/.test(template) ? 1 : 0), 12);
    // "Monday - " most likely ends on a weekday, and "June - " with a month.
    if ((context === 'week' && /^\{weekday[^}]*\}$/.test(template)) || (context === 'month' && template === '{month}')) rank -= 200;
    return rank;
  }

  /** "May 13 - in 2 weeks", "today to 2 weeks" and "June to June" can be read, but nobody writes them. */
  private dropUnusual(head: string, tail: string, start: string, ends: Candidate[]): void {
    const isUsual = ({ text }: Candidate) => {
      const end = text.slice(head.length);
      // The 5 in "June 3 - 5" is a day, and not in "5 weeks from Friday".
      if (/^\d+$/.test(tail) && words(end).some((word) => (['after', 'before', 'in', 'ago'] as const).some((type) => this.has(word, type)))) return false;
      return fold(end) !== fold(start.trim()) && !(this.has(fold(end), 'weekday') && words(start).slice(0, -1).includes(fold(end))) && (tail !== '' || !words(end).some((word) => this.has(word, 'number') || /^\d/.test(word)));
    };
    ends.splice(0, ends.length, ...ends.filter(isUsual));
  }

  /** True for "this this week", "this in the last 7 days" and "first until today", which can be read, but say nothing. */
  private isStrange(text: string, typed: string): boolean {
    if (this.disagrees(text) && !this.disagrees(typed)) return true;
    // "monday at to 5pm" lacks the first time.
    const isAt = (word: string) => this.vocabulary.phrases.get(word)?.every((meaning) => meaning.type === 'filler' && meaning.at && !meaning.to && !meaning.on);
    const list = words(text);
    if (list.some((word, i) => isAt(word) && this.vocabulary.phrases.get(list[i + 1] ?? '')?.[0]?.type === 'to')) return true;
    // "today am to 5pm" and the German "morgen übermorgen bis 17:00".
    const isNew = (word: string) => !words(typed).includes(word);
    if (list.some((word, i) => i > 0 && isNew(word) && this.has(list[i - 1]!, 'relativeDay') && (this.has(word, 'meridiem') || (this.has(word, 'relativeDay') && !this.has(word, 'time') && this.has(list[i - 1]!, 'time'))))) return true;
    // "2 ore maggio".
    if (list.some((word, i) => i > 1 && isNew(word) && this.has(word, 'month') && this.has(list[i - 1]!, 'unit') && isAt(list[i - 1]!) !== undefined && (/^\d+$/.test(list[i - 2]!) || this.has(list[i - 2]!, 'number')))) return true;
    const ungrammatical = UNGRAMMATICAL[this.locale.tag.slice(0, 2)];
    if (this.isMisplaced(list, isNew) || (ungrammatical?.test(text) && !ungrammatical.test(typed))) return true;
    // The Italian "ad" only comes before a vowel.
    if (this.locale.tag.startsWith('it') && /(?:^|\s)ad (?![ao])/iu.test(text)) return true;
    if (list.some((word, i) => word === list[i - 1] && /^\p{L}/u.test(word)) && !/(\p{L}+) \1(?!\p{L})/u.test(fold(typed))) return true;
    // "questo d" is not on its way to "questo 1 dicembre".
    if (!/\d/.test(typed) && words(text).some((word, i, list) => /^\d+$/.test(word) && this.has(list[i - 1] ?? '', 'relative') && list.slice(i).some((other) => this.has(other, 'month')))) return true;
    // The French "cet après-midi" is one word after another, and not "cet après".
    const [first = '', second = '', ...others] = fold(text).trim().split(/\s+/u);
    if (this.has(first, 'ordinal') && this.has(second, 'weekday')) {
      // "first Monday of the morning" and "premier lundi demain".
      const next = others.find((word) => !this.isFiller(word) || this.has(word, 'time')) ?? '';
      if (/^\d+:/.test(next) || (['time', 'relativeDay', 'now'] as const).some((type) => this.has(next, type))) return true;
    }
    const isOpen = this.has(second, 'in') || this.has(second, 'until') || this.vocabulary.phrases.get(second)?.some((meaning) => meaning.type === 'filler' && meaning.on);
    if (this.has(first, 'ordinal') && !this.has(first, 'number')) return this.has(second, 'until');
    return this.has(first, 'relative') && !this.has(first, 'ordinal') && (isOpen || (first === second)) === true;
  }

  /** True for words that can be read where they stand, but that nobody would put there. */
  private isMisplaced(list: readonly string[], isNew: (word: string) => boolean): boolean {
    const isAmount = (word = '') => /^\d+$/.test(word) || this.has(word, 'number');
    return list.some((word, i) => {
      if (i === 0 || !isNew(word)) return false;
      const [first = '', previous = ''] = [list[i - 2], list[i - 1]];
      const meanings = this.vocabulary.phrases.get(word) ?? [];
      const isUnit = meanings.some(({ type }) => type === 'unit');
      const isHour = meanings.some((meaning) => (meaning.type === 'unit' && meaning.unit === 'hour') || meaning.type === 'hourMark');
      // "tomorrow from 9 to 17 days", but not "in 3 to 5 days".
      const to = list.slice(0, i).findLastIndex((other) => this.has(other, 'to') || this.has(other, 'and'));
      const before = list.slice(0, Math.max(to, 0));
      const isDated = before.some((other) => (['relativeDay', 'weekday', 'month', 'from'] as const).some((type) => this.has(other, type))) && !before.some((other) => this.has(other, 'in') && !this.has(other, 'from'));
      if (isUnit && !isHour && to > 0 && to === i - 2 && isDated && /^\d+$/.test(previous)) return true;
      // "between the 3rd and in 2 days".
      if (to === i - 1 && this.has(previous, 'and') && !this.has(previous, 'to') && this.has(word, 'in') && !this.isFiller(word)) return true;
      // "within 3 May".
      if (this.has(word, 'month') && !isUnit && isAmount(previous) && this.has(first, 'in') && !this.isFiller(first)) return true;
      // "this week a week ago" and "il y a trim".
      return this.has(word, 'ago') && list.slice(0, i).some((other, j) => this.has(other, 'relative') && this.has(list[j + 1] ?? '', 'unit'));
    });
  }

  /** True for "esta sábado" and "nächste Montag", which are understood, but wrong. */
  private disagrees(text: string): boolean {
    if (!INFLECTED.test(this.locale.tag)) return false;
    const list = words(text);
    return list.some((word, i) => {
      const next = list[i + 1];
      // "der nächste Montag" is right, and "nächste Montag" is not.
      if (!next || !this.has(word, 'relative') || this.has(word, 'weekday') || list[i - 1] === 'der') return false;
      const weekday = this.vocabulary.phrases.get(next)?.find((meaning) => meaning.type === 'weekday');
      if (weekday?.type !== 'weekday' && (!this.has(next, 'month') || this.has(next, 'unit'))) return false;
      // Months are masculine, like Saturday is in all of these.
      return !this.agreeing.has(`${word} ${weekday?.type === 'weekday' ? weekday.weekday : 6}`);
    });
  }

  /** True for "2 weeks starting Monday". */
  private startsPeriod(template: string): boolean {
    return template.startsWith('{n}') && words(template).some((word) => this.has(word, 'starting'));
  }

  /** True for "month", "last month" and the like. */
  private isNoun(text: string): boolean {
    const [first = ''] = words(text);
    return this.has(first, 'unit') || this.has(first, 'relative');
  }

  /** True for "tomorrow", "now" and "in 2 days", which no article comes before. */
  private isAdverb(text: string): boolean {
    const [first = ''] = words(text);
    return (['relativeDay', 'now', 'in', 'ago'] as const).some((type) => this.has(first, type)) && !this.has(first, 'relative') && !this.has(first, 'time');
  }

  /** True for "next Friday", "last night", "last workday" and "last day of the month". */
  private namesDay(text: string): boolean {
    return words(text).some((word) => (['weekday', 'edge', 'time'] as const).some((type) => this.has(word, type)) ||
      this.vocabulary.phrases.get(word)?.some((meaning) => meaning.type === 'unit' && !meaning.plural && ['day', 'workday'].includes(meaning.unit)));
  }

  /** True for "next month", but not for "next Friday" and "next workday". */
  private isPeriod(text: string): boolean {
    const isContainer = (word: string) =>
      this.vocabulary.phrases.get(word)?.some((meaning) => meaning.type === 'unit' && ['week', 'month', 'quarter', 'year'].includes(meaning.unit));
    const list = words(text);
    return list.some(isContainer) && !list.some((word) => this.has(word, 'weekday') || this.has(word, 'edge') || /^\d/.test(word));
  }

  /** The number in the input, in digits or as a word. */
  private amountIn(wanted: readonly string[]): Amount | null {
    for (const [i, first] of wanted.entries()) {
      if (/^\d+$/.test(first)) return /^0\d\d/.test(first) ? null : { value: Number(first), text: first };
      // "on bir" is eleven in Turkish.
      const both = `${first} ${wanted[i + 1] ?? ''}`;
      const word = this.has(both, 'number') ? both : first;
      const meaning = this.vocabulary.phrases.get(word)?.find(({ type }) => type === 'number');
      // Words for "one" depend on the unit in many languages, so those are written out in the phrases.
      const isInflected = meaning?.type === 'number' && meaning.value === 1 &&
        this.locale.phrases.some((phrase) => words(phrase).includes(word));
      if (meaning?.type === 'number' && !isInflected) return { value: meaning.value, text: this.spelling(word) };
    }
    return null;
  }

  private render(phrase: Phrase, amount: Amount): string | null {
    // Most phrases have no number and are the same every time.
    let text = this.rendered.get(phrase);
    if (text !== undefined) return text;
    const { template, weekday, month, last } = phrase;
    text = template;
    if (weekday !== undefined) text = text.replace(/\{weekday[^}]*\}/, this.weekdays[weekday]!);
    if (last !== undefined) text = text.replace('{until}', this.weekdays[last]!);
    if (month !== undefined) text = text.replace('{month}', (text.includes('{d}') ? this.monthsOfDays : this.months)[month - 1]!);
    if (text.includes('{d}')) {
      if (amount.isDefault || amount.value < 1 || amount.value > 31 || !/^\d+$/.test(amount.text)) return null;
      text = text.replace('{d}', amount.text);
    }
    if (text.includes('{n}')) {
      const { value, text: written } = amount;
      if (value < 1 || value > MAX_AMOUNT || !this.agrees(phrase, amount)) return null;
      const category = this.plural.select(value);
      // With two forms, one is for "one" and the other one for everything else, even where numbers have no plural.
      const form = category === 'one' ? 0 : Math.max(this.pluralCategories.indexOf(category), 1);
      text = withForm(text, form).replace('{n}', written);
    }
    if (this.elides) text = text.replace(/(^|\s)de (?=[aeiouyàâéèêh])/giu, "$1d'");
    if (!/\{[dn]\}/.test(template)) this.rendered.set(phrase, text);
    return text;
  }

  /** The Portuguese "duas" goes with "semanas" like "uma" goes with "semana", and "dois" with "dias". */
  private agrees({ template }: Phrase, { value, text }: Amount): boolean {
    const names = this.locale.numbers[value - 1] ?? [];
    if (/^\d/.test(text) || names.length < 2 || value !== 2 || names[1]!.includes(' ')) return true;
    const [, unit = ''] = /\{n\} \{([^{}| ]+)/.exec(template) ?? [];
    const [one = []] = this.locale.numbers;
    const gender = one.findIndex((word) => this.locale.phrases.some((phrase) => fold(phrase).endsWith(`${fold(word)} ${fold(unit)}`)));
    return !names.includes(text) || names.indexOf(text) === (gender < 0 ? Number(unit.endsWith('a')) : gender);
  }

  /** The same few phrases are compared with every input. */
  private formsOf(text: string): Forms {
    let forms = this.forms.get(text);
    if (!forms) {
      if (this.forms.size >= MAX_FORMS) this.forms.clear();
      this.forms.set(text, forms = { folded: fold(text), squashed: squash(text), list: words(text) });
    }
    return forms;
  }

  /** How far the input is from being the beginning of `text`, or null if it is not at all. */
  private match(tail: string, wanted: readonly string[], text: string, fuzzy: boolean): number | null {
    const { folded, squashed, list: offered } = this.formsOf(text);
    const input = this.formsOf(tail);
    if (folded.startsWith(input.folded)) return fuzzy ? null : keepsAccents(tail, text) ? 0 : COST.accent;
    if (squashed.startsWith(input.squashed)) return fuzzy ? null : COST.punctuation;
    let cost: number = fuzzy ? COST.fuzzy : COST.inexact;
    let position = 0;
    for (const [i, word] of wanted.entries()) {
      const isLast = i === wanted.length - 1;
      let matched = false;
      for (; position < offered.length && !matched; position++) {
        const candidate = offered[position]!;
        if (candidate.startsWith(word)) {
          matched = true;
          // "htis week" is this week rather than this weekend.
          if (fuzzy && isLast && candidate !== word) cost += 0.1;
        } else if (fuzzy) {
          const distance = typo(word, candidate, isLast, wanted.length > 1);
          if (distance !== null) {
            cost += distance;
            matched = true;
          }
        }
        if (!matched) cost += this.isFiller(candidate) ? COST.skipFiller : COST.skip;
      }
      if (!matched) return null;
    }
    return cost;
  }

  /** True for the Italian "dalle 9 alle ", but not for the French "de 9 à ", where "à" goes with days and years too. */
  private isForHours(head: string): boolean {
    return this.awaitsTime(head) && !` ${fold(head).trim()}`.endsWith(` ${fold(this.locale.words.to?.[0] ?? '')}`);
  }

  /** True for "tomorrow at", which can be read but is not finished. */
  private awaitsTime(text: string): boolean {
    // The Italian "tra 2 ore" is complete, and "lunedì 20 ore" is not.
    const [unit = '', count = '', word, ...others] = words(text).reverse();
    const isBefore = word === undefined || (others.length < 2 && (this.has(word, 'in') || this.has(word, 'relative')));
    const isUnit = this.vocabulary.phrases.get(unit)?.some((meaning) => meaning.type === 'unit' && !meaning.glued);
    if (isBefore && isUnit && (/^\d+$/.test(count) || this.has(count, 'number'))) return false;
    // The Turkish "yarım saat" is half an hour.
    if (this.vocabulary.shortcuts.has(words(text).join(' '))) return false;
    return this.meaningsAtEnd(text).some((meaning) => (meaning.type === 'filler' || meaning.type === 'until') && meaning.at);
  }

  /** The same for "15th of". Where small words are endings, as in Turkish, there is no word for "from". */
  private awaitsMore(text: string): boolean {
    if (this.awaitsTime(text)) return true;
    const meanings = this.meaningsAtEnd(text);
    const hasPrepositions = (this.locale.words.from?.length ?? 0) > 0;
    return hasPrepositions && meanings.length > 0 && meanings.every(({ type }) => type === 'filler' || SMALL_WORDS.has(type));
  }

  private isFiller(word: string): boolean {
    return this.vocabulary.phrases.get(word)?.some(({ type }) => type === 'filler') ?? false;
  }

  /** "+3" to "+3d", "+3w" and so on, also at the end of something else: "eom -". */
  private fromSigns(typed: string, session: Session, result: Candidate[]): void {
    const match = /^(.*?)([+-])(\s*)(\d*)(\s*)(\p{L}*)$/u.exec(typed);
    if (!match) return;
    const [, head, sign, space, digits, gap, letters] = match as unknown as string[];
    // "June 10-14" is about to become a range or a date.
    if (sign === '-' && !space && /\d$/.test(head!)) return;
    if (head!.trim() && !session.read(head!.trim(), 'date')) return;
    const start = `${head}${sign}${space}${digits || '1'}${gap}`;
    SHIFT_UNITS.forEach((unit, i) => {
      const names = this.locale.units[unit] ?? [];
      const name = letters ? names.find((candidate) => fold(candidate).startsWith(fold(letters))) : names[0];
      if (!name) return;
      // "+2w" is complete, and no "+2workday".
      if (letters && !gap && letters.length === 1 && !this.vocabulary.phrases.get(fold(letters))?.some((meaning) => meaning.type === 'unit' && meaning.unit === unit) && this.has(fold(letters), 'unit')) return;
      // "sexta-" is rather on its way to "sexta-feira".
      result.push({ text: continueWith(typed, start + name), cost: i / 100 + (!digits && /\p{L}$/u.test(head!) ? 0.1 : 0) });
    });
  }

  /** The words for "at". The Italian "dalle" is one too, but begins a range. */
  private atWords(mode: Mode): readonly string[] {
    const { at = [] } = this.locale.words;
    return mode === 'range' ? at : at.filter((word) => !(['from', 'until', 'since'] as const).some((type) => this.has(fold(word), type)));
  }

  private fromTimes(head: string, tail: string, extra: number, result: Candidate[]): void {
    // "dia 4" is a day, unlike the Turkish "cuma günü 4".
    const last = this.vocabulary.phrases.get(words(head).at(-1) ?? '') ?? [];
    const isDay = last.some((meaning) => meaning.type === 'unit' && meaning.unit === 'day' && !meaning.short) && !last.some(({ type }) => type === 'filler');
    // In "2 ore", the Italian "ore" stands for hours, and not for "at".
    const isAmount = !tail && /^\d{1,2} \S+ $/.test(head) && last.some((meaning) => meaning.type === 'unit' && meaning.unit === 'hour');
    if (this.matches(AFTER_ARTICLE, head) || (tail && isDay) || isAmount) return;
    const { hour12, words: vocabulary } = this.locale;
    const [am, pm] = [this.meridiem('am'), this.meridiem('pm')];
    const push = (times: string[]) => {
      times.forEach((time, i) => {
        result.push({
          text: head + continueWith(tail, time),
          cost: extra + 0.05 + i / 100,
          accept: (value) => hasTime(value.kind === 'range' ? value.end : value),
        });
      });
    };
    if (!tail) {
      // "tonight at 9am" says nothing.
      const said = ` ${words(head).map((word) => this.locale.shortcuts?.[word] ?? word).join(' ')} `;
      const { morning, afternoon, evening, night } = this.locale.dayParts;
      const isPart = (...parts: (string[] | undefined)[]) => parts.some((names) => names?.some((name) => said.includes(` ${fold(name)} `)));
      const hours = isPart(evening, night) ? [20, 19, 21] : isPart(afternoon) ? [15, 14, 16] : isPart(morning) && !/^\S+\s+\S*\s*$/u.test(head) ? [9, 8, 10] : [9, 12, 17];
      if (head) push(hours.map((hour) => (hour12 ? `${(hour + 11) % 12 + 1}${hour < 12 ? am : pm}` : `${hour}:00`)));
      return;
    }
    const match = /^(\d{1,2})(?:(:)(\d{0,2}))?(\s*)(\p{L}*)$/u.exec(tail);
    if (!match) return;
    const [, digits, colon, typedMinutes = '', gap, letters = ''] = match;
    const hour = Number(digits);
    if (hour > 23) return;
    const minutes = colon ? ['00', '30', '15', '45'].filter((m) => m.startsWith(typedMinutes)) : [];
    if (typedMinutes.length === 2) minutes.splice(0, minutes.length, typedMinutes);
    if (hour12 && hour >= 1 && hour <= 12) {
      const bodies = colon ? minutes.map((m) => `${digits}:${m}`) : [digits!];
      // Without more to go on, seven to eleven are in the morning and everything else is not.
      const markers = (hour >= 7 && hour <= 11 ? [am, pm] : [pm, am]).filter((m) => m.startsWith(fold(letters)));
      push(bodies.flatMap((body) => markers.map((marker) => `${body}${gap}${marker}`)));
    } else if (letters) {
      const marks = (vocabulary.hourMark ?? []).filter((mark) => fold(mark).startsWith(fold(letters)));
      push(marks.slice(0, 1).map((mark) => `${digits}${colon ? `:${minutes[0] ?? '00'}` : ''}${gap}${mark}`));
    } else {
      const options = minutes.length > 0 ? minutes : ['00'];
      const times = options.map((m) => `${digits}:${m}`);
      if (hour >= 1 && hour <= 11) times.push(...options.map((m) => `${hour + 12}:${m}`));
      push(times);
    }
  }

  /** "tomorrow m" to "tomorrow morning". */
  private fromDayParts(head: string, tail: string, extra: number, mode: Mode, result: Candidate[], hasParts = true): void {
    // "primer lunes de " waits for a month.
    if (!tail || (tail.endsWith(' ') && this.isNth(head + tail))) return;
    // Months have no morning.
    if (hasParts) Object.values(this.locale.dayParts).forEach((names, i) => {
      const name = names?.find((candidate) => fold(candidate).startsWith(fold(tail)));
      if (name) result.push({ text: head + continueWith(tail, name), cost: extra + i / 100 });
    });
    // "tomorrow a" to "tomorrow at 9am".
    const at = this.atWords(mode).find((word) => fold(word).startsWith(fold(tail)));
    if (at) this.fromTimes(`${head}${continueWith(tail, at)} `, '', extra + 0.05, result);
  }

  /** "Friday 17 ma" to "Friday 17 May". */
  private fromMonths(head: string, tail: string, session: Session, result: Candidate[], extra = 0): void {
    this.monthsOfDays.forEach((name, i) => {
      if (this.elides && UNELIDED.test(`${head.slice(-10)}${name}`)) return;
      if (fold(name).startsWith(fold(tail)) && keepsAccents(tail, name)) {
        result.push({ text: head + continueWith(tail, name), cost: extra + mod(i + 1 - session.month, 12) / 100 });
      }
    });
  }

  /** "march 5 2" to "march 5 2025", and "3/5" to "3/5/2025". */
  private fromYears(typed: string, session: Session, result: Candidate[]): void {
    // "6/3/2024 - 6/7/" too.
    const numeric = /^(\d{1,2}([./-])\d{1,2})(?:\2(\d{0,3}))?$/.exec(typed) ?? /^(.*\s\d{1,2}([./-])\d{1,2})\2(\d{0,3})$/u.exec(typed);
    // "15-jun-202", "06/202" and "2023 - 202".
    const joined = /^(.*\d([-/.])\p{L}{3,}\2)(\d{0,3})$/u.exec(typed) ?? /^((?:0?[1-9]|1[0-2])([./-]))(\d{3})$/.exec(typed) ?? /^(\d{4}\s?([-–])\s?)(\d{1,3})$/.exec(typed);
    if (joined) {
      const years: Candidate[] = [];
      this.addYears(joined[1]!, joined[3]!, -1, session, years);
      // "2023-2023" is a year on its own.
      result.push(...years.filter(({ text }) => text.slice(0, 4) !== text.slice(-4)));
      return;
    }
    const named = /^(.*\s)(\d{1,3})$/u.exec(typed);
    if (!numeric && !named) return;
    if (named && this.isForHours(named[1]!)) return;
    // "in 2" is about to become "in 2 days".
    if (named && !this.isPartOf(named[1]!) && !session.read(named[1]!.trimEnd(), 'date') && !session.read(named[1]!.trimEnd(), 'range')) return;
    const head = numeric ? `${numeric[1]}${numeric[2]}` : named![1]!;
    const digits = (numeric ? numeric[3] : named![2]) ?? '';
    const isOpen = numeric !== null && numeric[3] === undefined;
    this.addYears(head, digits, isOpen ? COST.continuation - 1 : 0, session, result);
  }

  private addYears(head: string, digits: string, extra: number, session: Session, result: Candidate[]): void {
    const near = [0, 1, -1, 2].map((offset) => String(session.year + offset));
    // The years of a decade are few enough to list them: "5/5/198".
    const years = digits.length === 3 ? [...near, ...Array.from({ length: 10 }, (_, i) => `${digits}${i}`)] : near;
    [...new Set(years)].filter((year) => year.startsWith(digits)).forEach((year, i) => {
      result.push({
        text: `${head}${year}`,
        cost: extra + i / 100,
        // "Friday 2024" is no year but 20:24.
        accept: (value) => {
          const date = value.kind === 'range' ? value.end : value;
          return !hasTime(date) && date.iso.startsWith(year);
        },
      });
    });
  }
}

/** Other words of a list, those with the same ending first: "letzte" for "vorige", "último" for "pasado". */
function synonymsOf(word: string, group: readonly string[]): string[] {
  const others = group.filter((other) => other !== word);
  const isAlike = (other: string) => other.at(-1) === word.at(-1);
  return [...others.filter(isAlike), ...others.filter((other) => !isAlike(other))];
}

/** The ending of an ordinal in English. */
function ordinalOf(day: number): string {
  const rest = day % 10;
  return day > 10 && day < 14 ? 'th' : rest === 1 ? 'st' : rest === 2 ? 'nd' : rest === 3 ? 'rd' : 'th';
}

function groupOf({ template }: Phrase): { group?: string } {
  return /\{(?:weekday|month).*\} |. \{(?:weekday|month)/.test(template) ? { group: template } : {};
}

/** "{day|days}" with one of its forms, or the last one if there are fewer. */
function withForm(template: string, form: number): string {
  return template.replace(/\{([^{}|]*(?:\|[^{}|]*)+)\}/g, (_, forms: string) => {
    const list = forms.split('|');
    return list[Math.min(form, list.length - 1)]!;
  });
}

/** Fills in the weekdays and months of the templates; numbers have to wait for the input. */
function expand(templates: readonly string[]): Phrase[] {
  return templates.flatMap((template, index): Phrase[] => {
    const weekday = /\{weekday(?::([\d,]+))?\}/.exec(template);
    if (weekday) {
      const days = weekday[1]?.split(',').map(Number) ?? [0, 1, 2, 3, 4, 5, 6];
      // "from Monday to Friday", "from Friday to Sunday" and "from Sunday to Thursday".
      const last = (day: number) => template.includes('{until}') && { last: lastWeekday(day) };
      return days.map((day) => ({ template, index, weekday: day, ...last(day) }));
    }
    if (template.includes('{month}')) {
      return Array.from({ length: 12 }, (_, i) => ({ template, index, month: i + 1 }));
    }
    return [{ template, index }];
  });
}

/** Names as Intl spells them, capitals included, as long as the vocabulary knows them. */
function displayNames(locale: Locale, field: 'weekday' | 'month', context: Intl.DateTimeFormatOptions = {}): string[] {
  const known = field === 'weekday' ? locale.weekdays : locale.months;
  const formatter = new Intl.DateTimeFormat(locale.tag, { ...context, [field]: 'long', timeZone: 'UTC', calendar: 'gregory' });
  return known.map((names, i) => {
    // January 7, 2024 is a Sunday.
    const day = field === 'weekday' ? Date.UTC(2024, 0, 7) + i * DAY_MS : Date.UTC(2024, i, 15);
    const name = formatter.formatToParts(day).find(({ type }) => type === field)?.value ?? '';
    return names.some((candidate) => fold(candidate) === fold(name)) ? name : (names[0] ?? name);
  });
}

/** False for a time that only comes from the option `defaultTime`. */
function hasTime(date: DateResult): boolean {
  return date.time !== null && date.precision === 'minute';
}

function isRange(value: Result): boolean {
  return value.kind === 'range' && value.start.iso !== value.end.iso;
}

/** A meaning without the details that differ between a word and its abbreviation. */
function essence(meaning: Meaning): string {
  const { type } = meaning;
  if (type === 'unit') return `${type} ${meaning.unit}`;
  if (type === 'month') return `${type} ${meaning.month}`;
  // "nächste" stands before a number and "nächster" does not, but they mean the same.
  return JSON.stringify(meaning, (key, value: unknown) => (key === 'counts' ? undefined : value));
}

function words(text: string): string[] {
  return fold(text).match(/\d+|\p{L}+/gu) ?? [];
}

/** Accents may be left out, but where they are typed they count: "mä" is März and not Mai. */
function keepsAccents(typed: string, text: string): boolean {
  return lower(typed) === fold(typed) || lower(text).startsWith(lower(typed));
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).length;
}

function squash(text: string): string {
  return fold(text).replace(/[^\d\p{L}]/gu, '');
}

/** How much of `text` the input covers, not counting accents and case, or null if `text` does not continue it. */
function prefixLength(typed: string, text: string): number | null {
  if (text.startsWith(typed)) return typed.length;
  const folded = fold(typed);
  if (!fold(text).startsWith(folded)) return null;
  // Folding can change the length ("ß"), so look for the place where the typed part ends.
  for (let i = 1; i <= text.length; i++) {
    if (fold(text.slice(0, i)) === folded) return i;
  }
  return null;
}

/** Keeps upper and lower case as typed, so that they do not change under the cursor. Missing accents are added. */
function continueWith(typed: string, text: string): string {
  if (!typed || !lower(text).startsWith(lower(typed))) return text;
  const length = prefixLength(typed, text);
  return length === null ? text : typed + text.slice(length);
}

function lower(text: string): string {
  return text.normalize('NFC').toLowerCase();
}

/** Number of mistakes in a word, or null if there are too many for its length. */
function typo(word: string, candidate: string, isLast: boolean, hasOthers: boolean): number | null {
  // Short words are more likely to be other words: "tbd", "none", "mark". "tody" only lacks a letter, though.
  const isTurned = word.length > 3 && word[0] === candidate[1] && word[1] === candidate[0];
  if (word[0] !== candidate[0] && !isTurned) return null;
  // "tomm" has a letter too many.
  const single = word.replace(/(\p{L})\1$/u, '$1');
  if (isLast && !hasOthers && single.length > 2 && single !== word && candidate.startsWith(single)) return 1;
  if (word.length === 4 && candidate.length === 5 && !hasOthers) return editDistance(word, candidate) === 1 ? 1 : null;
  // "lst week".
  if (word.length === 3 && candidate.length === 4 && hasOthers) return editDistance(word, candidate) === 1 ? 1 : null;
  // "nxet" has the letters of "next".
  if (word.length === 4 && candidate.length === 4 && [...word].sort().join() === [...candidate].sort().join()) return editDistance(word, candidate) === 1 ? 1 : null;
  const allowed = word.length < (hasOthers ? 4 : 5) ? 0 : word.length < 7 ? 1 : 2;
  if (allowed === 0) return null;
  let best = editDistance(word, candidate);
  if (isLast) {
    for (let length = word.length - 1; length <= word.length + 1 && length < candidate.length; length++) {
      best = Math.min(best, editDistance(word, candidate.slice(0, length)));
    }
  }
  return best <= allowed ? best : null;
}
