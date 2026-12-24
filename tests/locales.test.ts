import { describe, expect, it } from 'vitest';
import { createFactory } from '../src/core';
import { createDateShortcuts, de, defineLocale, en, es, fr, it as italian, nl, pt, tr } from '../src/index';
import { NOW, engine, read, readRange } from './helpers';

const LOCALES = [en, de, es, fr, italian, nl, pt, tr];

// Today is Wednesday, May 15, 2024, 10:00. All dates below are written by hand.

const DATES: Record<string, Record<string, string>> = {
  de: {
    heute: '2024-05-15', morgen: '2024-05-16', übermorgen: '2024-05-17', gestern: '2024-05-14', Freitag: '2024-05-17',
    'nächsten Freitag': '2024-05-24', 'naechsten freitag': '2024-05-24', 'letzten Mittwoch': '2024-05-08',
    'in 3 Tagen': '2024-05-18', 'vor 2 Wochen': '2024-05-01', 'in einer Woche': '2024-05-22', '+2t': '2024-05-17',
    '3 Tage vor Monatsende': '2024-05-28', '23.3.': '2025-03-23', '23.3.2024': '2024-03-23', '17. Mai': '2024-05-17',
    '17. Mai 2024': '2024-05-17', '3.': '2024-06-03', 'morgen um 17 Uhr': '2024-05-16T17:00',
    'morgen 17:30': '2024-05-16T17:30', 'morgen früh': '2024-05-16T09:00', 'heute Abend': '2024-05-15T18:00',
    'Ende nächsten Monats': '2024-06-30', 'erster Montag im Juni': '2024-06-03', 'MÄRZ 2024': '2024-03-01',
    'letzter Arbeitstag des Monats': '2024-05-31', 'KW 30': '2024-07-22', 'zum 1.6.': '2024-06-01',
    '3 Tage nach Monatsende': '2024-06-03', 'Sa.': '2024-05-18', 'Sa., 18. Mai': '2024-05-18', 'Samstag.': '2024-05-17',
    'Sa..': '2024-05-17', '18.5..': '2024-05-17', 'Sept. 2024': '2024-09-01',
  },
  es: {
    hoy: '2024-05-15', mañana: '2024-05-16', manana: '2024-05-16', ayer: '2024-05-14', viernes: '2024-05-17',
    'pasado mañana': '2024-05-17', 'el próximo viernes': '2024-05-24', 'el viernes que viene': '2024-05-24',
    'en 3 días': '2024-05-18', 'hace 2 semanas': '2024-05-01', '17 de mayo': '2024-05-17',
    '17 de mayo de 2024': '2024-05-17', '17/5/2024': '2024-05-17', 'fin de mes': '2024-05-31',
    'mañana a las 17:00': '2024-05-16T17:00', 'primer lunes de junio': '2024-06-03',
  },
  fr: {
    "aujourd'hui": '2024-05-15', 'aujourd’hui': '2024-05-15', demain: '2024-05-16', hier: '2024-05-14',
    'après-demain': '2024-05-17', vendredi: '2024-05-17', 'vendredi prochain': '2024-05-24',
    'dans 3 jours': '2024-05-18', 'il y a 2 semaines': '2024-05-01', '17 mai': '2024-05-17', '1er juin': '2024-06-01',
    '17/05/2024': '2024-05-17', 'fin du mois': '2024-05-31', 'demain à 17h30': '2024-05-16T17:30',
    'demain 17h': '2024-05-16T17:00', 'premier lundi de juin': '2024-06-03', 'mois prochain': '2024-06-01',
  },
  it: {
    oggi: '2024-05-15', domani: '2024-05-16', ieri: '2024-05-14', dopodomani: '2024-05-17', venerdì: '2024-05-17',
    venerdi: '2024-05-17', 'venerdì prossimo': '2024-05-24', 'tra 3 giorni': '2024-05-18',
    '2 settimane fa': '2024-05-01', '17 maggio': '2024-05-17', '17/5': '2024-05-17', 'fine mese': '2024-05-31',
    'domani alle 17:00': '2024-05-16T17:00', 'primo lunedì di giugno': '2024-06-03',
  },
  nl: {
    vandaag: '2024-05-15', morgen: '2024-05-16', gisteren: '2024-05-14', overmorgen: '2024-05-17',
    vrijdag: '2024-05-17', 'volgende vrijdag': '2024-05-24', 'over 3 dagen': '2024-05-18',
    '2 weken geleden': '2024-05-01', '17 mei': '2024-05-17', '17-5-2024': '2024-05-17',
    'eind van de maand': '2024-05-31', 'morgen om 17:00': '2024-05-16T17:00', 'eerste maandag van juni': '2024-06-03',
  },
  pt: {
    hoje: '2024-05-15', amanhã: '2024-05-16', ontem: '2024-05-14', 'depois de amanhã': '2024-05-17',
    'sexta-feira': '2024-05-17', sexta: '2024-05-17', 'próxima sexta': '2024-05-24', 'em 3 dias': '2024-05-18',
    'há 2 semanas': '2024-05-01', '17 de maio': '2024-05-17', '17/5/2024': '2024-05-17', 'fim do mês': '2024-05-31',
    'amanhã às 17:00': '2024-05-16T17:00', 'primeira segunda-feira de junho': '2024-06-03',
  },
  tr: {
    bugün: '2024-05-15', yarın: '2024-05-16', YARIN: '2024-05-16', dün: '2024-05-14', 'öbür gün': '2024-05-17',
    cuma: '2024-05-17', 'gelecek cuma': '2024-05-24', '3 gün sonra': '2024-05-18', '2 hafta önce': '2024-05-01',
    '17 mayıs': '2024-05-17', '17 Mayıs 2024': '2024-05-17', '17.5.2024': '2024-05-17', 'ay sonu': '2024-05-31',
    'yarın saat 17:00': '2024-05-16T17:00', '+1YIL': '2025-05-15', 'gelecek ayın ilk iş günü': '2024-06-03',
    'cuma 2 hafta sonra': '2024-05-31',
  },
};

