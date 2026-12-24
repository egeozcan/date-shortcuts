import { describe, expect, it } from 'vitest';
import { defineLocale } from '../src/index';
import { engine, read, readRange } from './helpers';

/** Phrases of invitations and plans. "Now" is Wednesday, May 15, 2024, 10:00. */
type Cases = Record<string, Record<string, string>>;

const DATES: Cases = {
  en: {
    'last friday of 2024': '2024-12-27', 'last friday 2024': '2024-12-27', 'first friday of 2024': '2024-01-05', 'friday at 2030': '2024-05-17T20:30',
    'last friday before june 1': '2024-05-31', 'quarter start 17:00': '2024-04-01T17:00', 'all day friday': '2024-05-17', 'month-end': '2024-05-31', 'year-end': '2024-12-31',
    'end of today': '2024-05-15T23:59', 'fri 5': '2024-05-17T17:00', 'last full month': '2024-04-01',
    // Nobody knows how many weeks these are, and hours of several days are not one range.
    'next weeks': 'syntax', 'mon-fri 9-5': 'syntax', 'first week': 'syntax', '3 days in june': 'syntax', 'june 1, 2': 'syntax',
    // Around a day that is some time away.
    'monday a week ago': '2024-05-06', 'monday 2 weeks ago': '2024-04-29', '3 weeks ago on monday': '2024-04-22', 'monday in a month': '2024-06-17',
    'friday in 3 months': '2024-08-16', 'friday 3 months ago': '2024-02-16', 'friday in 2 weeks': '2024-05-31', '2 weeks from monday': '2024-06-03',
    'may 10 a year ago': '2023-05-10', '2 years ago in january': '2022-01-01', 'the 10th a month ago': '2024-04-10', 'jan in 2 years': '2026-01-01',
    '2 weekends ago': '2024-05-04', 'in 2 weekends': '2024-05-25', 'a weekend ago': '2024-05-11', 'first friday': '2024-06-07', 'third friday': '2024-05-17',
    'march 99999999 years ago': 'out_of_range', '99999999 weekends ago': 'out_of_range',
    // Minutes next to a time, and months otherwise.
    '5pm +30m': '2024-05-15T17:30', 'now-15m': '2024-05-15T09:45', '30m before 5pm': '2024-05-15T16:30', 'in 3m at 5pm': '2024-08-15T17:00', 'today+3m': '2024-08-15',
    '1h 30': '2024-05-15T11:30', '17h30': '2024-05-15T17:30', 'by 5': '2024-05-15T17:00', 'by 17': '2024-05-17', 'by midnight': '2024-05-16T00:00',
  },
  // "may 24" is a day, although months are written after days.
  'en-GB': { 'may 24': '2024-05-24', 'dec 25': '2024-12-25', '24 may': '2024-05-24', 'may 2025': '2025-05-01' },
  de: { 'Freitag 17 abends': '2024-05-17T18:00', 'Freitag 8 abends': '2024-05-17T20:00', '17 Uhr abends': '2024-05-15T17:00', 'KW. 22': '2024-05-27', 'in einer halben Stunde': '2024-05-15T10:30', 'die nächsten Wochen': 'syntax' },
  es: {
    'el 17 por la tarde': '2024-05-17T15:00', 'viernes 17 por la noche': '2024-05-17T20:00', '5 de la tarde': '2024-05-15T17:00', 'viernes 17 a las 20:15': '2024-05-17T20:15',
    '1.º de junio': '2024-06-01', '3.er trimestre': '2024-07-01', 'a finales de mes': '2024-05-31', 'a comienzos de junio': '2024-06-01',
  },
  fr: { 'le 17 au soir': '2024-05-17T18:00', 'vendredi 17 au soir': '2024-05-17T18:00', 'vendredi 7 à 14h': '2024-06-07T14:00', 'dans les 24h': '2024-05-16T10:00', "d'ici 2h": '2024-05-15T12:00', "d'ici 17h": '2024-05-15T17:00' },
  it: {
    'una settimana prima': '2024-05-08', 'alla fine del mese': '2024-05-31', 'h 14': '2024-05-15T14:00', 'entro le 24 ore': '2024-05-16T10:00', 'entro le 17': '2024-05-15T17:00',
    'entro le 17h': '2024-05-15T17:00', 'lunedì 20 ore 10': '2024-05-20T10:00', 'il 17 ore 15': '2024-05-17T15:00', '20 ore': '2024-05-15T20:00', 'il 17 sera': '2024-05-17T18:00',
  },
  nl: { "vrijdag 17 's avonds": '2024-05-17T18:00', 'aan het eind van de maand': '2024-05-31', gisterenavond: '2024-05-14T18:00', morgennamiddag: '2024-05-16T15:00', 'verleden week': '2024-05-06' },
  pt: {
    'no dia 17 à tarde': '2024-05-17T15:00', 'sexta 17 à noite': '2024-05-17T20:00', '17 de maio às dez': '2024-05-17T10:00', 'às 15 dia 17': '2024-05-17T15:00', '10 dez': '2024-12-10',
    '6.ª feira': '2024-05-17', '1.º de junho': '2024-06-01', 'às cinco menos um quarto': '2024-05-15T04:45', 'às cinco e um quarto': '2024-05-15T05:15',
  },
  tr: {
    "cuma günü 8'de": '2024-05-17T08:00', "20 Mayıs 15'te": '2024-05-20T15:00', "20 Mayıs'ta 10'da": '2024-05-20T10:00', "20 Mayıs'ta": '2024-05-20', "ayın 20'sinde": '2024-05-20',
    "cuma 9'dan 11'e": 'unexpected_range', 'yarın saat 9 ile 11 arasında': 'unexpected_range', "cuma günü saat 5'te": '2024-05-17T05:00', 'haftaya bugün': '2024-05-22', seneye: '2025-01-01', 'ay başı 17:00': '2024-05-01T17:00', 'bu akşama kadar': '2024-05-15T18:00',
  },
};

