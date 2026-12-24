/** Text folding: what people type and what the vocabulary contains only have to agree after this. */

const SPECIAL: Record<string, string> = {
  ı: 'i', ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', º: 'º', ª: 'ª', '°': 'º', '½': '.5', '¼': '.25', '¾': '.75',
  '’': "'", '‘': "'", 'ʼ': "'", '`': "'", '´': "'", '−': '-', '‐': '-', '‑': '-',
};

export interface Folded {
  text: string;
  /** For every character of `text`, the index in the original string; one extra entry for the end. */
  map: number[];
}

/**
 * Lowercases, drops accents and collapses white space. "Übermorgen", "YARIN" and "demain  matin" become
 * "ubermorgen", "yarin" and "demain matin".
 */
export function foldWithMap(input: string): Folded {
  let text = '';
  const map: number[] = [];
  let index = 0;
  for (const char of input) {
    let folded: string;
    // Most text is ASCII, and all that happens to it is lower case; the rest is slow by comparison.
    if (char > ' ' && char < '\x7f' && char !== '`') {
      folded = char.toLowerCase();
    } else if (char === ' ') {
      folded = text.endsWith(' ') ? '' : ' ';
    } else if (/\p{Cf}/u.test(char)) {
      // Marks for the direction of text and the like, which come along when something is copied.
      folded = '';
    } else if (/\s/u.test(char)) {
      folded = text.endsWith(' ') ? '' : ' ';
    } else {
      const lower = char.toLowerCase();
      folded = SPECIAL[lower] ?? lower.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
      if (/\s/u.test(folded)) folded = '';
    }
    for (const unit of folded) {
      for (let i = 0; i < unit.length; i++) map.push(index);
      text += unit;
    }
    index += char.length;
  }
  map.push(input.length);
  return { text, map };
}

/** Completion compares the same few phrases with every input. */
const MAX_FOLDED = 5000;
const folded = new Map<string, string>();

export function fold(input: string): string {
  if (input.length > 100) return foldWithMap(input).text;
  let text = folded.get(input);
  if (text === undefined) {
    if (folded.size >= MAX_FOLDED) folded.clear();
    folded.set(input, text = foldWithMap(input).text);
  }
  return text;
}

/** Lower case with its accents, to tell words apart that are the same without them. */
export function spell(input: string): string {
  return input.toLowerCase().normalize('NFC').replace(/[’‘ʼ`´]/g, "'").replace(/\s+/gu, ' ');
}

export function isLetter(char: string | undefined): boolean {
  return char !== undefined && /\p{L}/u.test(char);
}

export function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9';
}

/** Edit distance where swapping two neighbouring letters counts as one mistake. */
export function editDistance(a: string, b: string): number {
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, beforePrevious[j - 2]! + 1);
      }
      current.push(best);
    }
    beforePrevious = previous;
    previous = current;
  }
  return previous[b.length]!;
}
