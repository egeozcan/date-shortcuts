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
    'tonight at 9am': 'syntax', 'tomorrow morning': '2024-05-16T09:00', 'tonight eod': 'syntax',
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
    'next week 5': 'syntax', '2024 5': 'syntax', '17 2024': 'syntax', '5 17': 'syntax', 'may 17 and 18': 'unexpected_range', 'month 5': 'syntax',
    'last quarter 2024 5': 'syntax', '1.5 days': '2024-05-16T22:00', '1.3 workdays': 'invalid_date', '1.5 years': '2025-11-15', '2.5y': '2026-11-15',
    // Joined with hyphens.
    '17-May-2024': '2024-05-17', '17-may-24': '2024-05-17', 'may-17-2024': '2024-05-17', '2024-may-17': '2024-05-17',
    'may-17': '2024-05-17', '17-may': '2024-05-17', 'may 13-17': 'unexpected_range', '13-17': 'unexpected_range', 'mon-fri': 'unexpected_range',
    // And the rest.
    'day after friday': '2024-05-18', 'day before friday': '2024-05-16', 'week from now': '2024-05-22', 'week after friday': '2024-05-24',
    'first of the year': '2024-01-01', 'first of next year': '2025-01-01', 'day 20': '2024-05-20', 'previous day': '2024-05-14',
    'coming friday': '2024-05-17', 'coming week': '2024-05-19', 'mid june': '2024-06-15', 'mid-june': '2024-06-15',
    'middle of next month': '2024-06-15', 'half an hour ago': '2024-05-15T09:30', 'in half an hour': '2024-05-15T10:30',
    'at 5.10': '2024-05-15T17:10', 'friday at 5.10': '2024-05-17T17:10', 'dec 25,5pm': '2024-12-25T17:00', '24:00': '2024-05-16T00:00',
    'tomorrow 25:00': 'invalid_time', '15 next month': '2024-06-15', '.': 'syntax', 'day after tomorrow': '2024-05-17',
    '1 year and 2 months': '2025-07-15', '5/17-3d': '2024-05-14',
    // A week with a number next to it is only a numbered week if nothing else is meant.
    'friday next week at 5': '2024-05-24T17:00', 'friday next week at 10': '2024-05-24T10:00', 'monday this week at 9': '2024-05-13T09:00',
    'friday of last week at 3': '2024-05-10T15:00', 'monday next week 3': '2024-05-20T15:00', 'friday week 20': '2024-05-17',
    // An hour in front of the day.
    'at 5 on june 3': '2024-06-03T17:00', 'at 10 on june 3': '2024-06-03T10:00', 'at 10 june 3': '2024-06-03T10:00', '5 on friday': '2024-05-17T17:00',
    '9 friday': '2024-05-17T09:00', '17 friday': '2024-05-17', '1030 tomorrow': '2024-05-16T10:30', 'at 5 on 3 june': '2024-06-03T17:00',
    // Noon and midnight.
    '12 noon': '2024-05-15T12:00', '12 midnight': '2024-05-15T00:00', 'friday 12 noon': '2024-05-17T12:00', 'may 17 12 noon': '2024-05-17T12:00',
    'tomorrow 12 noon': '2024-05-16T12:00', 'may 17 at 12 noon': '2024-05-17T12:00', '12:00 noon': '2024-05-15T12:00', '12pm noon': '2024-05-15T12:00',
    'midnight tonight': '2024-05-16T00:00', 'tonight at midnight': '2024-05-16T00:00', 'tonight 12am': '2024-05-16T00:00', 'tonight at 12': '2024-05-16T00:00',
    '1am tonight': '2024-05-16T01:00', 'tonight at 1': '2024-05-16T01:00', 'friday night at 1am': '2024-05-18T01:00', 'last night at 2': '2024-05-15T02:00',
    '12 at night': '2024-05-16T00:00', 'tonight at 2': '2024-05-16T02:00', 'tomorrow 2 at night': '2024-05-16T02:00', 'last night at 11': '2024-05-14T23:00',
    // Compact times.
    'wed 1030': '2024-05-15T10:30', 'mon 0930': '2024-05-20T09:30', 'fri 1030': '2024-05-17T10:30', 'fri 0517': '2024-05-17', '0517': '2024-05-17',
    // Years after a period.
    'last quarter 2023': 'unexpected_range', 'last quarter of 2023': 'unexpected_range', 'last week of 2023': 'unexpected_range', 'end of quarter 2024': 'syntax',
    'last day of 2023': '2023-12-31', 'may 17 202': 'syntax', 'may 17 930': '2024-05-17T09:30', 'next week 9am': 'syntax', 'may 17:00': 'syntax',
    // This Sunday.
    'this sunday': '2024-05-19', 'this friday': '2024-05-17', 'this monday': '2024-05-20', 'this wednesday': '2024-05-15',
    // Small things.
    '31 next month': 'invalid_date', 'later this week': 'unexpected_range', 'Sat.': '2024-05-18', 'saturday at 3pm.': '2024-05-18T15:00', 'sat..': '2024-05-17',
    'fri 5.30': '2024-05-17T17:30', 'the 20th at 4pm': '2024-05-20T16:00', '20th 9': '2024-05-20T09:00', 'this coming friday': '2024-05-17',
    'in fifteen minutes': '2024-05-15T10:15', 'in 2 days time': '2024-05-17', '3 days later': '2024-05-18', '2024-05-17 17:00:00Z': '2024-05-17T17:00',
    'in 3 days 9-5': 'unexpected_range', 'fri 9-5': 'unexpected_range', '9-5': '2024-09-05',
    // Months with a number, and quarters with a year.
    '06-2024': '2024-06-01', '2025/01': '2025-01-01', '4q2024': '2024-10-01', '2q24': '2024-04-01', "q4 '24": '2024-10-01',
    // Counted from the end, and from another date.
    'second to last friday': '2024-05-03', '2nd to last friday of may': '2024-05-24', 'second to last day of may': '2024-05-30',
    'second to last workday of the month': '2024-05-30', 'friday before may 24': '2024-05-17', 'monday after may 20': '2024-05-27',
    'friday before friday': '2024-05-10', 'in 3 weekdays': '2024-05-20', '5 weekdays ago': '2024-05-08', 'next weekday': '2024-05-16',
    // Typed in passing.
    'nxt friday': '2024-05-24', 'friday!': '2024-05-17', 'friday?': '2024-05-17', 'may 17;': '2024-05-17', 'tonight a': 'syntax',
    // Twelve in the morning is noon if someone writes it like this.
    '12 in the morning': '2024-05-15T12:00', 'last night': '2024-05-14T20:00', 'this morning': '2024-05-15T09:00',
    '3-5 days': 'unexpected_range', 'last hour': 'unexpected_range',
  },
  'en-GB': {
    '3 mar 25': '2025-03-03', 'wed 22': '2024-05-22', 'sat 1': '2024-06-01', 'fri 17': '2024-05-17', 'fri 13': '2024-05-17T13:00',
    'mon 9': '2024-05-20T09:00', 'at 5.10': '2024-05-15T05:10', 'half past 5': '2024-05-15T05:30', '1.5 years': '2025-11-15',
    'tonight at 8': '2024-05-15T20:00',
  },
  de: {
    'übernächste Woche': '2024-05-27', 'übernächsten Freitag': '2024-05-31', 'vorletzte Woche': '2024-04-29', 'heute Abend um halb 8': '2024-05-15T19:30',
    'heute Abend halb acht': '2024-05-15T19:30', '12 Uhr am Montag': '2024-05-20T12:00', '12:30 am Freitag': '2024-05-17T12:30', '12 Uhr am 20. Mai': '2024-05-20T12:00',
    'kommendes Wochenende': '2024-05-18', 'nächstes Wochenende': '2024-05-25', '20. 5.': '2024-05-20', '1. 6.': '2024-06-01', '20. 5. 14 Uhr': '2024-05-20T14:00',
    'Fr.': '2024-05-17', 'Sa.': '2024-05-18', '1. Jun.': '2024-06-01', 'morgen 9-11': 'unexpected_range', 'heute 14-16': 'unexpected_range', 'h': 'syntax',
    '2023-2024': 'unexpected_range', '3 Tage später': '2024-05-18',
    'heute Abend um 20 Uhr': '2024-05-15T20:00', 'heute Abend 20h': '2024-05-15T20:00', 'heute Abend um 8': '2024-05-15T20:00',
    'morgen früh um 8': '2024-05-16T08:00', '8 Uhr abends': '2024-05-15T20:00', 'abends 8': '2024-05-15T20:00',
    'Freitagabend': '2024-05-17T18:00', 'Freitagabend um 8': '2024-05-17T20:00', '2 Uhr nachts': '2024-05-15T02:00',
    'halb 8': '2024-05-15T07:30', 'halb 8 Uhr': '2024-05-15T07:30', 'viertel nach 5': '2024-05-15T05:15', 'halb eins': '2024-05-15T12:30',
    '17. Mai 24': '2024-05-17', '17. mai 24': '2024-05-17', 'Mi 22': '2024-05-22', 'um 5.10': '2024-05-15T05:10', '2025 KW 12': '2025-03-17',
    'kommenden Freitag': '2024-05-17', 'nächsten Freitag': '2024-05-24', 'kommende Woche': '2024-05-20', 'kommenden Monat': '2024-06-01',
    'Mitte Juni': '2024-06-15', 'in einer halben Stunde': '2024-05-15T10:30', 'ab Montag': 'syntax', '2.5 Jahre': '2026-11-15',
    'Tag nach Freitag': '2024-05-18', '24 Uhr': '2024-05-16T00:00',
    'in 5 Min.': '2024-05-15T10:05', 'in 2 Std.': '2024-05-15T12:00', 'in 2 Wo.': '2024-05-29', 'heute und morgen': 'unexpected_range',
    'im Jahr 2023': '2023-01-01', 'laufende Woche': '2024-05-13', 'in einer Viertelstunde': '2024-05-15T10:15',
  },
  fr: {
    'demain de 9h à 11h': 'unexpected_range', 'le 17 mai 14h à 16h': 'unexpected_range', 'vendredi de 9 à 11': 'unexpected_range', 'le 17 à 20h': '2024-05-17T20:00',
    'ce soir à 7 heures et demie': '2024-05-15T19:30', 'le 17 mai à 20h': '2024-05-17T20:00', 'vendredi à 14h': '2024-05-17T14:00', '3 jours plus tard': '2024-05-18',
    'sam.': '2024-05-18', 'à 9h30': '2024-05-15T09:30', 'de 2023 à 2024': 'unexpected_range',
    'ce soir à 20h': '2024-05-15T20:00', 'demain matin à 10h': '2024-05-16T10:00', 'demain à 9h du matin': '2024-05-16T09:00',
    '8h du matin': '2024-05-15T08:00', 'vendredi soir 20h30': '2024-05-17T20:30', '17 mai 24': '2024-05-17', 'mercredi 22': '2024-05-22',
    'vendredi 17': '2024-05-17', '14h-16h': 'unexpected_range', '17 à 20 mai': 'unexpected_range', '9h et demie': '2024-05-15T09:30',
    'mi-juin': '2024-06-15', '15 mars dernier': '2024-03-15', '5 juin prochain': '2024-06-05', 'dans une demi-heure': '2024-05-15T10:30',
    '+1a': '2025-05-15', '2 ans': '2026-05-15', 'dans quinze jours': '2024-05-30',
    'midi et demi': '2024-05-15T12:30', "dans un quart d'heure": '2024-05-15T10:15', 'semaine en cours': '2024-05-13',
    'vendredi précédent': '2024-05-10', 'mois précédent': '2024-04-01', 'dans 5 min.': '2024-05-15T10:05',
  },
  es: {
    'mar 2024': '2024-03-01', 'fin de mar': '2025-03-31', '15 mar': '2025-03-15', 'mar': '2024-05-21', 'mar, 21 may 2024': '2024-05-21', 'mar próximo': '2024-05-21',
    'a las 11 de la mañana': '2024-05-15T11:00', '7 de la mañana': '2024-05-15T07:00', 'por la mañana': '2024-05-15T09:00', 'mañana por la mañana': '2024-05-16T09:00',
    'mañana a las 7 de la mañana': '2024-05-16T07:00', 'esta noche a las 9 y media': '2024-05-15T21:30', 'sáb.': '2024-05-18', '1 jun.': '2024-06-01',
    'mañana de 9 a 11': 'unexpected_range', 'viernes de 9 a 11': 'unexpected_range', 'viernes de las 10 a las 12': 'unexpected_range', 'mañana 9-11': 'unexpected_range',
    'de las 9 a las 17': 'unexpected_range', '17 de mayo a las 5': '2024-05-17T05:00', 'el 17 de mayo a las 17': '2024-05-17T17:00', '3 días después': '2024-05-18',
    'miércoles 22': '2024-05-22', '17 de mayo de 24': '2024-05-17', '5 de la tarde': '2024-05-15T17:00',
    'mañana a las 5 de la tarde': '2024-05-16T17:00', 'esta noche a las 9': '2024-05-15T21:00', 'a las 5 y cuarto': '2024-05-15T05:15',
    'a las 5 y media': '2024-05-15T05:30', 'a las 5 y media de la tarde': '2024-05-15T17:30', '17 a 20 de mayo': 'unexpected_range',
    '9 a 17': 'unexpected_range', '1 a 5 de junio': 'unexpected_range', 'el día 20': '2024-05-20', 'mañana en la tarde': '2024-05-16T15:00',
    'hoy en la noche': '2024-05-15T20:00', 'en media hora': '2024-05-15T10:30', '2a': '2026-05-15', 'mediados de junio': '2024-06-15',
    'a las 17 horas': '2024-05-15T17:00', 'próximo día 20': '2024-05-20', 'pasado día 10': '2024-05-10', 'el próximo 20 de mayo': '2024-05-20',
    'mes actual': '2024-05-01', 'a las 3 y media p.m.': '2024-05-15T15:30', 'cinco de mayo': '2025-05-05', 'en 5 min.': '2024-05-15T10:05',
    '12 de la mañana': '2024-05-15T12:00', 'entre las 2 y las 5 de la tarde': 'unexpected_range',
  },
  it: {
    'mar 2024': '2024-03-01', '15 mar': '2025-03-15', 'sab.': '2024-05-18', '1 giu.': '2024-06-01', 'stasera alle 8 e mezza': '2024-05-15T20:30', 'ore 17,30': '2024-05-15T17:30',
    'domani alle 17,30': '2024-05-16T17:30', "dall'8 al 15 giugno": 'unexpected_range', 'dalle 9 alle 11': 'unexpected_range', '3 giorni dopo': '2024-05-18',
    'mercoledì 22': '2024-05-22', 'sabato 18 ore 21': '2024-05-18T21:00', 'venerdì 17 ore 10': '2024-05-17T10:00',
    'sabato 18 alle 21': '2024-05-18T21:00', '18 ore': '2024-05-15T18:00', 'tra 18 ore': '2024-05-16T04:00', 'stasera alle 8': '2024-05-15T20:00',
    'domani alle 9 del mattino': '2024-05-16T09:00', '5 del pomeriggio': '2024-05-15T17:00', 'tra 2 sett': '2024-05-29',
    '15 sett': '2024-09-15', 'metà giugno': '2024-06-15', '17 a 20 maggio': 'unexpected_range', 'alle 5 e mezza': '2024-05-15T05:30',
    '2a domenica di giugno': '2024-06-09', 'fra 2 sett.': '2024-05-29', 'dopo domani': '2024-05-17', 'mese corrente': '2024-05-01',
    'settimana precedente': '2024-05-06', 'alle 17 ore': '2024-05-15T17:00',
  },
  nl: {
    '17-5': '2024-05-17', 'komend weekend': '2024-05-18', 'za.': '2024-05-18', '1 dec.': '2024-12-01', 'vanavond half 8': '2024-05-15T19:30', 'morgen 9-11': 'unexpected_range', '3 dagen later': '2024-05-18',
    'vanavond om 8 uur': '2024-05-15T20:00', 'vanavond 20 uur': '2024-05-15T20:00', 'vanavond 20:00': '2024-05-15T20:00',
    "9 uur 's ochtends": '2024-05-15T09:00', 'komende maandag': '2024-05-20', 'komende dinsdag': '2024-05-21', 'komende week': '2024-05-20',
    'komende maand': '2024-06-01', 'aanstaande vrijdag': '2024-05-17', 'woensdag 22': '2024-05-22', '17 mei 24': '2024-05-17',
    'half 9': '2024-05-15T08:30', 'half juni': '2024-06-15', zaterdagavond: '2024-05-18T18:00', gisteravond: '2024-05-14T18:00',
    vanmorgen: '2024-05-15T09:00', 'over een half uur': '2024-05-15T10:30',
    vrijdagnamiddag: '2024-05-17T15:00', 'huidige maand': '2024-05-01', '06-2024': '2024-06-01',
  },
  pt: {
    'hoje à noite às 8 e meia': '2024-05-15T20:30', 'amanhã das 9h às 11h': 'unexpected_range', 'sexta das 9 às 11': 'unexpected_range', 'de terça a quinta': 'unexpected_range',
    'segunda sexta do mês': '2024-05-10', '3 dias depois': '2024-05-18', 'quinta': '2024-05-16',
    'hoje à noite às 20h': '2024-05-15T20:00', 'amanhã às 9h da manhã': '2024-05-16T09:00', 'quarta 22': '2024-05-22',
    '5 da tarde': '2024-05-15T17:00', '17 a 20 de maio': 'unexpected_range', '14h - 16h': 'unexpected_range', 'dia 20': '2024-05-20',
    'final de semana': '2024-05-18', 'às 5 e meia': '2024-05-15T05:30', 'meados de junho': '2024-06-15',
    '6ª feira': '2024-05-17', 'deste mês': '2024-05-01', 'dia 1º': '2024-06-01', 'mês atual': '2024-05-01', 'às 17 horas': '2024-05-15T17:00',
  },
  tr: {
    'Cmt.': '2024-05-18', '1 haz.': '2024-06-01', 'önümüzdeki hafta sonu': '2024-05-18', "ayın 15'i": '2024-05-15', "bu ayın 15'i": '2024-05-15', 'yarın akşam 7 buçuk': '2024-05-16T19:30',
    '3 gün sonra': '2024-05-18',
    'akşam 8': '2024-05-15T20:00', 'cuma sabah 10': '2024-05-17T10:00', 'bu akşam 8': '2024-05-15T20:00', 'yarın akşam 20:00': '2024-05-16T20:00',
    'çarşamba 22': '2024-05-22', 'önümüzdeki cuma': '2024-05-17', "saat 9'da": '2024-05-15T09:00', "yarın 17:30'da": '2024-05-16T17:30',
    "17 Mayıs'ta": '2024-05-17', haftaya: '2024-05-20', 'haftaya cuma': '2024-05-24', 'ayın son cuması': '2024-05-31', 'ertesi gün': '2024-05-16',
    'haziran ortası': '2024-06-15',
    haziranda: '2024-06-01',
  },
  'en-CA': { '3/5': '2025-03-05', '3/5/2024': '2024-03-05', '3/5/24': '2024-03-05', '12/25/2024': '2024-12-25', '2024-12-25': '2024-12-25' },
  'fr-CA': { '25/12': '2024-12-25', '25/12/2024': '2024-12-25', '2024-12-25': '2024-12-25' },
  'en-ZA': { '25/12': '2024-12-25', '25/12/2024': '2024-12-25', '2024/12/25': '2024-12-25' },
  'es-MX': {
    'mañana 9-5': 'unexpected_range',
  },
  'pt-PT': {
    '1 de jun.': '2024-06-01',
  },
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
    '9 - 5pm tomorrow': '2024-05-16T09:00/2024-05-16T17:00', '10pm - 2am friday': '2024-05-17T22:00/2024-05-18T02:00', '5pm - 9am friday': '2024-05-16T17:00/2024-05-17T09:00',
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
    '15 next month': '2024-06-15/2024-06-15', 'may 17 and 18': '2024-05-17/2024-05-18', 'last 2 weekends': 'syntax', 'month to date': '2024-05-01/2024-05-15',
    'coming 7 days': '2024-05-15/2024-05-21', 'since 2024 years': 'out_of_range', '28 - 3': '2024-05-28/2024-06-03',
    // Years.
    '2020-2023': '2020-01-01/2023-12-31', '2023-2024': '2023-01-01/2024-12-31', '2020 - 2023': '2020-01-01/2023-12-31', '2020 to 2023': '2020-01-01/2023-12-31',
    // Compact times.
    '0830-1030': '2024-05-15T08:30/2024-05-15T10:30', '1030-1130': '2024-05-15T10:30/2024-05-15T11:30', '0900 - 1700': '2024-05-15T09:00/2024-05-15T17:00',
    'tomorrow 0830-1030': '2024-05-16T08:30/2024-05-16T10:30', '0830 to 1030': '2024-05-15T08:30/2024-05-15T10:30', '0517-0521': '2024-05-17/2024-05-21',
    // Hours in front of the day.
    '9 to 5 on june 3': '2024-06-03T09:00/2024-06-03T17:00', 'from 9 to 5 on june 3': '2024-06-03T09:00/2024-06-03T17:00', '9-5 june 3': '2024-06-03T09:00/2024-06-03T17:00',
    '9 to 5 on may 17': '2024-05-17T09:00/2024-05-17T17:00', 'from 2 to 4 on june 15': '2024-06-15T14:00/2024-06-15T16:00', '9am to 5pm on june 3': '2024-06-03T09:00/2024-06-03T17:00',
    'june 3 9 to 5': '2024-06-03T09:00/2024-06-03T17:00', '12 noon - 2pm': '2024-05-15T12:00/2024-05-15T14:00', '10am - 12 noon': '2024-05-15T10:00/2024-05-15T12:00',
    'the 20th 2-4pm': '2024-05-20T14:00/2024-05-20T16:00', '20th 9-5': '2024-05-20T09:00/2024-05-20T17:00', 'in 3 days 9-5': '2024-05-18T09:00/2024-05-18T17:00',
    'eom 9-5': '2024-05-31T09:00/2024-05-31T17:00', 'tonight 11 - 1': '2024-05-15T23:00/2024-05-16T01:00', '9-5 5/17': '2024-05-17T09:00/2024-05-17T17:00',
    '9-5': '2024-05-15T09:00/2024-05-15T17:00', '1-15': '2024-05-01/2024-05-15', 'mon-fri 9-5': 'syntax', 'mon to fri 9-5': 'syntax', '31 next month': 'invalid_date',
    'fri 1030 - 1130': '2024-05-17T10:30/2024-05-17T11:30',
    // A dash after "from" and "between".
    'from may 17 - may 20': '2024-05-17/2024-05-20', 'between mon - fri': '2024-05-20/2024-05-24', '17 - 3d': '2024-05-17/2024-05-20',
    // "3 to 5" of something.
    '3-5 days': '2024-05-18/2024-05-20', '3-5 days ago': '2024-05-10/2024-05-12', 'in 3-5 days': '2024-05-18/2024-05-20',
    '2 to 3 weeks': '2024-05-29/2024-06-05', '3-5 hours': '2024-05-15T13:00/2024-05-15T15:00',
    // From today in both directions, but from the start where the text says so.
    '-7d .. +7d': '2024-05-08/2024-05-22', 'friday to 3 days later': '2024-05-17/2024-05-20', 'last monday - last friday': '2024-05-06/2024-05-10',
    // Days with a suffix, and hours that look like days.
    'may 17-19th': '2024-05-17/2024-05-19', '17-19th may': '2024-05-17/2024-05-19',
    '9 to 5 friday': '2024-05-17T09:00/2024-05-17T17:00', '9 to 13 friday': '2024-05-17T09:00/2024-05-17T13:00',
    'last hour': '2024-05-15T09:00/2024-05-15T10:00', 'next hour': '2024-05-15T10:00/2024-05-15T11:00', 'past 2 hours': '2024-05-15T08:00/2024-05-15T10:00',
  },
  'en-GB': {
    '9.30 - 11.10': '2024-05-15T09:30/2024-05-15T11:10', 'tomorrow 9.10 - 10.10': '2024-05-16T09:10/2024-05-16T10:10', '10-14': '2024-06-10/2024-06-14', '9-17:30': '2024-05-15T09:00/2024-05-15T17:30', 'fri 9 - 17': '2024-05-17T09:00/2024-05-17T17:00' },
  de: {
    'Montag 20 bis Freitag 24': '2024-05-20/2024-05-24', 'Mo 20 - Fr 24': '2024-05-20/2024-05-24', 'Mo 20. - Fr 24.': '2024-05-20/2024-05-24',
    'morgen 9-11': '2024-05-16T09:00/2024-05-16T11:00', 'morgen 9-12': '2024-05-16T09:00/2024-05-16T12:00', 'morgen 9 - 12': '2024-05-16T09:00/2024-05-16T12:00',
    'Freitag 14-16h': '2024-05-17T14:00/2024-05-17T16:00', 'Fr 9-17h': '2024-05-17T09:00/2024-05-17T17:00', '17.5. 14-16h': '2024-05-17T14:00/2024-05-17T16:00',
    'morgen 14-16h': '2024-05-16T14:00/2024-05-16T16:00', 'von 9 bis 12 Uhr am Montag': '2024-05-20T09:00/2024-05-20T12:00', '2023-2024': '2023-01-01/2024-12-31',
    'seit 3 Tagen': '2024-05-12/2024-05-15', 'seit 2 Wochen': '2024-05-01/2024-05-15', 'kommendes Wochenende': '2024-05-18/2024-05-19', '1. 6. - 7. 6.': '2024-06-01/2024-06-07',
    'Freitag 17 von 9 bis 11 Uhr': '2024-05-17T09:00/2024-05-17T11:00', '20. 5. - 24. 5.': '2024-05-20/2024-05-24',
    '9-17 Uhr': '2024-05-15T09:00/2024-05-15T17:00', 'heute 14h-16h': '2024-05-15T14:00/2024-05-15T16:00', '22 Uhr bis morgen 6 Uhr': '2024-05-15T22:00/2024-05-16T06:00',
    'morgen von 9 bis 17 Uhr': '2024-05-16T09:00/2024-05-16T17:00', 'ab 1. Juni bis 5. Juni': '2024-06-01/2024-06-05', 'ab Montag': 'syntax',
    'KW 20-22': '2024-05-13/2024-06-02', '20 - 24 Uhr': '2024-05-15T20:00/2024-05-16T00:00', 'kommende 7 Tage': '2024-05-15/2024-05-21',
    'von 2 bis 5 Uhr nachmittags': '2024-05-15T14:00/2024-05-15T17:00', '9 bis 5': '2024-05-15T09:00/2024-05-15T17:00',
    '9-17 Freitag': '2024-05-17T09:00/2024-05-17T17:00',
  },
  fr: {
    'du lundi 20 au vendredi 24': '2024-05-20/2024-05-24', 'de 2023 à 2024': '2023-01-01/2024-12-31', 'vendredi 17 de 9 à 11h': '2024-05-17T09:00/2024-05-17T11:00',
    'le 17 de 9 à 11h': '2024-05-17T09:00/2024-05-17T11:00', 'le 17 mai 9h à 11h': '2024-05-17T09:00/2024-05-17T11:00', 'demain de 9h à 11h': '2024-05-16T09:00/2024-05-16T11:00',
    'depuis 3 jours': '2024-05-12/2024-05-15', 'vendredi 17 mai 14-16h': '2024-05-17T14:00/2024-05-17T16:00', 'le 17 à 20h': '2024-05-17T20:00/2024-05-17T20:00',
    'du 17 au 20 mai': '2024-05-17/2024-05-20', 'de 9h à 17h le 17 mai': '2024-05-17T09:00/2024-05-17T17:00',
    'ce soir à 20h': '2024-05-15T20:00/2024-05-15T20:00', '14h-16h': '2024-05-15T14:00/2024-05-15T16:00', 'demain 14h-16h': '2024-05-16T14:00/2024-05-16T16:00',
    '9h - 17h': '2024-05-15T09:00/2024-05-15T17:00', '9h à 17h': '2024-05-15T09:00/2024-05-15T17:00', '9 à 17h': '2024-05-15T09:00/2024-05-15T17:00',
    'demain de 9h à 17h': '2024-05-16T09:00/2024-05-16T17:00', '17 à 20 mai': '2024-05-17/2024-05-20', '17-20 mai': '2024-05-17/2024-05-20',
    'lundi à vendredi': '2024-05-20/2024-05-24', '1 avril à 17h': '2025-04-01T17:00/2025-04-01T17:00', 'du 5 au 7 juin': '2024-06-05/2024-06-07',
    'de demain à la fin du mois': '2024-05-16/2024-05-31', 'les sept derniers jours': '2024-05-09/2024-05-15', 'ces 7 derniers jours': '2024-05-09/2024-05-15',
    "jusqu'en juin": '2024-05-15/2024-06-30', "de 2h à 5h de l'après-midi": '2024-05-15T14:00/2024-05-15T17:00', 'de 2 à 5 heures': '2024-05-15T02:00/2024-05-15T05:00',
  },
  es: {
    'del lunes 20 al viernes 24': '2024-05-20/2024-05-24', 'mañana 9-11': '2024-05-16T09:00/2024-05-16T11:00', 'de las 9 a las 17': '2024-05-15T09:00/2024-05-15T17:00',
    'mañana de las 9 a las 11': '2024-05-16T09:00/2024-05-16T11:00', 'viernes de las 10 a las 12': '2024-05-17T10:00/2024-05-17T12:00',
    '17 de mayo de las 9 a las 11': '2024-05-17T09:00/2024-05-17T11:00', 'hasta las 17': '2024-05-15T10:00/2024-05-15T17:00', 'de las 9:00 a las 17:00': '2024-05-15T09:00/2024-05-15T17:00',
    'ene-mar': '2025-01-01/2025-03-31', 'mar-may 2024': '2024-03-01/2024-05-31', 'mar - jue': '2024-05-21/2024-05-23', 'de 9 a 11 de la mañana': '2024-05-15T09:00/2024-05-15T11:00',
    'viernes 17 de 9 a 11': '2024-05-17T09:00/2024-05-17T11:00', 'desde hace 3 días': '2024-05-12/2024-05-15', 'desde las 8': '2024-05-15T08:00/2024-05-15T10:00',
    '17 a 20 de mayo': '2024-05-17/2024-05-20', 'mañana de 9 a 17': '2024-05-16T09:00/2024-05-16T17:00', 'hasta el día 20': '2024-05-15/2024-05-20',
    '3 de mayo a 5 de junio': '2024-05-03/2024-06-05', 'del 3 al 5 de junio': '2024-06-03/2024-06-05', '14h - 16h': '2024-05-15T14:00/2024-05-15T16:00',
    'entre las 2 y las 5 de la tarde': '2024-05-15T14:00/2024-05-15T17:00', 'de 2 a 5 de la tarde': '2024-05-15T14:00/2024-05-15T17:00',
    'de 9 a 17 horas': '2024-05-15T09:00/2024-05-15T17:00', 'las próximas 2 sem.': '2024-05-15/2024-05-28', 'del lunes al viernes': '2024-05-20/2024-05-24',
  },
  it: {
    'dal lunedì 20 al venerdì 24': '2024-05-20/2024-05-24', 'gen-mar': '2025-01-01/2025-03-31', "dall'8 al 15 giugno": '2024-06-08/2024-06-15', "dall'1 al 15 giugno": '2024-06-01/2024-06-15',
    "dall'11 al 15 maggio": '2024-05-11/2024-05-15', "dall'8 maggio": '2024-05-08/2024-05-15', "fino all'8 giugno": '2024-05-15/2024-06-08', 'venerdì 17 dalle 9 alle 11': '2024-05-17T09:00/2024-05-17T11:00',
    'fino alle 17': '2024-05-15T10:00/2024-05-15T17:00', 'dalle 8': '2024-05-15T08:00/2024-05-15T10:00', 'dalle 9': '2024-05-15T09:00/2024-05-15T10:00', 'da 3 giorni': '2024-05-12/2024-05-15',
    'dalle ore 9 alle ore 17': '2024-05-15T09:00/2024-05-15T17:00', 'dalle 9 alle 11 di venerdì': '2024-05-17T09:00/2024-05-17T11:00',
    'dalle 9 alle 17': '2024-05-15T09:00/2024-05-15T17:00', 'domani dalle 9 alle 17': '2024-05-16T09:00/2024-05-16T17:00',
    'domani 9-17': '2024-05-16T09:00/2024-05-16T17:00', 'negli ultimi 7 giorni': '2024-05-09/2024-05-15', 'dal 3 al 5 giugno': '2024-06-03/2024-06-05',
    'dalle 2 alle 5 del pomeriggio': '2024-05-15T14:00/2024-05-15T17:00', 'sett. prossima': '2024-05-20/2024-05-26',
  },
  nl: {
    '17-5': '2024-05-17/2024-05-17', 'maandag 20 t/m vrijdag 24': '2024-05-20/2024-05-24', 'morgen 9-11': '2024-05-16T09:00/2024-05-16T11:00', 'vrijdag 17 van 9 tot 11 uur': '2024-05-17T09:00/2024-05-17T11:00',
    'sinds 3 dagen': '2024-05-12/2024-05-15', 'vrijdag 17 mei 14-16 uur': '2024-05-17T14:00/2024-05-17T16:00', 'van 9 tot 11 uur 17 mei': '2024-05-17T09:00/2024-05-17T11:00',
    'van 9 tot 11 op 17 mei': '2024-05-17T09:00/2024-05-17T11:00',
    '9 uur - 17 uur': '2024-05-15T09:00/2024-05-15T17:00', '9-17 uur': '2024-05-15T09:00/2024-05-15T17:00', 'komende 7 dagen': '2024-05-15/2024-05-21',
    'vanaf 1 juni': 'syntax', 'komende week': '2024-05-20/2024-05-26',
    '17-5 10-12': '2024-05-17T10:00/2024-05-17T12:00', '17-5 - 20-5': '2024-05-17/2024-05-20', '17-5-2024 - 20-5-2024': '2024-05-17/2024-05-20',
  },
  pt: {
    'segunda 20 a sexta 24': '2024-05-20/2024-05-24', 'de terça a quinta': '2024-05-21/2024-05-23', 'segunda a quarta': '2024-05-20/2024-05-22', 'sexta a segunda': '2024-05-17/2024-05-20',
    'segunda a sexta': '2024-05-20/2024-05-24', 'sexta 17 das 9 às 11': '2024-05-17T09:00/2024-05-17T11:00', 'até às 17h': '2024-05-15T10:00/2024-05-15T17:00', 'até as 17h': '2024-05-15T10:00/2024-05-15T17:00',
    'das 9h às 11h 17 de maio': '2024-05-17T09:00/2024-05-17T11:00', 'de 2023 a 2024': '2023-01-01/2024-12-31', 'amanhã das 9h às 11h': '2024-05-16T09:00/2024-05-16T11:00',
    'das 9h às 17h': '2024-05-15T09:00/2024-05-15T17:00', 'das 9 às 17': '2024-05-15T09:00/2024-05-15T17:00', '14h - 16h': '2024-05-15T14:00/2024-05-15T16:00',
    'amanhã das 9 às 17': '2024-05-16T09:00/2024-05-16T17:00', 'final de semana': '2024-05-18/2024-05-19', 'nos últimos 7 dias': '2024-05-09/2024-05-15',
    'até dia 31': '2024-05-15/2024-05-31', 'este final de semana': '2024-05-18/2024-05-19', 'próximo final de semana': '2024-05-25/2024-05-26',
    '2ª a 6ª': '2024-05-20/2024-05-24', 'das 2 às 5 da tarde': '2024-05-15T14:00/2024-05-15T17:00',
  },
  tr: {
    'pazartesi 20 - cuma 24': '2024-05-20/2024-05-24', 'cuma günü 9-11': '2024-05-17T09:00/2024-05-17T11:00', 'cuma günü saat 9-11': '2024-05-17T09:00/2024-05-17T11:00',
    'cuma 9-11': '2024-05-17T09:00/2024-05-17T11:00', '17 Mayıs 10-12 arası': '2024-05-17T10:00/2024-05-17T12:00', 'önümüzdeki hafta sonu': '2024-05-18/2024-05-19',
    '17-20 mayıs': '2024-05-17/2024-05-20', 'cumaya kadar': '2024-05-15/2024-05-17', 'pazartesiden beri': '2024-05-13/2024-05-15',
    'pazartesiden cumaya': '2024-05-20/2024-05-24', 'pazartesiden cumaya kadar': '2024-05-20/2024-05-24', "saat 9'dan 17'ye": '2024-05-15T09:00/2024-05-15T17:00',
    'hazirandan ağustosa': '2024-06-01/2024-08-31', "1 haziran'dan 5 haziran'a": '2024-06-01/2024-06-05', 'ocaktan marta': '2025-01-01/2025-03-31',
  },
  'es-MX': {
    'lunes 3 al viernes 7': '2024-06-03/2024-06-07', 'mañana 9-5': '2024-05-16T09:00/2024-05-16T17:00', 'mañana de 9 a 5': '2024-05-16T09:00/2024-05-16T17:00',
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