const RANGES: Cases = {
  en: {
    // A start and a length.
    'june 3 for 2 weeks': '2024-06-03/2024-06-16', 'for 2 weeks from june 3': '2024-06-03/2024-06-16', 'tomorrow 3pm for 1 hour': '2024-05-16T15:00/2024-05-16T16:00',
    '1 hour starting tomorrow 3pm': '2024-05-16T15:00/2024-05-16T16:00', 'now for 2 hours': '2024-05-15T10:00/2024-05-15T12:00',
    'tomorrow 11pm for 3 hours': '2024-05-16T23:00/2024-05-17T02:00', 'week beginning june 3': '2024-06-03/2024-06-09', 'for 3 days': '2024-05-15/2024-05-17',
    // The time at the end belongs to the last day.
    '3 to 7 june at noon': '2024-06-03/2024-06-07T12:00', '3rd to 7th june at 12': '2024-06-03/2024-06-07T12:00',
    '20 to 24 of this month at 6pm': '2024-05-20/2024-05-24T18:00', '9-5 june 3': '2024-06-03T09:00/2024-06-03T17:00',
    'may last 3 days': '2024-05-29/2024-05-31', 'may last week': '2024-05-25/2024-05-31', 'q1 and q2': '2024-01-01/2024-06-30',
    'month to date': '2024-05-01/2024-05-15', 'first week of the year': '2024-01-01/2024-01-07', 'monday to friday from 9 to 17': 'syntax',
    // Numbers after a single day are hours, wherever the day is.
    'last day of may 9-17': '2024-05-31T09:00/2024-05-31T17:00', 'first day of next month 9-17': '2024-06-01T09:00/2024-06-01T17:00',
    '9 to 5 in 3 days': '2024-05-18T09:00/2024-05-18T17:00', 'first monday in june 10-12': '2024-06-03T10:00/2024-06-03T12:00',
    'june 9-17': '2024-06-09/2024-06-17', 'next month 9-17': '2024-06-09/2024-06-17', 'saturday and 9-17': 'weekday_mismatch',
    // Far away hours of a two-digit year are none, and the day may stand on either side of a length.
    '10-12 june 20': '2024-06-20T10:00/2024-06-20T12:00', '2-4 may 20': '2024-05-20T14:00/2024-05-20T16:00', '10-12 june 24': '2024-06-10/2024-06-12',
    'mon-fri 2 weeks ago': '2024-04-29/2024-05-03', '2 weekends ago': '2024-05-04/2024-05-05', 'weekend and monday': '2024-05-18/2024-05-20',
    '9am for 30m': '2024-05-15T09:00/2024-05-15T09:30', 'tomorrow 9am for 45m': '2024-05-16T09:00/2024-05-16T09:45', '30m starting 9am': '2024-05-15T09:00/2024-05-15T09:30',
    'until 5': '2024-05-15T10:00/2024-05-15T17:00', 'until 17': '2024-05-15/2024-05-17', 'by midnight': '2024-05-15T10:00/2024-05-16T00:00',
  },
  // Dates are written "05-09" there, and hours "9-5".
  'en-CA': { 'fri 9-5': '2024-05-17T09:00/2024-05-17T17:00' },
  'en-GB': { 'between may 20 and may 24': '2024-05-20/2024-05-24', 'june 24-28': '2024-06-24/2024-06-28' },
  de: {
    'von 9 bis 11 Uhr in einer Woche': '2024-05-22T09:00/2024-05-22T11:00', 'vom 3 bis 7 Juni um 12 Uhr': '2024-06-03/2024-06-07T12:00', 'ab dem 1. Juni bis zum 15. Juni': '2024-06-01/2024-06-15',
    'Mai letzte zwei Wochen': '2024-05-18/2024-05-31',
  },
  es: {
    'viernes 7 a las 14': '2024-06-07T14:00/2024-06-07T14:00', 'viernes 9 a 17': '2024-05-17T09:00/2024-05-17T17:00', 'primera semana de mar': '2025-03-01/2025-03-07',
    'del 3 al 7 de junio a las 12': '2024-06-03/2024-06-07T12:00', 'del 20 al 24 de mayo de 2025 a las 18': '2025-05-20/2025-05-24T18:00',
    'del 3 al 7 del próximo mes a las 12': '2024-06-03/2024-06-07T12:00', 'viernes de las 9 a las 17': '2024-05-17T09:00/2024-05-17T17:00',
    'la primera mitad del año': '2024-01-01/2024-06-30', 'de hoy a finales de mes': '2024-05-15/2024-05-31',
    'primer día del próximo mes 9-17': '2024-06-01T09:00/2024-06-01T17:00', 'del 20 al 24 de este mes a las 18': '2024-05-20/2024-05-24T18:00',
    'mayo últimos 3 días': '2024-05-29/2024-05-31', 'del 20 de mayo a finales de junio': '2024-05-20/2024-06-30', 'de lunes a viernes de 9 a 17': 'syntax',
  },
  fr: {
    'vendredi 7 à 14h': '2024-06-07T14:00/2024-06-07T14:00', 'vendredi 17 à 20h15': '2024-05-17T20:15/2024-05-17T20:15', 'vendredi 9 à 11': '2024-05-17T09:00/2024-05-17T11:00',
    'vendredi 22 à 2': '2024-05-17T22:00/2024-05-18T02:00', 'sept-oct': '2024-09-01/2024-10-31', 'du 3 au 7 juin à 12h': '2024-06-03/2024-06-07T12:00', 'dans les 24h': '2024-05-15T10:00/2024-05-16T10:00',
    "d'ici 24h": '2024-05-15T10:00/2024-05-16T10:00', "d'ici 17h": '2024-05-15T10:00/2024-05-15T17:00', 'au cours des 7 derniers jours': '2024-05-09/2024-05-15',
  },
  it: {
    'venerdì 17 alle 20:15': '2024-05-17T20:15/2024-05-17T20:15', 'venerdì 17 ore 14-16': '2024-05-17T14:00/2024-05-17T16:00', 'dal 3 al 7 giugno alle 12': '2024-06-03/2024-06-07T12:00', "la prima metà dell'anno": '2024-01-01/2024-06-30',
    'entro le 24 ore': '2024-05-15T10:00/2024-05-16T10:00', 'entro le 17h': '2024-05-15T10:00/2024-05-15T17:00',
  },
  nl: { 'van 3 tot 7 juni om 12 uur': '2024-06-03/2024-06-07T12:00' },
  pt: {
    'hoje à tarde às 3': '2024-05-15T15:00/2024-05-15T15:00', '20 de maio das nove às dez': '2024-05-20T09:00/2024-05-20T10:00',
    'das nove às dez no dia 17': '2024-05-17T09:00/2024-05-17T10:00', 'das 9 às 11 dia 17': '2024-05-17T09:00/2024-05-17T11:00', 'dez-jan': '2024-12-01/2025-01-31',
    'sexta 17 às 20h15': '2024-05-17T20:15/2024-05-17T20:15', 'de 3 a 7 de junho de 2025 às 12h': '2025-06-03/2025-06-07T12:00', 'de segunda a sexta das 9 às 17': 'syntax' },
  tr: {
    "17 Mayıs'ta 14'ten 16'ya kadar": '2024-05-17T14:00/2024-05-17T16:00', "saat 9'dan 17'ye kadar": '2024-05-15T09:00/2024-05-15T17:00',
    'cuma günü 9-17 arası': '2024-05-17T09:00/2024-05-17T17:00', 'ayın son 3 günü': '2024-05-29/2024-05-31', 'yılın son 2 ayı': '2024-11-01/2024-12-31',
    'haziran başından temmuz sonuna kadar': '2024-06-01/2024-07-31', 'yılın başından beri': '2024-01-01/2024-05-15',
    'yılın son çeyreği': '2024-10-01/2024-12-31', 'yılın ilk üç ayı': '2024-01-01/2024-03-31', 'önümüzdeki 3 gün içinde': '2024-05-15/2024-05-17',
  },
};