const RANGES: Record<string, Record<string, string>> = {
  de: {
    'diese Woche': '2024-05-13/2024-05-19', 'letzte 7 Tage': '2024-05-09/2024-05-15',
    'Montag bis Freitag': '2024-05-20/2024-05-24', 'von Montag bis Freitag': '2024-05-20/2024-05-24',
    'seit Montag': '2024-05-13/2024-05-15', 'bis Freitag': '2024-05-15/2024-05-17',
    '13. - 17. Mai': '2024-05-13/2024-05-17', '13.5. - 17.5.': '2024-05-13/2024-05-17',
    '13.–17.5.2024': '2024-05-13/2024-05-17', 'Mo..Fr': '2024-05-20/2024-05-24', 'Mo.-Fr.': '2024-05-20/2024-05-24',
    '9 bis 17 Uhr': '2024-05-15T09:00/2024-05-15T17:00',
  },
  es: { 'esta semana': '2024-05-13/2024-05-19', 'últimos 7 días': '2024-05-09/2024-05-15', 'lunes a viernes': '2024-05-20/2024-05-24' },
  fr: { 'cette semaine': '2024-05-13/2024-05-19', '7 derniers jours': '2024-05-09/2024-05-15', 'du lundi au vendredi': '2024-05-20/2024-05-24' },
  it: { 'questa settimana': '2024-05-13/2024-05-19', 'ultimi 7 giorni': '2024-05-09/2024-05-15', 'da lunedì a venerdì': '2024-05-20/2024-05-24' },
  nl: { 'deze week': '2024-05-13/2024-05-19', 'laatste 7 dagen': '2024-05-09/2024-05-15', 'maandag tot vrijdag': '2024-05-20/2024-05-24' },
  pt: { 'esta semana': '2024-05-12/2024-05-18', 'últimos 7 dias': '2024-05-09/2024-05-15', 'segunda a sexta': '2024-05-20/2024-05-24' },
  tr: { 'bu hafta': '2024-05-13/2024-05-19', 'son 7 gün': '2024-05-09/2024-05-15', 'pazartesi - cuma': '2024-05-20/2024-05-24' },
};

