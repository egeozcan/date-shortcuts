import { describe, expect, it } from 'vitest';
import { engine, read, readRange } from './helpers';

/** Amounts, hours and parts of periods the way people say them. "Now" is Wednesday, May 15, 2024, 10:00. */
const DATES: Record<string, Record<string, string>> = {
  en: {
    'past friday': '2024-05-10', 'past weekend': '2024-05-11', 'last month': '2024-04-01', 'june 1 - 31': 'invalid_date',
    'feb 1 - 29': 'invalid_date', 'sept 5 10': '2024-09-05T10:00', 'sept 5 24': '2024-09-05', 'sept 5, 10': 'syntax', 'sept 5, 10am': '2024-09-05T10:00',
    'week beginning may 20': '2024-05-20', 'week of may 20': '2024-05-19', 'week starting monday': '2024-05-20',
    '3 days starting june 1': '2024-06-04', 'a couple of weeks ago': '2024-05-01', 'in a few days': '2024-05-18',
    'half a year': '2024-11-15', "in 2 weeks' time": '2024-05-29', "in a week's time": '2024-05-22',
    'half 5': '2024-05-15T17:30', 'in 2 hours and a half': '2024-05-15T12:30', 'a year and a half ago': '2022-11-15',
    'within 3 days': '2024-05-18', 'in thirty days': '2024-06-14', 'twenty past 5': '2024-05-15T17:20',
    '1700 hours': '2024-05-15T17:00', 'first 40 days of june': 'invalid_date', 'first 3 days': 'syntax', '0930': '2024-09-30',
    '1h30m': '2024-05-15T11:30', 'in 1 hour 30': '2024-05-15T11:30', '3 days from now': '2024-05-18',
    'week from now': '2024-05-22',
  },
  pt: {
    '17h30m': '2024-05-15T17:30', '1h30m': '2024-05-15T11:30', 'sexta às 17h30m': '2024-05-17T17:30',
    'às 17h30min': '2024-05-15T17:30', 'daqui a 1 hora e 30 minutos': '2024-05-15T11:30', 'em 1 hora 30': '2024-05-15T11:30',
    'há 2 horas 30': '2024-05-15T07:30', 'há 3 dias atrás': '2024-05-12', 'faz 3 dias': '2024-05-12',
    'dia 17 às 19': '2024-05-17T19:00', '14 horas': '2024-05-15T14:00', '3 horas': '2024-05-15T13:00',
    'à 1 hora': '2024-05-15T01:00', 'daqui a uma hora': '2024-05-15T11:00', 'daqui a 2 horas e meia': '2024-05-15T12:30',
    '3 da madrugada': '2024-05-15T03:00', '10 para as 5': '2024-05-15T04:50', 'a partir de segunda': 'syntax',
    'semana de 20 de maio': '2024-05-19', 'sexta à tarde': '2024-05-17T15:00', 'hoje à noite': '2024-05-15T20:00',
  },
  fr: {
    'à 17h30min': '2024-05-15T17:30', '17h30min': '2024-05-15T17:30', '17h30m': '2024-05-15T17:30',
    'dans 1 heure 30': '2024-05-15T11:30', 'il y a 2 heures 30': '2024-05-15T07:30', 'dans 1h30': '2024-05-15T11:30',
    'dans 1h30m': '2024-05-15T11:30', '1h30': '2024-05-15T01:30', 'sous 3 jours': '2024-05-18',
    'dans 2 heures et demie': '2024-05-15T12:30', '5h moins dix': '2024-05-15T04:50', 'semaine du 20 mai': '2024-05-20',
    "3 jours à partir d'aujourd'hui": '2024-05-18', '17h 30': '2024-05-15T17:30', 'dans trente jours': '2024-06-14',
    '5h 17 mai': '2024-05-17T05:00',
  },
  de: {
    '17h30m': '2024-05-15T17:30', 'um 17h30min': '2024-05-15T17:30', 'in 1 Stunde 30': '2024-05-15T11:30',
    '5 vor 12': '2024-05-15T11:55', 'in einer Dreiviertelstunde': '2024-05-15T10:45', 'binnen 3 Tagen': '2024-05-18',
    'ab Montag': 'syntax', 'fünf vor halb drei': '2024-05-15T02:25', '3 Tage ab heute': '2024-05-18',
    'vor 5 Tagen': '2024-05-10', '5 Tage vor Montag': '2024-05-15', 'vor 5 Wochen': '2024-04-10', 'Freitag ab 14 Uhr': 'syntax',
    '17 Stunden': '2024-05-16T03:00',
  },
  it: {
    'alle 17h30min': '2024-05-15T17:30', 'tra 2 ore 15 minuti': '2024-05-15T12:15', 'tra 2 ore e 15 minuti': '2024-05-15T12:15',
    '17 ore': '2024-05-15T17:00', 'alle 8 e 30': '2024-05-15T08:30', 'entro venerdì': '2024-05-17',
    'entro 3 giorni': '2024-05-18', 'settimana del 20 maggio': '2024-05-20', 'sabato 18 ore 21': '2024-05-18T21:00',
    '5 meno dieci': '2024-05-15T04:50', 'tra 2 ore e mezza': '2024-05-15T12:30', 'entro il 20 maggio': '2024-05-20',
  },
  nl: {
    '1 uur 30 minuten geleden': '2024-05-15T08:30', '1 uur en 30 minuten geleden': '2024-05-15T08:30',
    'over 1 uur 30': '2024-05-15T11:30', 'tien voor half vijf': '2024-05-15T04:20', 'binnen 3 dagen': '2024-05-18',
    'aankomend weekend': '2024-05-18', overmorgenochtend: '2024-05-17T09:00', '17u30m': '2024-05-15T17:30',
    '17u30': '2024-05-15T17:30', 'week van 20 mei': '2024-05-20', '5 voor 12': '2024-05-15T11:55',
    '5 over 3': '2024-05-15T03:05', 'over 5 dagen': '2024-05-20', '5 dagen voor maandag': '2024-05-15',
    '9 uur 30 minuten': '2024-05-15T09:30', '9 uur 30': '2024-05-15T09:30',
  },
  es: {
    '17 horas': '2024-05-15T17:00', 'a últimos de junio': '2024-06-30', 'últimos de junio': '2024-06-30',
    'las tres y media': '2024-05-15T03:30', 'las 3': '2024-05-15T03:00', 'las 3 semanas': '2024-06-05',
    '5 menos diez': '2024-05-15T04:50', 'dos semanas y media': '2024-06-02', 'hace 2 horas 30': '2024-05-15T07:30',
    '17h30m': '2024-05-15T17:30', 'a las 17h30min': '2024-05-15T17:30', 'semana del 20 de mayo': '2024-05-20',
    'en 2 horas y media': '2024-05-15T12:30', '3 de la madrugada': '2024-05-15T03:00', '3 días a partir de hoy': '2024-05-18',
    'viernes a las 14 horas 30 minutos': '2024-05-17T14:30', 'a las 8 y 30': '2024-05-15T08:30',
  },
  'es-AR': {
    'viernes 17 a 19': 'unexpected_range', 'jueves 13 a 15': 'unexpected_range',
  },
  tr: {
    '1 saat 30 dakika sonra': '2024-05-15T11:30', '1 saat 30 dakika önce': '2024-05-15T08:30',
    '1 buçuk saat sonra': '2024-05-15T11:30', 'bir buçuk saat sonra': '2024-05-15T11:30', "pazartesi 10'da": '2024-05-20T10:00',
    "cuma 7'de": '2024-05-17T07:00', 'pazartesiden itibaren': 'syntax', 'pazartesiden itibaren 2 hafta': '2024-06-03', 'hafta sonunda': '2024-05-18',
    'akşam 7 buçukta': '2024-05-15T19:30', "haziranın 15'i": '2024-06-15', "ayın 3'ünde": '2024-05-03',
    'mayısın sonu': '2024-05-31', 'otuz mayıs': '2024-05-30', 'evvelki gün': '2024-05-13',
    'çeyrek saat sonra': '2024-05-15T10:15', '20 mayıs haftası': '2024-05-20', "15 Mayıs'ta": '2024-05-15',
    "Mayıs 15'te": '2024-05-15', "saat 10'da": '2024-05-15T10:00', 'saat 7 buçuk': '2024-05-15T07:30',
    "yarın saat 10'da": '2024-05-16T10:00', "15'inden 20'sine": 'unexpected_range',
  },
};

