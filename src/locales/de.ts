import { defineLocale } from '../locale';

/** "nächst" to "nächste", "nächster", "nächsten", "nächstes", "nächstem". */
function inflect(...stems: string[]): string[] {
  return stems.flatMap((stem) => ['e', 'er', 'en', 'es', 'em'].map((ending) => stem + ending));
}

/** "Freitagabend" is "Freitag Abend". */
function compounds(): Record<string, string> {
  const days = ['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonnabend', 'sonntag'];
  const parts = ['morgen', 'vormittag', 'mittag', 'nachmittag', 'abend', 'nacht'];
  return Object.fromEntries(days.flatMap((day) => parts.map((part) => [day + part, `${day} ${part}`])));
}

/** German. */
export const de = defineLocale({
  tag: 'de',
  order: 'dmy',
  hour12: false,
  weekStart: 1,
  months: [
    ['januar', 'jan', 'jänner'], ['februar', 'feb', 'feber'], ['märz', 'mär', 'mrz', 'maerz'], ['april', 'apr'],
    ['mai'], ['juni', 'jun'], ['juli', 'jul'], ['august', 'aug'], ['september', 'sep', 'sept'],
    ['oktober', 'okt'], ['november', 'nov'], ['dezember', 'dez'],
  ],
  weekdays: [
    ['sonntag', 'so'], ['montag', 'mo'], ['dienstag', 'di'], ['mittwoch', 'mi'], ['donnerstag', 'do'],
    ['freitag', 'fr'], ['samstag', 'sa', 'sonnabend'],
  ],
  units: {
    minute: ['min', 'minute', 'minuten'],
    hour: ['h', 'std', 'stunde', 'stunden'],
    day: ['t', 'd', 'tag', 'tage', 'tagen', 'tages'],
    workday: ['at', 'arbeitstag', 'arbeitstage', 'arbeitstagen', 'werktag', 'werktage', 'werktagen'],
    week: ['w', 'woche', 'wochen', 'kw', 'kalenderwoche'],
    weekend: ['wochenende', 'wochenenden'],
    month: ['m', 'monat', 'monate', 'monaten', 'monats'],
    quarter: ['q', 'quartal', 'quartale', 'quartalen', 'quartals'],
    year: ['j', 'jahr', 'jahre', 'jahren', 'jahres'],
  },
  words: {
    now: ['jetzt'],
    today: ['heute', 'h'],
    tomorrow: ['morgen'],
    yesterday: ['gestern'],
    dayAfterTomorrow: ['übermorgen', 'uebermorgen'],
    dayBeforeYesterday: ['vorgestern'],
    next: inflect('nächst', 'naechst'),
    coming: inflect('kommend'),
    last: inflect('letzt', 'vorig', 'vergangen'),
    this: inflect('dies'),
    ago: ['vor'],
    in: ['in'],
    before: ['vor'],
    after: ['nach', 'ab'],
    start: ['anfang', 'beginn'],
    middle: ['mitte'],
    end: ['ende'],
    to: ['bis', 'bis zum'],
    from: ['von', 'vom', 'zwischen', 'ab'],
    and: ['und'],
    since: ['seit'],
    until: ['bis', 'bis zum'],
    hourMark: ['uhr', 'h'],
    nthWorkday: ['wt'],
    at: ['um', 'gegen'],
    filler: ['am', 'zum', 'zur', 'im', 'der', 'die', 'das', 'den', 'dem', 'des', 'von', 'vom', 'in der', 'in den'],
  },
  dayParts: {
    morning: ['früh', 'frueh', 'morgens', 'morgen', 'vormittag', 'vormittags'],
    noon: ['mittag', 'mittags'],
    afternoon: ['nachmittag', 'nachmittags'],
    evening: ['abend', 'abends'],
    night: ['nacht', 'nachts'],
    midnight: ['mitternacht'],
  },
  minutes: { halb: -30, 'viertel nach': 15, 'viertel vor': -15, 'dreiviertel': -15 },
  numbers: [
    ['ein', 'eins', 'eine', 'einem', 'einen', 'einer'], ['zwei'], ['drei'], ['vier'], ['fünf', 'fuenf'], ['sechs'],
    ['sieben'], ['acht'], ['neun'], ['zehn'], ['elf'], ['zwölf', 'zwoelf'],
  ],
  ordinals: [inflect('erst'), inflect('zweit'), inflect('dritt'), inflect('viert'), inflect('fünft', 'fuenft')],
  ordinalDot: true,
  shortcuts: {
    ...compounds(),
    'halbe stunde': '30 minuten', 'halben stunde': '30 minuten', 'einer halben stunde': '30 minuten',
    'anderthalb stunden': '90 minuten', 'eineinhalb stunden': '90 minuten',
    monatsmitte: 'mitte monat', jahresmitte: 'mitte jahr', monatsanfang: 'anfang monat', monatsende: 'ende monat', quartalsanfang: 'anfang quartal',
    quartalsende: 'ende quartal', jahresanfang: 'anfang jahr', jahresende: 'ende jahr',
  },
  phrases: [
    'heute', 'morgen', '{weekday}', 'nächsten {weekday}', 'nächste Woche', 'nächsten Monat', 'Monatsende',
    '{n} {Tag|Tage}', '{n} {Woche|Wochen}', '{n} {Monat|Monate}', '{n} {Jahr|Jahre}', '{n} {Arbeitstag|Arbeitstage}',
    '{month}', '{d}. {month}',
    'in {n} {Tag|Tagen}', 'in {n} {Woche|Wochen}', 'in {n} {Monat|Monaten}', 'in {n} {Jahr|Jahren}',
    'in {n} {Arbeitstag|Arbeitstagen}',
    'heute Abend', 'jetzt', 'in {n} {Stunde|Stunden}', 'in {n} {Minute|Minuten}', '{n} {Stunde|Stunden}',
    '{n} {Minute|Minuten}', 'übermorgen', 'Ende der Woche', 'Ende nächster Woche', 'Ende nächsten Monats',
    'Quartalsende', 'Jahresende', 'nächster Arbeitstag', 'nächstes Wochenende', 'nächstes Quartal', 'nächstes Jahr',
    'gestern', 'letzten {weekday}', 'letzte Woche', 'letzten Monat', 'letztes Jahr', 'vor {n} {Tag|Tagen}',
    'vor {n} {Woche|Wochen}', 'vor {n} {Monat|Monaten}', 'vor {n} {Jahr|Jahren}', 'diesen {weekday}',
    '{weekday} nächster Woche', 'dieses Wochenende', 'vorgestern', 'Monatsanfang', 'Anfang nächsten Monats',
    'Quartalsanfang', 'Anfang nächsten Quartals', 'Jahresanfang', 'Anfang nächsten Jahres',
    'Ende letzten Monats', 'Ende {month}', 'erster {weekday} nächsten Monats', 'letzter {weekday} des Monats',
    'letzter Arbeitstag des Monats', 'letzter Arbeitstag nächsten Monats', 'erster Arbeitstag nächsten Monats',
    'letzter Arbeitstag', 'letztes Wochenende', 'letztes Quartal',
  ],
  rangePhrases: [
    'diese Woche', 'letzte 7 Tage', 'dieser Monat', 'letzte {n} {Tag|Tage}', 'letzte Woche', 'letzter Monat',
    'letzte 30 Tage', 'nächste Woche', 'nächste 7 Tage', 'nächster Monat', 'nächste {n} {Tag|Tage}', 'dieses Quartal',
    'letztes Quartal', 'nächstes Quartal', 'dieses Jahr', 'letztes Jahr', 'nächstes Jahr', 'ytd', 'mtd', 'qtd',
    'letzte {n} {Woche|Wochen}', 'letzte {n} {Monat|Monate}', 'letzte {n} {Jahr|Jahre}', 'nächste {n} {Woche|Wochen}',
    'nächste {n} {Monat|Monate}', 'dieses Wochenende', 'nächstes Wochenende', 'letztes Wochenende',
    'Montag bis Freitag', 'seit {weekday}', 'bis {weekday}', 'Q1', 'Q2', 'Q3', 'Q4', '{month}',
  ],
  messages: {
    invalid: 'Das ist kein Datum.',
    required: 'Bitte ein Datum eingeben.',
    tooEarly: 'Das früheste Datum ist {limit}.',
    tooLate: 'Das späteste Datum ist {limit}.',
  },
});