/** Dates and lengths that depend on each other, halves of years, and noon with an hour. */
const PLANS: Cases = {
  en: {
    'a year from june 1': '2025-06-01', '52 weeks from june 3': '2025-06-02', '6 months from december 1': '2025-06-01', '3 weeks after may 1': '2024-05-22',
    '90 days from april 1': '2024-06-30', 'july 4th weekend': '2024-07-06', 'july 4 weekend': '2024-07-06', '4th of july weekend': '2024-07-06',
    'july 4th weekend 2023': '2023-07-01', 'weekend of dec 25 2023': '2023-12-23', 'weekend of may 22': '2024-05-25', 'weekend of may 26': '2024-05-25',
    'may 3rd weekend': '2024-05-18', 'first weekend of june': '2024-06-01', '2 weeks before june 5': '2024-05-22', '24q1': '2024-01-01', 'cob': '2024-05-15T17:00',
    'close of business friday': '2024-05-17T17:00', 'the following week': '2024-05-19', 'following monday': '2024-05-20',
    'june 1st at 11': '2024-06-01T11:00',
  },
  de: {
    'morgen mittag 1': '2024-05-16T13:00', 'morgen mittag um 12:30': '2024-05-16T12:30', 'morgen Mittag um halb eins': '2024-05-16T12:30',
    'Montag Mittag 13 Uhr': '2024-05-20T13:00', 'heute mittag': '2024-05-15T12:00',
  },
  es: {
    'mañana mediodía 1': '2024-05-16T13:00', 'la semana que entra': '2024-05-20', 'mañana cinco y media': '2024-05-16T05:30',
  },
  it: {
    '22 sett': '2024-09-22', 'sett 22': '2024-05-27',
  },
  fr: {
    'demain midi 1': '2024-05-16T13:00',
  },
  tr: {
    'öğlen 1': '2024-05-15T13:00', "yarın öğlen 1'de": '2024-05-16T13:00', 'öğlen 3 haziran': '2024-06-03T12:00', '1 hazirandan önceki cuma': '2024-05-31',
    '1 hazirandan sonraki pazartesi': '2024-06-03', 'cumadan önceki gün': '2024-05-16', 'mayıstan önceki ay': '2024-04-01', '1 hazirandan 2 gün önce': '2024-05-30',
    "20'sinden sonraki cuma": '2024-05-24', 'beş buçuk': '2024-05-15T05:30',
  },
};