describe.each(Object.keys(DATES))('%s', (locale) => {
  const dates = engine({ locale });
  it.each(Object.entries(DATES[locale]!))('%s → %s', (input, expected) => expect(read(dates, input)).toBe(expected));
  it.each(Object.entries(RANGES[locale]!))('%s → %s', (input, expected) =>
    expect(readRange(dates, input)).toBe(expected),
  );
});

describe.each(LOCALES)('the vocabulary of $tag', (locale) => {
  const dates = createDateShortcuts({ locale, now: NOW, timeZone: 'UTC' });

  it('covers every phrase that it suggests', () => {
    const fill = (phrase: string, n: number) =>
      phrase
        .replace(/\{weekday(?::(\d)[\d,]*)?\}/, (_, day = '1') => locale.weekdays[Number(day)]![0]!)
        .replace('{until}', locale.weekdays[5]![0]!)
        .replace('{month}', locale.months[6]![0]!)
        .replace('{d}', '12')
        .replace('{n}', String(n))
        .replace(/\{([^{}|]*)\|([^{}|]*)\}/g, n === 1 ? '$1' : '$2');
    for (const n of [1, 4]) {
      for (const phrase of locale.phrases) expect([phrase, n, dates.safeParse(fill(phrase, n)).ok]).toEqual([phrase, n, true]);
      for (const phrase of locale.rangePhrases) {
        expect([phrase, n, dates.safeParseRange(fill(phrase, n)).ok]).toEqual([phrase, n, true]);
      }
    }
  });

  it('knows the names that Intl uses', () => {
    for (const style of ['long', 'short'] as const) {
      for (let i = 0; i < 12; i++) {
        const name = new Intl.DateTimeFormat(locale.tag, { month: style, timeZone: 'UTC' }).format(Date.UTC(2024, i, 15));
        // With a day, because "mar" is both a month and a weekday in Spanish and Italian.
        expect([name, read(dates, `15 ${name}`).slice(5)]).toEqual([name, `${String(i + 1).padStart(2, '0')}-15`]);
      }
      for (let i = 0; i < 7; i++) {
        const name = new Intl.DateTimeFormat(locale.tag, { weekday: style, timeZone: 'UTC' }).format(Date.UTC(2024, 0, 7 + i));
        expect([name, dates.parse(name).date.getUTCDay()]).toEqual([name, i]);
      }
    }
  });

  it('does not depend on upper case and accents', () => {
    const strip = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/ß/g, 'ss');
    for (const { text, result } of dates.suggest('', { limit: 40 })) {
      expect(read(dates, text.toLocaleUpperCase(locale.tag))).toBe(result.iso);
      expect(read(dates, text.toUpperCase())).toBe(result.iso);
      expect(read(dates, strip(text))).toBe(result.iso);
    }
  });

  it('has the abbreviations that work everywhere', () => {
    expect(read(dates, 'eom')).toBe('2024-05-31');
    expect(read(dates, 'soy')).toBe('2024-01-01');
    expect(readRange(dates, 'ytd')).toBe('2024-01-01/2024-05-15');
    expect(read(dates, '2024-05-17')).toBe('2024-05-17');
  });

  it('has a translation for every message', () => {
    const { messages } = locale;
    if (locale !== en) expect(messages.invalid).not.toBe(en.messages.invalid);
    expect(messages.tooEarly).toContain('{limit}');
    expect(messages.tooLate).toContain('{limit}');
  });
});

describe('"at"', () => {
  it.each([
    ['en', 'at 5', '17:00'], ['en', 'at 11', '11:00'], ['en', 'at five', '17:00'], ['de', 'um 5', '05:00'],
    ['de', 'um fünf', '05:00'], ['es', 'a las 5', '05:00'], ['fr', 'à 5', '05:00'], ['it', 'alle 5', '05:00'],
    ['nl', 'om 5', '05:00'], ['pt', 'às 5', '05:00'], ['tr', 'saat 5', '05:00'],
  ])('is followed by an hour, not by a day: %s, %s', (locale, input, time) => {
    expect(read(engine({ locale }), input)).toBe(`2024-05-15T${time}`);
  });

  it('is followed by a time and not by a year', () => {
    const dates = engine({ locale: 'en-GB' });
    expect(read(dates, 'at 2000')).toBe('2024-05-15T20:00');
    expect(read(dates, '17 May at 2000')).toBe('2024-05-17T20:00');
    expect(read(dates, '17 May 2000')).toBe('2000-05-17');
  });
});

