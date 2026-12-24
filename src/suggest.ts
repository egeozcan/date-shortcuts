/**
 * Completion. Candidates are generated generously, from the phrases of the locale and from patterns for
 * numbers, and then every one of them has to pass the parser. That is why no suggestion can ever be invalid.
 */

import { mod, weekdayOf, type EpochDay } from './calendar';
import type { Locale, Unit } from './locale';
import { editDistance, fold } from './text';
import type { DateResult, RangeResult, Suggestion, SuggestOptions } from './types';
import type { Meaning, Vocabulary } from './vocabulary';
import { DAY_MS } from './zone';

export type Mode = 'date' | 'range';

type Result = DateResult | RangeResult;

/** One consistent view of the engine: all candidates of a call are read at the same "now". */
export interface Session {
  today: EpochDay;
  now: number;
  /** Whether a date is more likely to be in the past, as a date of birth is. */
  isPast: boolean;
  /** The month of today, 1 to 12, and its year. */
  month: number;
  year: number;
  /** Returns null for anything that is not a valid result. */
  read(text: string, mode: Mode): Result | null;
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
/** "5000 days" is allowed, but nobody needs to have it completed. */
const MAX_AMOUNT = 999;
/** "du le vendredi" and "de el viernes": the two words are written as one. */
const UNCONTRACTED =
  /(?:^|\s)(?:(?:de|a|à|jusqu'à|di|da|em|en|du|au|del|al|dal|do|ao|no) (?:le|les|el|il|i|gli|o|os) |(?:du|au|del|al|dal|do|ao|no) (?:la |a |as |l'))/iu;
/** Ends with an article that only nouns can follow: "du lundi au vendredi", but not "au demain". */
const AFTER_ARTICLE = /(?:^|\s|')(?:du|au|del|al|dal|do|ao|no|le|el|il|o) $/iu;
/** Takes an article with most nouns: "jusqu'à la semaine prochaine", "hasta el próximo mes". */
const BEFORE_ARTICLE = /(?:^|\s|')(?:à|a) $/iu;
/** These have an article in them, which hours do not take: "vom Montag", but "von 9 bis 17 Uhr". */
const CONTRACTED = /^(?:du|vom|del|dal|do|da)$/;
/** An end that moves the start further than this belongs to another range: "May 20 - " is no "May 20 to today". */
const MAX_MOVE = 100 * DAY_MS;

/** Words between other words. */
const SMALL_WORDS = new Set<Meaning['type']>(['to', 'from', 'and', 'since', 'until']);

const SHIFT_UNITS: readonly Unit[] = ['day', 'week', 'month', 'year', 'workday', 'hour', 'minute'];

export class Suggester {
  private readonly weekdays: string[];
  private readonly months: string[];
  private readonly plural: Intl.PluralRules;
  private readonly phrases: Record<Mode, Phrase[]>;
  /** All of them, folded, in the singular and in the plural. */
  private readonly beginnings: string[];
  /** The articles of the phrases that are also in the list with one. */
  private readonly articles: Map<string, string>;

  constructor(
    private readonly locale: Locale,
    private readonly vocabulary: Vocabulary,
    shortcutNames: readonly string[],
  ) {
    this.weekdays = displayNames(locale, 'weekday');
    this.months = displayNames(locale, 'month');
    this.plural = new Intl.PluralRules(locale.tag);
    const dates = [...shortcutNames, ...locale.phrases];
    const shorthands = Object.keys(locale.shortcuts).map((template, i): Phrase => ({
      template, index: dates.length + i, isShorthand: true,
    }));
    const all = [...dates, ...locale.rangePhrases];
    this.beginnings = [...new Set(['$1', '$2'].flatMap((form) =>
      all.map((phrase) => fold(phrase.replace(/\{([^{}|]*)\|([^{}|]*)\}/g, form)))))];
    this.articles = new Map(expand(dates).flatMap((phrase) => {
      const [, article, rest] = /^(l[aeo]? |l'|el |il |[oa] )(.*)$/.exec(phrase.template) ?? [];
      return article && rest ? [[nounOf({ ...phrase, template: rest }), article] as const] : [];
    }));
    this.phrases = {
      date: [...expand(dates), ...shorthands],
      range: expand([...shortcutNames, ...locale.rangePhrases, ...locale.phrases]),
    };
  }

  suggest<T extends Result>(input: string, mode: Mode, session: Session, options: SuggestOptions = {}): Suggestion<T>[] {
    const limit = options.limit ?? 8;
    const typed = input.trimStart();
    const suggestions: Suggestion<T>[] = [];
    if (typed.length > MAX_LENGTH || !(limit > 0)) return suggestions;
    const seen = new Set<string>();

    const toSuggestion = (text: string, result: Result): Suggestion<T> => ({
      text,
      completion: typed ? text.slice(prefixLength(typed, text) ?? text.length) : '',
      label: session.format(result),
      hint: session.hint(result),
      result: result as T,
    });
    const complete = typed.trimEnd();
    const add = (text: string, result: Result): boolean => {
      if (seen.has(result.iso)) {
        // "fri" is complete, but "friday" is the better way to say the same.
        const [first] = suggestions;
        const isWordCompleted = /^\S+$/.test(text.slice(prefixLength(typed, text) ?? text.length));
        if (first?.text === complete && isWordCompleted && isSame(first.result, result) && this.meansSame(typed, text)) {
          suggestions[0] = toSuggestion(text, result);
        }
        return false;
      }
      seen.add(result.iso);
      suggestions.push(toSuggestion(text, result));
      return true;
    };

    // "de lunes a" can be read, but only without its last word.
    const isOpen = mode === 'range' && complete !== typed && this.endsWithConnector(typed);
    if (complete && !isOpen && !this.awaitsMore(complete)) {
      const result = session.read(complete, mode);
      if (result) add(complete, result);
    }

    let reads = 0;
    const take = (candidates: Candidate[]): void => {
      candidates.sort((a, b) => a.cost - b.cost);
      const tried = new Set<string>();
      const perGroup = new Map<string, number>();
      const postponed: Candidate[] = [];
      const read = ({ text, accept }: Candidate): boolean => {
        if (tried.has(text)) return false;
        tried.add(text);
        reads++;
        const result = session.read(text, mode);
        return result !== null && (!accept || accept(result)) && add(text, result);
      };
      for (const candidate of candidates) {
        if (suggestions.length >= limit || reads >= MAX_READS) return;
        const { group } = candidate;
        const count = group === undefined ? 0 : (perGroup.get(group) ?? 0);
        if (count >= MAX_PER_GROUP) postponed.push(candidate);
        else if (read(candidate) && group !== undefined) perGroup.set(group, count + 1);
      }
      for (const candidate of postponed) {
        if (suggestions.length >= limit || reads >= MAX_READS) return;
        read(candidate);
      }
    };

    const found = suggestions.length;
    take(this.candidates(typed, mode, session, false));
    // Only look for typing mistakes when the input leads nowhere as it is.
    if (suggestions.length === found && found === 0) take(this.candidates(typed, mode, session, true));
    if (suggestions.length === 0) {
      // "tomorow 5pm" has its mistake in front of something that is right.
      const corrected = this.correct(typed);
      if (corrected !== typed) {
        const result = this.awaitsMore(corrected) ? null : session.read(corrected.trimEnd(), mode);
        if (result) add(corrected.trimEnd(), result);
        take(this.candidates(corrected, mode, session, false));
      }
    }
    return suggestions;
  }

  /** Replaces words that mean nothing by what they probably should be. */
  private correct(typed: string): string {
    return typed.replace(/\p{L}{5,}/gu, (word) => {
      const folded = fold(word);
      let best = word;
      let fewest = Infinity;
      for (const known of this.vocabulary.phrases.keys()) {
        if (known.startsWith(folded)) return word;
        const mistakes = known.includes(' ') ? null : typo(folded, known, false, false);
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
    this.fromPhrases('', typed, mode, session, fuzzy, result);
    // In a range, a dash with a space before it waits for the other half, and nothing is subtracted.
    if (mode === 'date' || !/[+-]\s|\s-(?!\d)/.test(typed)) this.fromSigns(typed, session, result);
    this.fromTimes('', typed, -0.041, result);
    this.fromDayParts('', typed, 0.09, result);
    this.fromYears(typed, session, result);
    if (mode === 'range') this.fromAmounts(typed, result);

    // Everything before a space can be a finished part that is only waiting for its continuation.
    for (const { 0: space, index } of [...typed.matchAll(/\s+/gu)].slice(-MAX_TAIL_WORDS)) {
      const head = typed.slice(0, index + space.length);
      const tail = typed.slice(head.length);
      if (mode === 'range' && this.endsWith(head, 'from')) this.fromHours(head, tail, session, result);
      if (mode === 'range' && this.endsWithConnector(head)) {
        const first = this.withoutEnd(head);
        const start = this.withoutFrom(first);
        const ends: Candidate[] = [];
        // "from " waits for both halves.
        if (start.trim()) {
          // "de las 9 a las " waits for an hour. The French "à" goes with days too.
          const isForHours = this.awaitsTime(head) && !fold(head).trim().endsWith(` ${fold(this.locale.words.to?.[0] ?? '')}`);
          if (!isForHours) this.fromPhrases(head, tail, 'date', session, fuzzy, ends, this.contextOfStart(start, session));
          // In "from 9 to", the 9 is more likely an hour than a day.
          const isHour = /^\d{1,2}$/.test(start.trim()) && start.trim() !== first.trim();
          this.fromEndTimes(head, tail, isHour ? `${start.trim()}:00` : start, session, ends);
        } else {
          this.fromPhrases(head, tail, 'range', session, fuzzy, ends);
          const { to = [], and = [] } = this.locale.words;
          const joins = (this.isBetween(head) ? and : to).map((word) => ` ${word} `);
          for (const candidate of ends) candidate.cost += COST.continuation;
          if (this.endsWith(head, 'from')) {
            // "from this week" leads nowhere, unlike "from Monday to Friday", and "dalle" only goes with hours.
            const isFull = ({ text }: Candidate) =>
              joins.some((word) => text.includes(word)) && !this.has(words(text.slice(head.length))[0] ?? '', 'from');
            ends.splice(0, ends.length, ...(this.awaitsTime(head) ? [] : ends.filter(isFull)));
          }
        }
        const accept = this.keepsStart(start, session);
        for (const candidate of ends) candidate.accept ??= accept;
        result.push(...ends);
      } else {
        const before = session.read(head.trimEnd(), mode);
        const context = this.contextOf(head);
        const isAt = this.awaitsTime(head);
        if (isAt && (before || head.trim() === typed.trim()) && !tail) this.fromTimes(head, '', 0, result);
        // "le mois " only waits for the word that says which one, and those are phrases of their own.
        const named = words(head).filter((word) => !this.isFiller(word));
        if (named.length === 1 && this.has(named[0]!, 'unit')) continue;
        // "5pm " still needs a day.
        const { tomorrow: [tomorrow] = [] } = this.locale.words;
        const isTimed = before !== null && (before.kind === 'range' ? before.start.time : before.time) !== null;
        const isFramed = mode === 'range' && this.withoutFrom(head) !== head;
        if (isTimed && !isFramed && !fuzzy && tomorrow && !/^\d+$/.test(head.trim()) && session.read(`${head}${tomorrow}`, mode)) {
          const days: Candidate[] = [];
          this.fromPhrases(head, tail, 'date', session, 'prefix', days, 'unit');
          for (const candidate of days) {
            candidate.cost -= COST.inside;
            candidate.accept = (value) => (value.kind === 'range' ? value.start : value).time !== null;
          }
          result.push(...days);
          continue;
        }
        if (before) {
          const isDay = before.kind === 'range' ? before.start.iso === before.end.iso : before.precision === 'day';
          if (tail || (isDay && context !== 'small' && !this.isFiller(words(head).at(-1) ?? ''))) this.fromTimes(head, tail, 0, result);
          // "17 ma" is on its way to March or May, and not to the morning, and "2 weeks a" to "ago".
          this.fromDayParts(head, tail, context === 'other' || context === 'month' ? 0 : COST.inside + 0.2, result);
          const isOf = !tail && context !== 'month' && this.isFiller(words(head).at(-1) ?? '') && !isAt;
          if ((context === 'number' && tail && !fuzzy) || isOf) this.fromMonths(head, tail, session, result);
          if (mode === 'range' && isDay && tail && context !== 'number') this.fromHours(head, tail, session, result, true);
        }
        // "next week f" and "first Monday of j". After a full date, only "in 14 da" makes sense.
        const isFull = !this.isFiller(words(head).at(-1) ?? '') && (before?.kind === 'range'
          ? before.start.iso === before.end.iso
          : before?.precision === 'day' || before?.precision === 'minute');
        const isListed = context === 'small' && this.isListed(head);
        // "2 weeks before " waits for a day as well.
        const isWaiting = this.endsWith(head, 'before') || this.endsWith(head, 'after');
        if (!fuzzy && (tail || isWaiting) && !isListed) this.fromPhrases(head, tail, 'date', session, isFull ? 'amount' : 'prefix', result, isWaiting ? 'unit' : context);
      }
    }
    if (mode === 'range') {
      // "mon-f", "mon..f" and "mon -", where nothing separates the dash from the second half yet.
      const glued = /^(.*[^\s\-–—.])(\s*)(-|–|—|\.\.)([^\s\-–—.]*)$/u.exec(typed);
      if (glued) {
        const [, first, space, dash, tail] = glued as unknown as [string, string, string, string, string];
        const head = first + space + dash + (tail ? '' : space);
        const start = this.withoutFrom(first);
        const others = result.splice(0);
        this.fromPhrases(head, tail, 'date', session, tail && !fuzzy ? 'prefix' : fuzzy, result, this.contextOfStart(start, session));
        this.fromEndTimes(head, tail, start, session, result);
        const accept = this.keepsStart(start, session);
        for (const candidate of result) candidate.accept ??= accept;
        result.push(...others);
      }
      // A dash that ends up as a subtraction is not what "5pm - 7" is waiting for.
      for (const candidate of result) if (/\s-\s/.test(candidate.text)) candidate.accept ??= isRange;
    }

    if (!typed && session.isPast) {
      for (const candidate of result) {
        candidate.accept = (value) => (value.kind === 'range' ? value.start : value).date.getTime() <= session.now;
      }
    }

    // Something complete can still be made more precise.
    const complete = /\S$/u.test(typed) && mode === 'date' ? session.read(typed, mode) : null;
    if (complete?.kind === 'date') {
      if (complete.precision === 'day') this.fromTimes(`${typed} `, '', COST.continuation, result);
      if (complete.precision === 'month' || complete.precision === 'quarter') {
        this.addYears(`${typed} `, '', COST.continuation, session, result);
      }
    }
    return result;
  }

  /** "3-5 d" and "3 to 5 d" to "3-5 days". */
  private fromAmounts(typed: string, result: Candidate[]): void {
    const match = /^(.*\d\s*(?:[-–—]|\s\p{L}+\s)\s*(\d+))(\s*)(\p{L}*)$/u.exec(typed);
    if (!match) return;
    const [, head, digits, gap, letters] = match as unknown as [string, string, string, string, string];
    if (!gap && !letters) return;
    this.phrases.date.filter(({ template }) => /^\{n\} (?:\{[^}]*\}|\p{L}+)$/u.test(template)).forEach((phrase, i) => {
      const text = this.render(phrase, { value: Number(digits), text: digits })?.slice(digits.length + 1);
      if (text && fold(text).startsWith(fold(letters))) {
        result.push({ text: head + gap + continueWith(letters, text), cost: (letters ? 0.02 : 0.2) + i / 1000, accept: isRange });
      }
    });
  }

  /** "from 9" and "tomorrow f" to "from 9am to 5pm". */
  private fromHours(head: string, tail: string, session: Session, result: Candidate[], needsWord = false): void {
    const { words: vocabulary } = this.locale;
    const { from = [], to = [], and = [], at = [] } = vocabulary;
    // "de 9h à 17h" and "dalle 9 alle 17": the word for hours, where there is one.
    const word = needsWord
      ? (from.find((name) => at.includes(name)) ?? from[0])
      : from.filter((name) => fold(head).trim().endsWith(fold(name))).sort((a, b) => b.length - a.length)[0];
    if (!word || CONTRACTED.test(word) || (needsWord && !fold(word).startsWith(fold(tail)))) return;
    const until = (this.isBetween(word) ? and[0] : (at.includes(word) ? to.find((name) => at.includes(name)) : to[0])) ?? '-';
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

  /** True for "between ", which waits for an "and" and not for a "to". */
  private isBetween(head: string): boolean {
    const and = (this.locale.words.and ?? []).map((name) => ` ${fold(name)} `);
    const word = words(head).at(-1);
    return this.locale.rangePhrases.some((phrase) => words(phrase)[0] === word && and.some((name) => fold(phrase).includes(name)));
  }

  /** What to expect after the first half of a range. */
  private contextOfStart(start: string, session: Session): Context {
    if (this.has(words(start).at(-1) ?? '', 'weekday')) return 'week';
    const begin = session.read(start.trim(), 'date');
    return begin?.kind === 'date' && begin.time !== null ? 'time' : 'other';
  }

  private has(word: string, type: Meaning['type']): boolean {
    return this.vocabulary.phrases.get(word)?.some((meaning) => meaning.type === type) ?? false;
  }

  /** The time that a range ends at. If it starts at one, that is the most likely end. */
  private fromEndTimes(head: string, tail: string, start: string, session: Session, result: Candidate[]): void {
    if (AFTER_ARTICLE.test(head)) return;
    const begin = session.read(start, 'date');
    if (begin?.kind !== 'date' || begin.time === null) {
      this.fromTimes(head, tail, 0.03, result);
      return;
    }
    const times: Candidate[] = [];
    if (tail) {
      this.fromTimes(head, tail, -0.1, times);
    } else {
      // "2pm - " is likely to end an hour or two later, and "9am - " with the working day.
      const [hour, minute] = begin.time.split(':').map(Number) as [number, number];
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
    const { am = [], pm = [] } = this.locale.words;
    return `${hour % 12 || 12}${minute ? `:${minutes}` : ''}${(hour < 12 ? am[0] : pm[0]) ?? (hour < 12 ? 'am' : 'pm')}`;
  }

  /** Accepts ranges that start about where the first half on its own says. */
  private keepsStart(start: string, session: Session): (result: Result) => boolean {
    const begin = session.read(start.trimEnd(), 'date');
    return (value) => {
      if (!isRange(value) || value.kind !== 'range') return false;
      if (begin?.kind !== 'date') return true;
      if (begin.time !== null) return value.start.iso === begin.iso;
      return Math.abs(value.start.date.getTime() - begin.date.getTime()) <= MAX_MOVE;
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
    if (!/\p{L}$/u.test(typed)) return true;
    const [a, b] = [typed, text].map((value) => (this.vocabulary.phrases.get(words(value).at(-1) ?? '') ?? []).map(essence));
    return a!.some((meaning) => b!.includes(meaning));
  }

  private endsWithConnector(head: string): boolean {
    if (/(?:-|–|—|\.\.)\s*$/.test(head)) return true;
    return this.meaningsAtEnd(head).some(({ type }) => SMALL_WORDS.has(type));
  }

  private endsWith(head: string, type: Meaning['type']): boolean {
    return this.meaningsAtEnd(head).some((meaning) => meaning.type === type);
  }

  /** What the longest phrase at the end means. */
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
    const today = weekdayOf(session.today);
    // "à la semaine prochaine" and "hasta el próximo mes", but "bis nächste Woche".
    const isInside = typeof matching === 'string';
    const isListed = isInside && this.isListed(head);
    const areDaysListed = isInside && this.isListed(head, '{weekday');
    const isAfterArticle = AFTER_ARTICLE.test(head);
    const needsArticle = this.articles.size > 0 && BEFORE_ARTICLE.test(head);
    for (const phrase of this.phrases[mode]) {
      const text = this.render(phrase, amount ?? (mode === 'range' ? DEFAULT_RANGE_AMOUNT : DEFAULT_AMOUNT));
      if (text === null || (matching === 'amount' && !phrase.template.includes('{n}'))) continue;
      if (isInside && phrase.isShorthand) continue;
      // Gender and number depend on what comes before: "las últimas 3 semanas", but "los últimos 3 días".
      if ((isListed && /^\{[nd]\}/.test(phrase.template)) || (areDaysListed && phrase.template === '{weekday}')) continue;
      if (((isInside && context === 'unit') || context === 'time') && phrase.template.includes('{n}')) continue;
      // After something that is complete already, an amount needs a word that connects it: "Friday in 2 weeks".
      if (matching === 'amount' && phrase.template.startsWith('{n}')) continue;
      // The number in "May 17" is a day.
      if (context === 'month' && phrase.template.includes('{n}')) continue;
      let cost = this.match(tail, wanted, text, matching === true);
      if (cost === null || (isInside && cost >= COST.inexact)) continue;
      const isExpected = context === 'week' && phrase.weekday !== undefined && phrase.template.startsWith('{weekday');
      if (isInside && !isExpected) cost += COST.inside;
      let rank = phrase.index;
      // The weekday after tomorrow comes first, tomorrow itself last; months start with the current one.
      if (phrase.weekday !== undefined) rank += EXPANSION_STEP * mod(phrase.weekday - (phrase.last === undefined ? today + 2 : 1), 7);
      if (phrase.month !== undefined) rank += EXPANSION_STEP * mod(phrase.month - session.month, 12);
      const article = needsArticle || isAfterArticle ? this.articles.get(nounOf(phrase)) : undefined;
      if (needsArticle && article && !/^\{(?:weekday|d)\}/.test(phrase.template)) continue;
      if (isAfterArticle && !(article && /^(?:[lei][el]|o) $/.test(article))) continue;
      if (!isInside && context === 'week' && phrase.template === '{weekday}') rank -= 100;
      if (head && !UNCONTRACTED.test(head) && UNCONTRACTED.test(`${head}${text} `)) continue;
      const candidate: Candidate = { text: head + continueWith(tail, text), cost: cost + rank / 1000 };
      if (/\{(?:weekday|month).*\} |. \{(?:weekday|month)/.test(phrase.template)) candidate.group = phrase.template;
      result.push(candidate);
    }
  }

  /** The number in the input, in digits or as a word. */
  private amountIn(wanted: readonly string[]): Amount | null {
    for (const [i, first] of wanted.entries()) {
      if (/^\d+$/.test(first)) return { value: Number(first), text: first };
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

  private render({ template, weekday, month, last }: Phrase, amount: Amount): string | null {
    let text = template;
    if (weekday !== undefined) text = text.replace(/\{weekday[^}]*\}/, this.weekdays[weekday]!);
    if (last !== undefined) text = text.replace('{until}', this.weekdays[last]!);
    if (month !== undefined) text = text.replace('{month}', this.months[month - 1]!);
    if (text.includes('{d}')) {
      if (amount.isDefault || amount.value < 1 || amount.value > 31 || !/^\d+$/.test(amount.text)) return null;
      text = text.replace('{d}', amount.text);
    }
    if (text.includes('{n}')) {
      const { value, text: written } = amount;
      if (value < 1 || value > MAX_AMOUNT) return null;
      const one = this.plural.select(value) === 'one';
      text = text.replace(/\{([^{}|]*)\|([^{}|]*)\}/g, one ? '$1' : '$2').replace('{n}', written);
    }
    return text;
  }

  /** How far the input is from being the beginning of `text`, or null if it is not at all. */
  private match(tail: string, wanted: readonly string[], text: string, fuzzy: boolean): number | null {
    if (fold(text).startsWith(fold(tail))) return fuzzy ? null : keepsAccents(tail, text) ? 0 : COST.accent;
    if (squash(text).startsWith(squash(tail))) return fuzzy ? null : COST.punctuation;
    const offered = words(text);
    let cost: number = fuzzy ? COST.fuzzy : COST.inexact;
    let position = 0;
    for (const [i, word] of wanted.entries()) {
      const isLast = i === wanted.length - 1;
      let matched = false;
      for (; position < offered.length && !matched; position++) {
        const candidate = offered[position]!;
        if (candidate.startsWith(word)) {
          matched = true;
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

  /** True for "tomorrow at", which can be read but is not finished. */
  private awaitsTime(text: string): boolean {
    return this.meaningsAtEnd(text).some((meaning) => meaning.type === 'filler' && meaning.at);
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
      result.push({ text: continueWith(typed, start + name), cost: i / 100 });
    });
  }

  private fromTimes(head: string, tail: string, extra: number, result: Candidate[]): void {
    if (AFTER_ARTICLE.test(head)) return;
    const { hour12, words: vocabulary } = this.locale;
    const am = vocabulary.am?.[0] ?? 'am';
    const pm = vocabulary.pm?.[0] ?? 'pm';
    const push = (times: string[]) => {
      times.forEach((time, i) => {
        result.push({
          text: head + continueWith(tail, time),
          cost: extra + 0.05 + i / 100,
          accept: (value) => (value.kind === 'range' ? value.end.time : value.time) !== null,
        });
      });
    };
    if (!tail) {
      if (head) push(hour12 ? [`9${am}`, `12${pm}`, `5${pm}`] : ['9:00', '12:00', '17:00']);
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
  private fromDayParts(head: string, tail: string, extra: number, result: Candidate[]): void {
    if (!tail) return;
    Object.values(this.locale.dayParts).forEach((names, i) => {
      const name = names?.find((candidate) => fold(candidate).startsWith(fold(tail)));
      if (name) result.push({ text: head + continueWith(tail, name), cost: extra + i / 100 });
    });
    // "tomorrow a" to "tomorrow at 9am".
    const at = this.locale.words.at?.find((word) => fold(word).startsWith(fold(tail)));
    if (at) this.fromTimes(`${head}${continueWith(tail, at)} `, '', extra + 0.05, result);
  }

  /** "Friday 17 ma" to "Friday 17 May". */
  private fromMonths(head: string, tail: string, session: Session, result: Candidate[]): void {
    this.months.forEach((name, i) => {
      if (fold(name).startsWith(fold(tail)) && keepsAccents(tail, name)) {
        result.push({ text: head + continueWith(tail, name), cost: mod(i + 1 - session.month, 12) / 100 });
      }
    });
  }

  /** "march 5 2" to "march 5 2025", and "3/5" to "3/5/2025". */
  private fromYears(typed: string, session: Session, result: Candidate[]): void {
    const numeric = /^(\d{1,2}([./-])\d{1,2})(?:\2(\d{0,3}))?$/.exec(typed);
    const named = /^(.*\s)(\d{1,3})$/u.exec(typed);
    if (!numeric && !named) return;
    // "in 2" is about to become "in 2 days".
    if (named && !session.read(named[1]!.trimEnd(), 'date') && !session.read(named[1]!.trimEnd(), 'range')) return;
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
          const { iso, time } = value.kind === 'range' ? value.end : value;
          return time === null && iso.startsWith(year);
        },
      });
    });
  }
}

/** Fills in the weekdays and months of the templates; numbers have to wait for the input. */
function expand(templates: readonly string[]): Phrase[] {
  return templates.flatMap((template, index): Phrase[] => {
    const weekday = /\{weekday(?::([\d,]+))?\}/.exec(template);
    if (weekday) {
      const days = weekday[1]?.split(',').map(Number) ?? [0, 1, 2, 3, 4, 5, 6];
      // "from Monday to Friday", "from Friday to Sunday" and "from Sunday to Thursday".
      const last = (day: number) => template.includes('{until}') && { last: day === 0 ? 4 : day < 5 ? 5 : 0 };
      return days.map((day) => ({ template, index, weekday: day, ...last(day) }));
    }
    if (template.includes('{month}')) {
      return Array.from({ length: 12 }, (_, i) => ({ template, index, month: i + 1 }));
    }
    return [{ template, index }];
  });
}

/** What a phrase is about, whatever weekdays its template is for. */
function nounOf({ template, weekday, month }: Phrase): string {
  return `${fold(template.replace(/:[\d,]+\}/, '}'))} ${weekday ?? ''} ${month ?? ''}`;
}

/** Names as Intl spells them, capitals included, as long as the vocabulary knows them. */
function displayNames(locale: Locale, field: 'weekday' | 'month'): string[] {
  const known = field === 'weekday' ? locale.weekdays : locale.months;
  const formatter = new Intl.DateTimeFormat(locale.tag, { [field]: 'long', timeZone: 'UTC', calendar: 'gregory' });
  return known.map((names, i) => {
    // January 7, 2024 is a Sunday.
    const day = field === 'weekday' ? Date.UTC(2024, 0, 7) + i * DAY_MS : Date.UTC(2024, i, 15);
    const name = formatter.format(day);
    return names.some((candidate) => fold(candidate) === fold(name)) ? name : (names[0] ?? name);
  });
}

function isRange(value: Result): boolean {
  return value.kind === 'range' && value.start.iso !== value.end.iso;
}

function isSame(a: Result, b: Result): boolean {
  return a.iso === b.iso && (a.kind === 'range' || b.kind === 'range' || a.precision === b.precision);
}

/** A meaning without the details that differ between a word and its abbreviation. */
function essence(meaning: Meaning): string {
  const { type } = meaning;
  if (type === 'unit') return `${type} ${meaning.unit}`;
  if (type === 'month') return `${type} ${meaning.month}`;
  return JSON.stringify(meaning);
}

function words(text: string): string[] {
  return fold(text).match(/\d+|\p{L}+/gu) ?? [];
}

/** Accents may be left out, but where they are typed they count: "mä" is März and not Mai. */
function keepsAccents(typed: string, text: string): boolean {
  return lower(typed) === fold(typed) || lower(text).startsWith(lower(typed));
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
  // Short words are more likely to be other words: "tbd", "none", "mark".
  const allowed = word.length < (hasOthers ? 4 : 5) ? 0 : word.length < 7 ? 1 : 2;
  if (allowed === 0 || word[0] !== candidate[0]) return null;
  let best = editDistance(word, candidate);
  if (isLast) {
    for (let length = word.length - 1; length <= word.length + 1 && length < candidate.length; length++) {
      best = Math.min(best, editDistance(word, candidate.slice(0, length)));
    }
  }
  return best <= allowed ? best : null;
}