const RANGES: Record<string, Record<string, string>> = {
  en: {
    'past week': '2024-05-09/2024-05-15', 'past month': '2024-04-16/2024-05-15', 'past year': '2023-05-16/2024-05-15',
    'past 7 days': '2024-05-09/2024-05-15', 'past weekend': '2024-05-11/2024-05-12', 'last month': '2024-04-01/2024-04-30',
    'june 1 - 30': '2024-06-01/2024-06-30', '29 - 31': '2024-05-29/2024-05-31',
    'week beginning may 20': '2024-05-20/2024-05-26', 'week of may 20': '2024-05-19/2024-05-25',
    'week starting monday': '2024-05-20/2024-05-26', '3 days starting june 1': '2024-06-01/2024-06-03',
    'next friday to next sunday': '2024-05-24/2024-05-26', 'rest of the week': '2024-05-15/2024-05-18',
    'rest of the month': '2024-05-15/2024-05-31', 'rest of the day': '2024-05-15T10:00/2024-05-15T23:59',
    'from now until 5pm': '2024-05-15T10:00/2024-05-15T17:00', 'now until 5pm': '2024-05-15T10:00/2024-05-15T17:00',
    'today until 5pm': '2024-05-15T10:00/2024-05-15T17:00', '17 - 3d': '2024-05-17/2024-05-20',
    'may 20 to may 16': 'reversed_range', 'april 6 to april 5': '2024-04-06/2025-04-05',
  },
  pt: {
    'das 14h30m às 16h': '2024-05-15T14:30/2024-05-15T16:00', 'dia 17 a 19': '2024-05-17/2024-05-19',
    'dias 17 a 19': '2024-05-17/2024-05-19', 'de 17 a 19': '2024-05-17/2024-05-19', '9 a 17': '2024-05-09/2024-05-17',
    '14 às 16': '2024-05-15T14:00/2024-05-15T16:00', 'das 9 às 17': '2024-05-15T09:00/2024-05-15T17:00',
    'primeiros 3 dias de junho': '2024-06-01/2024-06-03', 'semana de 20 de maio': '2024-05-19/2024-05-25',
    'das 17h às 19h': '2024-05-15T17:00/2024-05-15T19:00',
  },
  fr: {
    '3 premiers jours de juin': '2024-06-01/2024-06-03', 'les 3 premiers jours du mois': '2024-05-01/2024-05-03',
    'première semaine de juin': '2024-06-01/2024-06-07', 'semaine du 20 mai': '2024-05-20/2024-05-26',
    "3 jours à partir d'aujourd'hui": '2024-05-15/2024-05-17',
  },
  de: {
    'heute bis 18 Uhr': '2024-05-15T10:00/2024-05-15T18:00', 'ab Montag bis Freitag': '2024-05-20/2024-05-24',
    '3 Tage ab heute': '2024-05-15/2024-05-17',
  },
  it: {
    'gen 25 - mar 25': '2025-01-01/2025-03-31', 'dalle 19h30min alle 21h': '2024-05-15T19:30/2024-05-15T21:00',
    'primi 3 giorni di giugno': '2024-06-01/2024-06-03', 'ultima settimana di giugno': '2024-06-24/2024-06-30',
    'settimana del 20 maggio': '2024-05-20/2024-05-26', 'dalle 9 alle 17': '2024-05-15T09:00/2024-05-15T17:00',
    'tra 5 e 10 giorni': '2024-05-20/2024-05-25',
  },
  nl: {
    'aankomend weekend': '2024-05-18/2024-05-19', 'eerste 3 dagen van juni': '2024-06-01/2024-06-03',
    'week van 20 mei': '2024-05-20/2024-05-26', 'vanaf maandag tot vrijdag': '2024-05-20/2024-05-24',
  },
  es: {
    'jueves de 13 a 15': '2024-05-16T13:00/2024-05-16T15:00', 'ene 25 - mar 25': '2025-01-01/2025-03-31',
    'primeros 3 días de junio': '2024-06-01/2024-06-03', 'semana del 20 de mayo': '2024-05-20/2024-05-26',
    'las próximas 2 semanas': '2024-05-15/2024-05-28', 'las últimas 3 semanas': '2024-04-25/2024-05-15',
    '3 días a partir de hoy': '2024-05-15/2024-05-17', 'entre las 8 y 10': '2024-05-15T08:00/2024-05-15T10:00',
    'las 2 últimas semanas': '2024-05-02/2024-05-15',
  },
  'es-AR': {
    'jueves de 13 a 15': '2024-05-16T13:00/2024-05-16T15:00', 'viernes de 14 a 16': '2024-05-17T14:00/2024-05-17T16:00',
    'viernes de 17 a 19': '2024-05-17T17:00/2024-05-17T19:00', 'jueves de 9 a 11': '2024-05-16T09:00/2024-05-16T11:00',
    'viernes 17 a 19': '2024-05-17/2024-05-19', 'de 13 a 15': '2024-05-13/2024-05-15',
    'jueves 13 a 15': '2024-06-13/2024-06-15',
  },
  tr: {
    "pazartesi 10'dan 12'ye": '2024-05-20T10:00/2024-05-20T12:00', "9'dan 17'ye": '2024-05-15T09:00/2024-05-15T17:00',
    "13'ten 17'ye": '2024-05-15T13:00/2024-05-15T17:00', 'hafta sonunda': '2024-05-18/2024-05-19',
    'haziranın ilk 3 günü': '2024-06-01/2024-06-03', 'haziranın son haftası': '2024-06-24/2024-06-30',
    '20 mayıs haftası': '2024-05-20/2024-05-26', "15 mayıs'tan 20 mayıs'a": '2024-05-15/2024-05-20',
    'pazartesi 10-12': '2024-05-20T10:00/2024-05-20T12:00',
  },
};

describe.each(Object.entries(DATES))('dates in %s', (locale, cases) => {
  const dates = engine({ locale });
  it.each(Object.entries(cases))('%s → %s', (input, expected) => expect(read(dates, input)).toBe(expected));
});

describe.each(Object.entries(RANGES))('ranges in %s', (locale, cases) => {
  const dates = engine({ locale });
  it.each(Object.entries(cases))('%s → %s', (input, expected) => expect(readRange(dates, input)).toBe(expected));
});