const PERIODS: Cases = {
  en: {
    'end of may to today': '2023-05-31/2024-05-15', 'end of may to tomorrow': 'reversed_range', 'end of april to today': '2024-04-30/2024-05-15',
    'Mon, May 20 – today': 'reversed_range', 'july 1 for a year': '2024-07-01/2025-06-30', 'starting tomorrow for 2 weeks': '2024-05-16/2024-05-29',
    'from june 3 for 2 weeks': '2024-06-03/2024-06-16', 'the 2 weeks before june 5': '2024-05-22/2024-06-04', 'the 3 days after june 5': '2024-06-06/2024-06-08',
    'the 2 weeks before june': '2024-05-18/2024-05-31', 'july 4th weekend': '2024-07-06/2024-07-07', 'weekend in 2 weeks': '2024-06-01/2024-06-02',
    '1st to 3rd quarter': '2024-01-01/2024-09-30', 'may 17, 2-4pm': '2024-05-17T14:00/2024-05-17T16:00', 'june 3, 9-17': '2024-06-03T09:00/2024-06-03T17:00',
    'until 9': '2024-05-15T10:00/2024-05-15T21:00', 'through friday': '2024-05-15/2024-05-17', 'monday through friday': '2024-05-20/2024-05-24',
    'h1 2024': '2024-01-01/2024-06-30', '2024 h2': '2024-07-01/2024-12-31',
    // Hours before their day.
    '9-5 on july 5': '2024-07-05T09:00/2024-07-05T17:00', 'from 9 to 5 on july 5': '2024-07-05T09:00/2024-07-05T17:00', '9-5 june 5th': '2024-06-05T09:00/2024-06-05T17:00',
    '12-1 friday, july 5': '2024-07-05T12:00/2024-07-05T13:00', '11-1 on june 1st': '2024-06-01T11:00/2024-06-01T13:00', '9am - 5pm in 3 days': '2024-05-18T09:00/2024-05-18T17:00',
    '8pm to midnight tomorrow': '2024-05-16T20:00/2024-05-17T00:00', '20:00-24:00 tomorrow': '2024-05-16T20:00/2024-05-17T00:00',
    '10pm - 2am friday night': '2024-05-17T22:00/2024-05-18T02:00', '10pm - 2am today': '2024-05-15T22:00/2024-05-16T02:00',
    '2-4 in the afternoon': '2024-05-15T14:00/2024-05-15T16:00', '8-10 at night': '2024-05-15T20:00/2024-05-15T22:00',
    'noon to noon': '2024-05-15T12:00/2024-05-16T12:00', 'fri 5pm to 5pm': '2024-05-17T17:00/2024-05-18T17:00',
    'Sun, Oct 1 – Tue, Oct 31, 1724': '1724-10-01/1724-10-31', 'fri, may 17 – sat, may 18, 1730': '2024-05-17/2024-05-18T17:30',
    // "Following" counts from the start, and "next" from today.
    'june 3 to the following friday': '2024-06-03/2024-06-07', 'may 20 to the following week': '2024-05-20/2024-06-01',
    'june 3 to next friday': 'reversed_range', 'june 1 to tomorrow': 'reversed_range', '20 to next friday': '2024-05-20/2024-05-24',
    'this monday to this friday': '2024-05-13/2024-05-17', 'dec 20 to next friday': '2023-12-20/2024-05-24',
  },
  de: {
    'Ende Mai bis heute': '2023-05-31/2024-05-15', 'Monatsende bis heute': 'reversed_range', '22.-24. KW': '2024-05-27/2024-06-16', '22. bis 24. KW': '2024-05-27/2024-06-16',
    '1.-3. Quartal 2024': '2024-01-01/2024-09-30', '1. und 2. Quartal': '2024-01-01/2024-06-30', '1.-3. Mai': '2025-05-01/2025-05-03', '2. Hj. 2024': '2024-07-01/2024-12-31',
  },
  es: {
    '1S24': '2024-01-01/2024-06-30', 'mañana a viernes': '2024-05-16/2024-05-17', '2 a 4 de la tarde': '2024-05-15T14:00/2024-05-15T16:00',
    'lo que va de año': '2024-01-01/2024-05-15', '9 a 5 el 5 de julio': '2024-07-05T09:00/2024-07-05T17:00',
    'del 3 de junio al viernes siguiente': '2024-06-03/2024-06-07',
    // "Desde" is "since" for what has begun, and nothing yet for what has not.
    'desde el lunes': '2024-05-13/2024-05-15', 'desde marzo': '2024-03-01/2024-05-15', 'desde el viernes': 'syntax', 'desde el 1 de junio': 'syntax',
    'desde el 1 de junio hasta el 5': '2024-06-01/2024-06-05', 's1': '2024-01-01/2024-06-30', 's2': '2024-07-01/2024-12-31',
  },
  fr: {
    'du 1er au 3e trimestre': '2024-01-01/2024-09-30', 'fin mai à demain': 'reversed_range',
    '3 juin au vendredi suivant': '2024-06-03/2024-06-07', '9-17 le 5 juillet': '2024-07-05T09:00/2024-07-05T17:00', '20h à minuit demain': '2024-05-16T20:00/2024-05-17T00:00',
  },
  it: {
    'dal primo al terzo trimestre': '2024-01-01/2024-09-30', 'dal venerdì alla domenica': '2024-05-17/2024-05-19',
    'da lunedì': '2024-05-13/2024-05-15', 'da 3 giorni': '2024-05-12/2024-05-15', 'da venerdì': 'syntax', 'dal 1 giugno': 'syntax', 'dalle 9': '2024-05-15T09:00/2024-05-15T10:00', 's2': '2024-07-01/2024-12-31',
  },
  nl: {
    'morgen 15 uur voor 1 uur': '2024-05-16T15:00/2024-05-16T16:00', 'maandag voor 3 dagen': '2024-05-20/2024-05-22',
  },
  pt: {
    '1S24': '2024-01-01/2024-06-30', '2S2024': '2024-07-01/2024-12-31', '1T24': '2024-01-01/2024-03-31', '1º ao 3º trimestre de 2024': '2024-01-01/2024-09-30',
  },
  tr: {
    '22.-24. hafta': '2024-05-27/2024-06-16', 'mayıs sonu - bugün': '2023-05-31/2024-05-15', "ayın 20'sinden 24'üne kadar": '2024-05-20/2024-05-24',
    "haziranın 3'ünden 7'sine kadar": '2024-06-03/2024-06-07', "15'inden 20'sine": '2024-05-15/2024-05-20',
    '9 ile 5 arası': '2024-05-15T09:00/2024-05-15T17:00', '9 ile 17 arası': '2024-05-09/2024-05-17',
  },
};

