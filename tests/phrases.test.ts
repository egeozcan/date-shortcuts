import { describe, expect, it } from 'vitest';
import { engine, read, readRange } from './helpers';

/** What people type, in the words of eight languages. "Now" is Wednesday, May 15, 2024, 10:00. */
const DATES: Record<string, Record<string, string>> = {
  en: {
    // Parts of the day with an hour.
    'tonight at 9': '2024-05-15T21:00', 'tonight 8pm': '2024-05-15T20:00', '8 tonight': '2024-05-15T20:00',
    'tomorrow morning at 9': '2024-05-16T09:00', 'friday morning 8:30': '2024-05-17T08:30',
    'this evening at 7': '2024-05-15T19:00', '8 in the evening': '2024-05-15T20:00', '9 in the morning': '2024-05-15T09:00',
    'eight in the evening': '2024-05-15T20:00', '2 at night': '2024-05-15T02:00', 'friday night 9pm': '2024-05-17T21:00',
    'tonight at 9am': 'syntax', 'tonight at 2': 'syntax', 'tomorrow morning': '2024-05-16T09:00', 'tonight eod': 'syntax',
    '5pm eod': 'syntax', '5pm sod': 'syntax', 'may 17 evening': '2024-05-17T18:00',
    // Clock phrases.
    'half past 5': '2024-05-15T17:30', 'quarter past 5': '2024-05-15T17:15', 'quarter to 5': '2024-05-15T16:45',
    'tomorrow at half past nine': '2024-05-16T09:30', 'quarter to 1': '2024-05-15T12:45', 'half past 5 am': '2024-05-15T05:30',
    "5 o'clock": '2024-05-15T17:00', "friday 5 o'clock": '2024-05-17T17:00', "5 o'clock pm": '2024-05-15T17:00',
    "at 9 o'clock": '2024-05-15T09:00',
    // Years.
    '17 may 24': '2024-05-17', 'may 17 24': '2024-05-17', 'may 17, 24': '2024-05-17', '17 may 25': '2025-05-17',
    '17 may 23': '2023-05-17', '25 dec 26': '2026-12-25', "may '25": '2025-05-01', "17 may '25": '2025-05-17',
    '17 may 9': '2024-05-17T09:00', 'may 17 at 10': '2024-05-17T10:00', 'may 17 1730': '2024-05-17T17:30',
    '2025 q3': '2025-07-01', '2024 q1': '2024-01-01', '2025 week 12': '2025-03-17', '2025 w1': '2024-12-30',
    '2025-Q3': '2025-07-01', '2024-w5': '2024-01-29', 'q3-2025': '2025-07-01', 'Q3/2025': '2025-07-01', 'w1/2025': '2024-12-30',
    '2024-5': '2024-05-01',
    // Which one of something that comes once a year.
    'next june 5': '2024-06-05', 'last may 5': '2024-05-05', 'last march 15': '2024-03-15', 'next jan 1': '2025-01-01',
    'last december 25': '2023-12-25', 'next june 5th': '2024-06-05', 'this may 5': '2024-05-05', 'next may 20': '2024-05-20',
    'last q4': '2023-10-01', 'next q1': '2025-01-01', 'this q1': '2024-01-01', 'next w5': '2025-01-27', 'last w50': '2023-12-11',
    q1: '2025-01-01', q2: '2024-04-01', w20: '2024-05-13', w5: '2025-01-27',
    // A day that is named twice.
    'this friday, may 17': '2024-05-17', 'next friday may 24': '2024-05-24', 'next friday, may 24, 2024': '2024-05-24',
    'last friday, may 10': '2024-05-10', 'last monday may 13': '2024-05-13', 'tomorrow, may 16': '2024-05-16',
    'next friday the 24th': '2024-05-24', 'last friday may 11': 'weekday_mismatch', 'tomorrow, may 17': 'weekday_mismatch',
    'last friday of may': '2024-05-31', 'wed, may 17': 'weekday_mismatch', 'mon may 13': '2024-05-13',
    // A number next to a weekday.
    'fri 17': '2024-05-17', 'fri 13': '2024-09-13', 'wed 22': '2024-05-22', 'fri 9': '2024-05-17T09:00', 'fri 5': '2024-05-17T17:00',
    // Numbers that say too little.
    'next week 5': 'syntax', '2024 5': 'syntax', '17 2024': 'syntax', '5 17': 'syntax', 'may 17 and 18': 'syntax', 'month 5': 'syntax',
    'last quarter 2024 5': 'syntax', '1.5 days': 'invalid_date', '1.5 years': '2025-11-15', '2.5y': '2026-11-15',
    // Joined with hyphens.
    '17-May-2024': '2024-05-17', '17-may-24': '2024-05-17', 'may-17-2024': '2024-05-17', '2024-may-17': '2024-05-17',
    'may-17': '2024-05-17', '17-may': '2024-05-17', 'may 13-17': 'unexpected_range', '13-17': 'unexpected_range', 'mon-fri': 'unexpected_range',
    // And the rest.
    'day after friday': '2024-05-18', 'day before friday': '2024-05-16', 'week from now': '2024-05-22', 'week after friday': '2024-05-24',
    'first of the year': '2024-01-01', 'first of next year': '2025-01-01', 'day 20': '2024-05-20', 'previous day': '2024-05-14',
    'last day': '2024-05-31', 'coming friday': '2024-05-17', 'coming week': '2024-05-19', 'mid june': '2024-06-15', 'mid-june': '2024-06-15',
    'middle of next month': '2024-06-15', 'half an hour ago': '2024-05-15T09:30', 'in half an hour': '2024-05-15T10:30',
    'at 5.10': '2024-05-15T17:10', 'friday at 5.10': '2024-05-17T17:10', 'dec 25,5pm': '2024-12-25T17:00', '24:00': '2024-05-16T00:00',
    'tomorrow 25:00': 'invalid_time', '15 next month': '2024-06-15', '.': 'syntax', 'day after tomorrow': '2024-05-17',
    '1 year and 2 months': '2025-07-15', '5/17-3d': '2024-05-14',
  },
  'en-GB': {
    '3 mar 25': '2025-03-03', 'wed 22': '2024-05-22', 'sat 1': '2024-06-01', 'fri 17': '2024-05-17', 'fri 13': '2024-05-17T13:00',
    'mon 9': '2024-05-20T09:00', 'at 5.10': '2024-05-15T05:10', 'half past 5': '2024-05-15T05:30', '1.5 years': '2025-11-15',
    'tonight at 8': '2024-05-15T20:00',
  },
  de: {
    'heute Abend um 20 Uhr': '2024-05-15T20:00', 'heute Abend 20h': '2024-05-15T20:00', 'heute Abend um 8': '2024-05-15T20:00',
    'morgen früh um 8': '2024-05-16T08:00', '8 Uhr abends': '2024-05-15T20:00', 'abends 8': '2024-05-15T20:00',
    'Freitagabend': '2024-05-17T18:00', 'Freitagabend um 8': '2024-05-17T20:00', '2 Uhr nachts': '2024-05-15T02:00',
    'halb 8': '2024-05-15T07:30', 'halb 8 Uhr': '2024-05-15T07:30', 'viertel nach 5': '2024-05-15T05:15', 'halb eins': '2024-05-15T12:30',
    '17. Mai 24': '2024-05-17', '17. mai 24': '2024-05-17', 'Mi 22': '2024-05-22', 'um 5.10': '2024-05-15T05:10', '2025 KW 12': '2025-03-17',
    'kommenden Freitag': '2024-05-17', 'nächsten Freitag': '2024-05-24', 'kommende Woche': '2024-05-20', 'kommenden Monat': '2024-06-01',
    'Mitte Juni': '2024-06-15', 'in einer halben Stunde': '2024-05-15T10:30', 'ab Montag': 'syntax', '2.5 Jahre': '2026-11-15',
    'Tag nach Freitag': '2024-05-18', '24 Uhr': '2024-05-16T00:00',
  },
  fr: {
    'ce soir à 20h': '2024-05-15T20:00', 'demain matin à 10h': '2024-05-16T10:00', 'demain à 9h du matin': '2024-05-16T09:00',
    '8h du matin': '2024-05-15T08:00', 'vendredi soir 20h30': '2024-05-17T20:30', '17 mai 24': '2024-05-17', 'mercredi 22': '2024-05-22',
    'vendredi 17': '2024-05-17', '14h-16h': 'unexpected_range', '17 à 20 mai': 'unexpected_range', '9h et demie': '2024-05-15T09:30',
    'mi-juin': '2024-06-15', '15 mars dernier': '2024-03-15', '5 juin prochain': '2024-06-05', 'dans une demi-heure': '2024-05-15T10:30',
    '+1a': '2025-05-15', '2 ans': '2026-05-15', 'dans quinze jours': '2024-05-30',
  },
  es: {
    'miércoles 22': '2024-05-22', '17 de mayo de 24': '2024-05-17', '5 de la tarde': '2024-05-15T17:00',
    'mañana a las 5 de la tarde': '2024-05-16T17:00', 'esta noche a las 9': '2024-05-15T21:00', 'a las 5 y cuarto': '2024-05-15T05:15',
    'a las 5 y media': '2024-05-15T05:30', 'a las 5 y media de la tarde': '2024-05-15T17:30', '17 a 20 de mayo': 'unexpected_range',
    '9 a 17': 'unexpected_range', '1 a 5 de junio': 'unexpected_range', 'el día 20': '2024-05-20', 'mañana en la tarde': '2024-05-16T15:00',
    'hoy en la noche': '2024-05-15T20:00', 'en media hora': '2024-05-15T10:30', '2a': '2026-05-15', 'mediados de junio': '2024-06-15',
    'mañana por la mañana': '2024-05-16T09:00',
  },
  it: {
    'mercoledì 22': '2024-05-22', 'sabato 18 ore 21': '2024-05-18T21:00', 'venerdì 17 ore 10': '2024-05-17T10:00',
    'sabato 18 alle 21': '2024-05-18T21:00', '18 ore': '2024-05-16T04:00', 'stasera alle 8': '2024-05-15T20:00',
    'domani alle 9 del mattino': '2024-05-16T09:00', '5 del pomeriggio': '2024-05-15T17:00', 'tra 2 sett': '2024-05-29',
    '15 sett': '2024-09-15', 'metà giugno': '2024-06-15', '17 a 20 maggio': 'unexpected_range', 'alle 5 e mezza': '2024-05-15T05:30',
  },
  nl: {
    'vanavond om 8 uur': '2024-05-15T20:00', 'vanavond 20 uur': '2024-05-15T20:00', 'vanavond 20:00': '2024-05-15T20:00',
    "9 uur 's ochtends": '2024-05-15T09:00', 'komende maandag': '2024-05-20', 'komende dinsdag': '2024-05-21', 'komende week': '2024-05-20',
    'komende maand': '2024-06-01', 'aanstaande vrijdag': '2024-05-17', 'woensdag 22': '2024-05-22', '17 mei 24': '2024-05-17',
    'half 9': '2024-05-15T08:30', 'half juni': '2024-06-15', zaterdagavond: '2024-05-18T18:00', gisteravond: '2024-05-14T18:00',
    vanmorgen: '2024-05-15T09:00', 'over een half uur': '2024-05-15T10:30',
  },
  pt: {
    'hoje à noite às 20h': '2024-05-15T20:00', 'amanhã às 9h da manhã': '2024-05-16T09:00', 'quarta 22': '2024-05-22',
    '5 da tarde': '2024-05-15T17:00', '17 a 20 de maio': 'unexpected_range', '14h - 16h': 'unexpected_range', 'dia 20': '2024-05-20',
    'final de semana': '2024-05-18', 'às 5 e meia': '2024-05-15T05:30', 'meados de junho': '2024-06-15',
  },
  tr: {
    'akşam 8': '2024-05-15T20:00', 'cuma sabah 10': '2024-05-17T10:00', 'bu akşam 8': '2024-05-15T20:00', 'yarın akşam 20:00': '2024-05-16T20:00',
    'çarşamba 22': '2024-05-22', 'önümüzdeki cuma': '2024-05-17', "saat 9'da": '2024-05-15T09:00', "yarın 17:30'da": '2024-05-16T17:30',
    "17 Mayıs'ta": '2024-05-17', haftaya: '2024-05-20', 'haftaya cuma': '2024-05-24', 'ayın son cuması': '2024-05-31', 'ertesi gün': '2024-05-16',
    'haziran ortası': '2024-06-15',
  },
  'en-CA': { '3/5': '2025-03-05', '3/5/2024': '2024-03-05', '3/5/24': '2024-03-05', '12/25/2024': '2024-12-25', '2024-12-25': '2024-12-25' },
  'fr-CA': { '25/12': '2024-12-25', '25/12/2024': '2024-12-25', '2024-12-25': '2024-12-25' },
  'en-ZA': { '25/12': '2024-12-25', '25/12/2024': '2024-12-25', '2024/12/25': '2024-12-25' },
};