describe('regions', () => {
  it('decide about the order of numeric dates, the clock and the first day of the week', () => {
    expect(read(engine({ locale: 'en-US' }), '3/5/2024')).toBe('2024-03-05');
    expect(read(engine({ locale: 'en-GB' }), '3/5/2024')).toBe('2024-05-03');
    expect(read(engine({ locale: 'en-CA' }), '2024-03-05')).toBe('2024-03-05');
    expect(engine({ locale: 'en-GB' }).locale).toMatchObject({ order: 'dmy', hour12: false, weekStart: 1 });
    expect(engine({ locale: 'en-AU' }).locale).toMatchObject({ order: 'dmy', hour12: true, weekStart: 1 });
    expect(engine({ locale: 'pt-PT' }).locale.weekStart).toBe(0);
    expect(engine({ locale: 'es-MX' }).locale.weekStart).toBe(0);
    expect(engine({ locale: 'de-AT' }).locale.weekStart).toBe(1);
  });

  it('never flip day and month on their own', () => {
    expect(read(engine({ locale: 'en-US' }), '17/5/2024')).toBe('invalid_date');
    expect(read(engine({ locale: 'en-GB' }), '5/17/2024')).toBe('invalid_date');
  });

  it('fail for languages without a vocabulary', () => {
    expect(() => engine({ locale: 'ja' })).toThrow(/^locale: there is no vocabulary for "ja"/);
    expect(() => engine({ locale: 'not a tag' })).toThrow(RangeError);
  });
});