/** A weekday next to something that counts days, and hours that pass next to a day. */
const COUNTED: Cases = {
  en: {
    'friday in 8 days': '2024-05-24', 'friday in 10 days': '2024-05-24', 'monday in 2 weeks': '2024-06-03', 'monday 2 weeks ago': '2024-04-29',
    'wednesday in 2 days': '2024-05-22', 'tomorrow, thursday': '2024-05-16', 'tomorrow, friday': 'weekday_mismatch', 'today in 2 hours': '2024-05-15T12:00',
    'tomorrow in 2 hours': 'syntax', '2 hours tomorrow': 'syntax', '2 hours': '2024-05-15T12:00', '12 Wed, June 5': '2024-06-05T12:00',
    '10 minutes to 5': '2024-05-15T16:50', '10 minutes past 5': '2024-05-15T17:10', 'tomorrow at 5 min to 9': '2024-05-16T08:55',
    'quarter to noon': '2024-05-15T11:45', 'ten minutes to midnight': '2024-05-15T23:50', 'five past midnight': '2024-05-15T00:05', '10 minutes ten past': 'syntax',
  },
  de: {
    'Freitag in 8 Tagen': '2024-05-24', 'Montag in 14 Tagen': '2024-06-03', 'morgen, Donnerstag': '2024-05-16', 'morgen Freitag': 'weekday_mismatch',
    'morgen 9 9:00': 'syntax', 'heute Morgen': '2024-05-15T09:00', 'am Morgen': '2024-05-15T09:00', 'am Morgen des 3. Juni': '2024-06-03T09:00',
  },
  es: { 'viernes en 15 días': '2024-05-31', '1 hora y media': '2024-05-15T11:30', 'en 1 hora y media': '2024-05-15T11:30', 'ahora mismo': '2024-05-15T10:00' },
  fr: { 'vendredi en huit': '2024-05-24', 'vendredi dans 15 jours': '2024-05-31', 'dans une demi heure': '2024-05-15T10:30' },
  it: { 'venerdì tra 15 giorni': '2024-05-31', '2 ore domani': 'syntax', '3 ore fa': '2024-05-15T07:00' },
  nl: { 'morgen half 9': '2024-05-16T08:30', 'halverwege juni': '2024-06-15', '3 uur geleden': '2024-05-15T07:00' },
  pt: { 'sexta em 15 dias': '2024-05-31' },
  tr: { 'öbür gün': '2024-05-17', '2 saat yarın': 'syntax', 'cumadan 3 gün önce': '2024-05-14' },
};