const RANGES: Record<string, Record<string, string>> = {
  en: {
    // Dashes without spaces.
    'may 13-17': '2024-05-13/2024-05-17', 'may 13-17, 2024': '2024-05-13/2024-05-17', 'june 10-14': '2024-06-10/2024-06-14',
    '13-17 may': '2024-05-13/2024-05-17', '13-17': '2024-05-13/2024-05-17', '2-4pm': '2024-05-15T14:00/2024-05-15T16:00',
    '9-5pm': '2024-05-15T09:00/2024-05-15T17:00', '10-11am': '2024-05-15T10:00/2024-05-15T11:00', 'tomorrow 9-5': '2024-05-16T09:00/2024-05-16T17:00',
    '9-10:30': '2024-05-15T09:00/2024-05-15T10:30', '9-5:30pm': '2024-05-15T09:00/2024-05-15T17:30', 'mon-fri': '2024-05-20/2024-05-24',
    'may-july': '2024-05-01/2024-07-31', '1-mar - 5-mar': '2025-03-01/2025-03-05', '17-may': '2024-05-17/2024-05-17',
    '2025-Q3': '2025-07-01/2025-09-30', '2024-w5': '2024-01-29/2024-02-04', 'q3-2025': '2025-07-01/2025-09-30', 'q1-q2': '2024-01-01/2024-06-30',
    // The day belongs to one half or to both.
    '5pm - tomorrow 9am': '2024-05-15T17:00/2024-05-16T09:00', '5pm to 9am tomorrow': '2024-05-15T17:00/2024-05-16T09:00',
    'noon - tomorrow noon': '2024-05-15T12:00/2024-05-16T12:00', '9am - fri 5pm': '2024-05-15T09:00/2024-05-17T17:00',
    '9 - 5pm tomorrow': '2024-05-16T09:00/2024-05-16T17:00', '10pm - 2am friday': '2024-05-16T22:00/2024-05-17T02:00',
    'friday 10pm - 2am': '2024-05-17T22:00/2024-05-18T02:00', 'tomorrow 5pm - friday': '2024-05-16T17:00/2024-05-17',
    // From today, not from the start.
    '5/1 to 2 days ago': '2024-05-01/2024-05-13', 'jan 1 to 2 weeks ago': '2024-01-01/2024-05-01', '30 days ago to 7 days ago': '2024-04-15/2024-05-08',
    '-30d..-7d': '2024-04-15/2024-05-08', 'in 2 days to in 5 days': '2024-05-17/2024-05-20', 'yesterday to in 2 days': '2024-05-14/2024-05-17',
    '2 hours ago to in 2 hours': '2024-05-15T08:00/2024-05-15T12:00', 'jun 1 to 2 weeks': '2024-06-01/2024-06-15',
    // Quarters and weeks.
    '2024 q1 - 2024 q2': '2024-01-01/2024-06-30', 'q4 - q1': '2024-10-01/2025-03-31', 'q1 - q2 2023': '2023-01-01/2023-06-30',
    'w50 - w2': '2024-12-09/2025-01-12', 'since q1': '2024-01-01/2024-05-15', 'week 20 - 22': '2024-05-13/2024-06-02', 'last q4': '2023-10-01/2023-12-31',
    // Hours.
    '12:30 - 1:30': '2024-05-15T12:30/2024-05-15T13:30', 'tomorrow 12 - 1': '2024-05-16T12:00/2024-05-16T13:00', '9am - 12': '2024-05-15T09:00/2024-05-15T12:00',
    '12 - 3am': '2024-05-15T00:00/2024-05-15T03:00', '10pm - 12': '2024-05-15T22:00/2024-05-16T00:00', '11 - 12:30pm': '2024-05-15T11:00/2024-05-15T12:30',
    'fri 9-5': '2024-05-17T09:00/2024-05-17T17:00', 'fri 5-17': '2024-05-17/2024-05-17', 'fri 5/17': '2024-05-17/2024-05-17',
    'friday 9 to 5': '2024-05-17T09:00/2024-05-17T17:00', 'friday 2 - 4': '2024-05-17T14:00/2024-05-17T16:00', 'mon 9 - fri 5': '2024-05-20T09:00/2024-05-24T17:00',
    'friday 9 - 5pm': '2024-05-17T09:00/2024-05-17T17:00', 'friday 2 to 4pm': '2024-05-17T14:00/2024-05-17T16:00', '9 to 5 on friday': '2024-05-17T09:00/2024-05-17T17:00',
    '9 to 5': '2024-05-15T09:00/2024-05-15T17:00', 'june 5 10 - 12': '2024-06-05T10:00/2024-06-05T12:00', 'fri 17 - mon 20': '2024-05-17/2024-05-20',
    'tomorrow from 9am to 5pm': '2024-05-16T09:00/2024-05-16T17:00', 'friday from 9 to 5': '2024-05-17T09:00/2024-05-17T17:00',
    'tomorrow between 9 and 5': '2024-05-16T09:00/2024-05-16T17:00', 'june 5 from 9 to 5': '2024-06-05T09:00/2024-06-05T17:00',
    'from 9 to 5': '2024-05-15T09:00/2024-05-15T17:00', 'tonight 8 - 10': '2024-05-15T20:00/2024-05-15T22:00', '20:00 - 24:00': '2024-05-15T20:00/2024-05-16T00:00',
    'until midnight': '2024-05-15T10:00/2024-05-16T00:00', 'until 2am': '2024-05-15T10:00/2024-05-16T02:00', 'since 11pm': '2024-05-14T23:00/2024-05-15T10:00',
    '5pm - 2h': '2024-05-15T15:00/2024-05-15T15:00',
    // Days.
    '15 next month': '2024-06-15/2024-06-15', 'may 17 and 18': 'syntax', 'last 2 weekends': 'syntax', 'month to date': '2024-05-01/2024-05-15',
    'coming 7 days': '2024-05-15/2024-05-21', '28 - 3': '2024-05-28/2024-06-03',
  },
  'en-GB': { '10-14': '2024-06-10/2024-06-14', '9-17:30': '2024-05-15T09:00/2024-05-15T17:30', 'fri 9 - 17': '2024-05-17T09:00/2024-05-17T17:00' },
  de: {
    '9-17 Uhr': '2024-05-15T09:00/2024-05-15T17:00', 'heute 14h-16h': '2024-05-15T14:00/2024-05-15T16:00', '22 Uhr bis morgen 6 Uhr': '2024-05-15T22:00/2024-05-16T06:00',
    'morgen von 9 bis 17 Uhr': '2024-05-16T09:00/2024-05-16T17:00', 'ab 1. Juni bis 5. Juni': '2024-06-01/2024-06-05', 'ab Montag': 'syntax',
    'KW 20-22': '2024-05-13/2024-06-02', '20 - 24 Uhr': '2024-05-15T20:00/2024-05-16T00:00', 'kommende 7 Tage': '2024-05-15/2024-05-21',
  },
  fr: {
    'ce soir à 20h': '2024-05-15T20:00/2024-05-15T20:00', '14h-16h': '2024-05-15T14:00/2024-05-15T16:00', 'demain 14h-16h': '2024-05-16T14:00/2024-05-16T16:00',
    '9h - 17h': '2024-05-15T09:00/2024-05-15T17:00', '9h à 17h': '2024-05-15T09:00/2024-05-15T17:00', '9 à 17h': '2024-05-15T09:00/2024-05-15T17:00',
    'demain de 9h à 17h': '2024-05-16T09:00/2024-05-16T17:00', '17 à 20 mai': '2024-05-17/2024-05-20', '17-20 mai': '2024-05-17/2024-05-20',
    'lundi à vendredi': '2024-05-20/2024-05-24', '1 avril à 17h': '2025-04-01T17:00/2025-04-01T17:00', 'du 5 au 7 juin': '2024-06-05/2024-06-07',
  },
  es: {
    '17 a 20 de mayo': '2024-05-17/2024-05-20', 'mañana de 9 a 17': '2024-05-16T09:00/2024-05-16T17:00', 'hasta el día 20': '2024-05-15/2024-05-20',
    '3 de mayo a 5 de junio': '2024-05-03/2024-06-05', 'del 3 al 5 de junio': '2024-06-03/2024-06-05', '14h - 16h': '2024-05-15T14:00/2024-05-15T16:00',
  },
  it: {
    'dalle 9 alle 17': '2024-05-15T09:00/2024-05-15T17:00', 'domani dalle 9 alle 17': '2024-05-16T09:00/2024-05-16T17:00',
    'domani 9-17': '2024-05-16T09:00/2024-05-16T17:00', 'negli ultimi 7 giorni': '2024-05-09/2024-05-15', 'dal 3 al 5 giugno': '2024-06-03/2024-06-05',
  },
  nl: {
    '9 uur - 17 uur': '2024-05-15T09:00/2024-05-15T17:00', '9-17 uur': '2024-05-15T09:00/2024-05-15T17:00', 'komende 7 dagen': '2024-05-15/2024-05-21',
    'vanaf 1 juni': 'syntax', 'komende week': '2024-05-20/2024-05-26',
  },
  pt: {
    'das 9h às 17h': '2024-05-15T09:00/2024-05-15T17:00', 'das 9 às 17': '2024-05-15T09:00/2024-05-15T17:00', '14h - 16h': '2024-05-15T14:00/2024-05-15T16:00',
    'amanhã das 9 às 17': '2024-05-16T09:00/2024-05-16T17:00', 'final de semana': '2024-05-18/2024-05-19', 'nos últimos 7 dias': '2024-05-09/2024-05-15',
    'até dia 31': '2024-05-15/2024-05-31', 'este final de semana': '2024-05-18/2024-05-19', 'próximo final de semana': '2024-05-25/2024-05-26',
  },
  tr: {
    '17-20 mayıs': '2024-05-17/2024-05-20', 'cumaya kadar': '2024-05-15/2024-05-17', 'pazartesiden beri': '2024-05-13/2024-05-15',
    'pazartesiden cumaya': '2024-05-20/2024-05-24', 'pazartesiden cumaya kadar': '2024-05-20/2024-05-24', "saat 9'dan 17'ye": '2024-05-15T09:00/2024-05-15T17:00',
  },
};

describe.each(Object.keys(DATES))('dates in %s', (locale) => {
  const dates = engine({ locale });
  it.each(Object.entries(DATES[locale]!))('%s → %s', (input, expected) => expect(read(dates, input)).toBe(expected));
});

describe.each(Object.keys(RANGES))('ranges in %s', (locale) => {
  const dates = engine({ locale });
  it.each(Object.entries(RANGES[locale]!))('%s → %s', (input, expected) => expect(readRange(dates, input)).toBe(expected));
});