describe('locales of your own', () => {
  it('is checked for mistakes', () => {
    expect(() => defineLocale({ tag: 'sv', phrases: ['om {x} dagar'] })).toThrow(/^phrases: "\{x\}"/);
    expect(() => defineLocale({ tag: 'sv', rangePhrases: ['{weekday:7}'] })).toThrow(/^rangePhrases: "\{weekday:7\}"/);
    expect(() => defineLocale({ tag: 'sv', months: [['januari']] })).toThrow(/^months: .* not 12/);
    expect(() => defineLocale({ tag: 'sv', weekdays: [] })).toThrow(/^weekdays: .* not 7/);
    const define = (given: object) => () => defineLocale({ tag: 'sv', ...given });
    expect(define({ words: { todai: ['idag'] } })).toThrow(/^words: "todai" is not one of now, today/);
    expect(define({ words: { today: 'idag' } })).toThrow(/^words\.today: expected a list of texts/);
    expect(define({ units: { days: ['dag'] } })).toThrow(/^units: "days" is not one of/);
    expect(define({ dayParts: { morning: 'morgon' } })).toThrow(/^dayParts\.morning: /);
    expect(define({ numbers: ['ett', 'två'] })).toThrow(/^numbers\[0\]: /);
    expect(define({ words: { today: undefined } })).not.toThrow();
  });

  it('can leave out the number one', () => {
    const cs = defineLocale({ tag: 'cs', units: { day: ['den', 'dny', 'dní'], week: ['týden', 'týdny'], month: ['měsíc'] }, words: { in: ['za'] }, phrases: ['za týden'] });
    const dates = engine({ locale: cs });
    expect([read(dates, 'za týden'), read(dates, 'za měsíc'), read(dates, 'za 2 týdny')]).toEqual(['2024-05-22', '2024-06-15', '2024-05-29']);
    expect(dates.suggest('za t').map(({ text }) => text)).toEqual(['za týden']);
  });

  const sv = defineLocale({
    tag: 'sv',
    units: { day: ['d', 'dag', 'dagar'], week: ['v', 'vecka', 'veckor'], month: ['mån', 'månad', 'månader'] },
    words: {
      today: ['idag'], tomorrow: ['imorgon'], next: ['nästa'], in: ['om'], ago: ['för'], to: ['till'],
      filler: ['på', 'den', 'sedan'],
    },
    phrases: ['idag', 'imorgon', '{weekday}', 'om {n} {dag|dagar}'],
  });
  const createSwedish = createFactory(sv, en);

  it('get the names and conventions from Intl', () => {
    const dates = createSwedish({ now: NOW, timeZone: 'UTC' });
    expect(dates.locale).toMatchObject({ order: 'ymd', hour12: false, weekStart: 1 });
    expect(read(dates, 'imorgon')).toBe('2024-05-16');
    expect(read(dates, 'fredag')).toBe('2024-05-17');
    expect(read(dates, 'nästa vecka')).toBe('2024-05-20');
    expect(read(dates, 'om 3 dagar')).toBe('2024-05-18');
    expect(read(dates, '17 maj 2024')).toBe('2024-05-17');
    expect(readRange(dates, 'måndag till fredag')).toBe('2024-05-20/2024-05-24');
    expect(dates.suggest('om 3').map(({ text }) => text)).toEqual(['om 3 dagar']);
    expect(dates.format(dates.parse('fredag'))).toBe('fre 17 maj 2024');
  });

  it('live next to others in the same factory', () => {
    expect(read(createSwedish({ now: NOW, timeZone: 'UTC', locale: 'en-GB' }), 'tomorrow')).toBe('2024-05-16');
    expect(() => createSwedish({ locale: 'de' })).toThrow(/only for sv, en/);
  });

  it('can be passed directly', () => {
    expect(read(engine({ locale: sv }), 'idag')).toBe('2024-05-15');
  });

  it('can extend a built-in one', () => {
    const casual = { ...en, words: { ...en.words, tomorrow: [...en.words.tomorrow!, 'tomoz'] } };
    expect(read(engine({ locale: casual }), 'tomoz')).toBe('2024-05-16');
  });

  // Whatever `Intl` writes should be readable, because that is what the element shows and lets people edit.
  it.each([
    ['cs', '17. 5.', '2024-05-17'],
    ['cs', '17. 5. 2024', '2024-05-17'],
    ['hr', '1.6.2024.', '2024-06-01'],
    ['hu', '2024. 05. 17.', '2024-05-17'],
    ['ko', '2024. 5. 18.', '2024-05-18'],
    ['sv', '2024-05-17 kl. 17:05', '2024-05-17T17:05'],
    ['el', '17/5/2024 5:05 μ.μ.', '2024-05-17T17:05'],
    ['ar', '2024-05-17، 17:05', '2024-05-17T17:05'],
  ])('read dates as they are written in "%s": %s', (tag, input, expected) => {
    expect(engine({ locale: defineLocale({ tag }) }).parse(input).iso).toBe(expected);
  });

  it('write dates that can be read back in every language of the world', () => {
    const tags = [
      'ar', 'bg', 'bn', 'ca', 'cs', 'da', 'el', 'et', 'fa', 'fi', 'he', 'hi', 'hr', 'hu', 'id', 'ja', 'ko', 'lt', 'lv',
      'nb', 'pl', 'ro', 'ru', 'sk', 'sl', 'sr', 'sv', 'th', 'uk', 'vi', 'zh', 'zh-TW',
    ];
    for (const tag of tags) {
      const dates = engine({ locale: defineLocale({ tag }) });
      for (const iso of ['2024-05-17', '2024-12-31T17:05', '2031-01-02T00:00']) {
        expect(dates.parse(dates.format(dates.parse(iso))).iso, `${tag} ${iso}`).toBe(iso);
      }
    }
    const japanese = engine({ locale: defineLocale({ tag: 'ja' }) });
    expect(japanese.format(japanese.parse('2024-05-17T17:05'))).toBe('2024-05-17 17:05');
  });

  it('report a shortcut that makes no sense right away', () => {
    const locale = defineLocale({ tag: 'sv', words: { today: ['idag'] }, shortcuts: { ikväll: 'idag kväll' } });
    expect(() => engine({ locale })).toThrow(/shortcuts: "ikväll" stands for "idag kväll", which is not a date/);
  });
});

describe('the words of a region', () => {
  it('replace those of the language', () => {
    expect(engine({ locale: 'fr-CA' }).parse('fin de semaine').iso).toBe('2024-05-18');
    expect(engine({ locale: 'fr' }).parse('fin de semaine').iso).toBe('2024-05-19');
  });
});