/** Halves of years without a number, weekdays and hours next to one of two dates, and what lies between two moments ago. */
const STRETCHES: Cases = {
  en: {
    'last half year': '2023-07-01/2023-12-31', 'this half year': '2024-01-01/2024-06-30', 'next half year': '2024-07-01/2024-12-31',
    '30 days ago to 7 days ago': '2024-04-15/2024-05-08', 'last hour': '2024-05-15T09:00/2024-05-15T10:00', 'next 3 hours': '2024-05-15T10:00/2024-05-15T13:00',
    'June 3 - Fri June 7': '2024-06-03/2024-06-07', 'May 13 - Fri May 17': '2024-05-13/2024-05-17', 'Fri 5 - Sun 7 July': '2024-07-05/2024-07-07', 'Mon 13 - Fri 17': '2024-05-13/2024-05-17',
    '2-3pm June 3': '2024-06-03T14:00/2024-06-03T15:00', '9:30-12 Wed June 5': '2024-06-05T09:30/2024-06-05T12:00',
    'between 2 and 3pm June 3': '2024-06-03T14:00/2024-06-03T15:00', 'between 9 and 10 May 20': '2024-05-20T09:00/2024-05-20T10:00',
    // Nobody writes a year with one digit.
    '14-16 june 3': '2024-06-03T14:00/2024-06-03T16:00', '14-16 june 24': '2024-06-14/2024-06-16',
  },
  de: { 'letztes Halbjahr': '2023-07-01/2023-12-31', 'nächstes Halbjahr': '2024-07-01/2024-12-31', 'vor 30 Tagen bis vor 7 Tagen': '2024-04-15/2024-05-08', 'die letzten beiden Wochen': '2024-05-02/2024-05-15' },
  es: {
    'semestre pasado': '2023-07-01/2023-12-31', 'próximo semestre': '2024-07-01/2024-12-31',
    '30 días atrás a 7 días atrás': '2024-04-15/2024-05-08', 'hace 30 días a hace 7 días': '2024-04-15/2024-05-08',
  },
  fr: { 'semestre dernier': '2023-07-01/2023-12-31', 'il y a 30 jours à il y a 7 jours': '2024-04-15/2024-05-08' },
  it: { 'semestre scorso': '2023-07-01/2023-12-31', '30 giorni fa a 7 giorni fa': '2024-04-15/2024-05-08' },
  nl: { 'vorig halfjaar': '2023-07-01/2023-12-31' },
  pt: { 'semestre passado': '2023-07-01/2023-12-31', '30 dias atrás a 7 dias atrás': '2024-04-15/2024-05-08' },
  tr: { 'geçen yarıyıl': '2023-07-01/2023-12-31', 'öbür hafta': '2024-05-27/2024-06-02', 'öbür ay': '2024-07-01/2024-07-31' },
};

const rows = (cases: Cases) => Object.entries(cases).flatMap(([locale, list]) => Object.entries(list).map(([input, expected]) => [locale, input, expected] as const));

describe('the language of invitations', () => {
  it.each([...rows(DATES), ...rows(PLANS), ...rows(COUNTED)])('has dates in %s: "%s"', (locale, input, expected) => {
    expect(read(engine({ locale }), input)).toBe(expected);
  });

  it.each([...rows(RANGES), ...rows(PERIODS), ...rows(STRETCHES)])('has ranges in %s: "%s"', (locale, input, expected) => {
    expect(readRange(engine({ locale }), input)).toBe(expected);
  });

  it('ends a period of months at the limit', () => {
    expect(readRange(engine({ max: 'today' }), 'jan - may')).toBe('2024-01-01/2024-05-15');
  });

  it('can count a single unit back', () => {
    const cs = defineLocale({ tag: 'cs', units: { week: ['týden', 'týdnem'] }, words: { ago: ['před'], in: ['za'] } });
    expect([read(engine({ locale: cs }), 'před týdnem'), read(engine({ locale: cs }), 'za týden')]).toEqual(['2024-05-08', '2024-05-22']);
  });
});
