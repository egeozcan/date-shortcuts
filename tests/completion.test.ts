import { describe, expect, it } from 'vitest';
import { defineLocale } from '../src/index';
import { engine } from './helpers';

/** What the first suggestions are for unfinished input. "Now" is Wednesday, May 15, 2024, 10:00. */
const DATES: [locale: string, input: string, expected: string[]][] = [
  ['en', 'tw', ['two days', 'two weeks', 'twelve days']], ['en', 'thr', ['three days', 'three weeks']], ['en', 'th', ['thursday', 'this morning']], ['de', 'zw', ['zwei Tage', 'zwei Wochen']],
  ['en', 'second tuesday', ['second tuesday', 'second tuesday of the month']], ['es', 'segundo lunes', ['segundo lunes', 'segundo lunes del mes']], ['en', 'june 1', ['june 1', 'june 10', 'june 11']],
  ['pt', 'às 5 da ', ['às 5 da manhã', 'às 5 da tarde']], ['pt', 'às 5 da t', ['às 5 da tarde']], ['it', 'alle 5 del ', ['alle 5 del pomeriggio']], ['de', 'um 9 uhr a', ['um 9 uhr abends']],
  ['es', 'esta s', ['esta s']], ['es', 'este s', ['este sábado', 'este septiembre']], ['fr', 'cette a', ['cette après-midi']], ['de', 'nächste M', ['nächsten Montag']], ['it', 'questo d', ['questo dicembre']],
  // The last word is in none of the phrases, but in the vocabulary.
  ['en', '3 days b', ['3 days before today']], ['en', 'in tw', ['in two days', 'in twelve days']], ['en', 'june 15t', ['june 15th']],
  ['en', 'prev ', ['prev Friday', 'prev week', 'prev month']], ['en', 'half p', ['half past 11', 'half past 12', 'half past 1']],
  ['en', 'quarter to ', ['quarter to 11']], ['en', 'friday j', ['friday june 7', 'friday july 5']], ['nl', 'een week g', ['een week geleden']],
  ['tr', 'bir hafta ö', ['bir hafta önce']],
  // Hours that pass count from now, and have no day next to them.
  ['en', '3 hours ', ['3 hours from now', '3 hours ago']], ['it', '3 ore ', ['3 ore', '3 ore fa']], ['tr', '3 saat ', ['3 saat sonra', '3 saat önce']],
  ['fr', 'une demi ', ['une demi heure']], ['it', 'entro la ', ['entro la fine del mese']], ['en', '2024-05-', ['2024-05-15', '2024-05-16']],
  // An article.
  ['en', 'end of the', ['end of the month', 'end of the week', 'end of the quarter', 'end of the year']],
  ['en', 'end of the m', ['end of the month']], ['en', 'on the 2', ['on the 2nd']], ['de', 'Ende des ', ['Ende des Monats']],
  // The form of a word depends on the one before.
  ['de', 'vor ', ['vor 2 Tagen', 'vor 2 Wochen']], ['de', 'vor einer', ['vor einer Woche', 'vor einer Stunde']],
  ['de', 'Freitag nächste', ['Freitag nächster Woche']], ['fr', 'il y a un ', ['il y a un jour', 'il y a un mois', 'il y a un an']],
  ['pt', 'daqui', ['daqui a 2 dias']], ['es', 'hace u', ['hace un día', 'hace una semana']],
  // Only what goes with an amount or a day.
  ['en', 'in 3 d', ['in 3 days', 'in 3 business days']], ['de', '17. M', ['17. Mai', '17. März']], ['pt', '17 de m', ['17 de maio', '17 de março']],
  ['en', 'tomorrow at 5', ['tomorrow at 5pm', 'tomorrow at 5am']],
  ['en', '15th of the ', ['15th of the month']], ['en', 'a week a', ['a week ago']], ['en', 'in ha', ['in half an hour']],
  ['en', 'third t', ['third tuesday of next month', 'third thursday of next month']], ['en', 'q', ['q1', 'q2', 'q3', 'q4']],
  ['en', 'start of the ', ['start of the month', 'start of the week']], ['de', 'erster Montag des ', ['erster Montag des Monats']],
  ['es-MX', 'mañana a las 9', ['mañana a las 9am']], ['pt', 'dia 15 do ', ['dia 15 do mês']],
  ['en', 'this w', ['this week', 'this weekend']], ['en', 'eo', ['eow', 'eom', 'eoy']], ['en', 'the last of ', ['the last of the month']],
  ['en', 'first monday of ', ['first monday of next month', 'first monday of July']], ['en', 'wed, may 2', ['wed, may 22', 'wed, may 29']],
  ['en', 'lst week', ['last week']], ['en', 'this wek', ['this week']], ['en', 'htis week', ['this week']], ['en', 'end fo june', ['end of june']], ['en', 'tomm', ['tomorrow']],
  ['en', 'tomorro 5pm', ['tomorrow 5pm']], ['en', 'nex fri 5pm', ['next fri 5pm']], ['de', 'nächstn montag', ['nächsten Montag']], ['fr', 'fni du mois', ['fin du mois']],
  ['en', 'june 1, 2', ['june 1, 2024', 'june 1, 2pm']], ['de', 'heute in ein', ['heute in einer Woche', 'heute in einem Monat']], ['de', 'binnen e', ['binnen einer Woche', 'binnen einem Monat']],
  // Counting on from a day, or within a span.
  ['es', 'dentro de 3', ['dentro de 3 días', 'dentro de 3 semanas', 'dentro de 3 meses']], ['es', 'dentro de dos ', ['dentro de dos días']],
  ['es', '3 días después del v', ['3 días después del viernes']], ['es', '2 semanas a partir del l', ['2 semanas a partir del lunes']],
  ['pt', 'dentro de 3 ', ['dentro de 3 dias', 'dentro de 3 semanas']], ['fr', '3 jours après v', ['3 jours après vendredi']],
  ['de', '3 Tage vor F', ['3 Tage vor Freitag']], ['de', '3 Tage vor dem ', ['3 Tage vor dem Wochenende', '3 Tage vor dem Monatsende']], ['de', '2 Wochen nach n', ['2 Wochen nach nächster Woche']], ['it', '3 giorni dopo v', ['3 giorni dopo venerdì']],
  ['de', 'Mitte n', ['Mitte nächster Woche', 'Mitte nächsten Monats']],
  // Something else that four digits can be, and a word that lacks a letter.
  // Months after the day of a range, hours after "at", and the rest of numeric dates.
  ['es', 'a las 5 de ', ['a las 5 de la mañana', 'a las 5 de la tarde']], ['es', 'a las 17:', ['a las 17:00', 'a las 17:30']],
  ['de', 'um 17:', ['um 17:00']], ['en', 'at 17:', ['at 17:00']], ['en', '5/', ['5/16', '5/17']], ['en-GB', '17/', ['17/5', '17/6']],
  ['en', '2024-', ['2024-05-15', '2024-06-01']], ['en', '2024-0', ['2024-01-01', '2024-06-01']], ['en', '2024-05-2', ['2024-05-2', '2024-05-20']],
  // Numbers in words, which agree with the unit.
  ['en', 'in t', ['in two days', 'in three days', 'in two weeks']], ['de', 'in d', ['in drei Tagen']], ['pt', 'em d', ['em dois dias', 'em duas semanas']],
  // Words that decide what can follow.
  ['en', 'by ', ['by Friday', 'by tomorrow', 'by end of month']], ['it', 'entro ', ['entro venerdì', 'entro 2 settimane']],
  ['fr', "d'ici ", ["d'ici demain", "d'ici la fin du mois"]], ['fr', 'vendredi en ', ['vendredi en huit']],
  ['en', '0930', ['0930', '09:30']], ['en', 'tody', ['today']],
  // A day or a part of a month.
  ['en', 'first day of j', ['first day of june', 'first day of july']], ['en', 'last day of next m', ['last day of next month']],
  ['en', 'start of j', ['start of june', 'start of july']], ['en', 'first monday in ', ['first monday in May', 'first monday in June']],
  ['nl', 'eerste maandag in ', ['eerste maandag in mei']], ['es', 'primer lunes de ', ['primer lunes de mayo']],
  ['es', 'a finales d', ['a finales de mes', 'a finales de junio']], ['es', 'mediados', ['mediados de mayo']], ['it', 'metà', ['metà maggio']],
  ['pt', 'meados d', ['meados de maio']], ['de', 'KW ', ['KW 20', 'KW 21']],
  // A week or a month comes before the months that begin with the same letter.
  ['en', 'end of m', ['end of month', 'end of march']], ['en', 'start of m', ['start of month']], ['en', 'last day of n', ['last day of next month']],
  ['en', 'last day of ', ['last day of the month', 'last day of next month']], ['en', 'first workday of n', ['first workday of next month']],
  ['es', 'fin de m', ['fin de mes', 'fin de marzo']], ['es', 'principio de m', ['principio de mes']], ['de', 'Ende d', ['Ende der Woche', 'Ende des Monats']],
  // Parts of an hour.
  ['en', 'tomorrow at h', ['tomorrow at half past 11']], ['nl', 'morgen om h', ['morgen om half 11']], ['nl', 'morgen om half 1', ['morgen om half 1', 'morgen om half 11']],
  ['es', 'mañana a las 5 y ', ['mañana a las 5 y media', 'mañana a las 5 y cuarto']], ['fr', 'à 5h et ', ['à 5h et demie', 'à 5h et quart']],
  ['it', 'alle 5 e ', ['alle 5 e mezza']], ['es', 'a las 5 menos ', ['a las 5 menos cuarto']],
  // Another word for "in", and the case that it asks for.
  ['it', 'fra 3', ['fra 3 giorni', 'fra 3 settimane']], ['it', 'fra due ', ['fra due giorni']], ['de', 'innerhalb von 3', ['innerhalb von 3 Tagen', 'innerhalb von 3 Wochen']],
  ['de', 'heute in 3', ['heute in 3 Tagen', 'heute in 3 Monaten']], ['de', 'in einer halben S', ['in einer halben Stunde']],
  // Letters the wrong way around.
  ['en', 'in tow weeks', ['in two weeks']], ['en', '3 days aog', ['3 days ago']], ['en', 'edn of month', ['end of month']],
  ['en', 'end of teh month', ['end of the month']], ['en', 'june 5 5mp', ['june 5 5pm']], ['en', 'first monday of jnue', ['first monday of june']],
  // Words that only begin a phrase.
  ['en', 'middle', ['middle of the month', 'middle of the year']], ['en', 'upcoming ', ['upcoming Friday', 'upcoming week']], ['en', 'weekend of ', ['weekend of May 18', 'weekend of May 25']],
  ['en', 'in a c', ['in a couple of days', 'in a couple of weeks']], ['en', '3 days after', ['3 days after today', '3 days after tomorrow']], ['en', 'clos', ['close of business']],
  ['en', '1st monday of n', ['1st monday of next week', '1st monday of next month', '1st monday of november']], ['en', 'friday of n', ['friday of next week']],
  ['fr', 'mi', ['midi', 'mi-mai', 'mi-juin']], ['nl', 'half j', ['half juni', 'half jaar']], ['nl', 'voorl', ['voorlaatste werkdag van de maand']],
  ['pt', 'no ', ['no próximo mês', 'no próximo ano']], ['pt', 'no di', ['no dia seguinte', 'no dia 1 de maio']], ['pt', 'amanhã de ', ['amanhã de manhã']], ['pt', '1º ', ['1º de junho', '1º de julho']],
  ['it', '1° ', ['1° giugno', '1° luglio']], ['es', 'a las 5 d', ['a las 5 d', 'a las 5 de la tarde']], ['tr', 'haftaya ', ['haftaya Pazartesi', 'haftaya Cuma']],
  // The hour is given, so the rest of the day is what is missing.
  ['tr', 'haziranın ilk p', ['haziranın ilk pazartesisi']], ['tr', 'haziranın s', ['haziranın son günü', 'haziranın son cuması']],
  // Months, and not "first Monday of the morning".
  ['en', 'first monday of', ['first monday of next month', 'first monday of the month', 'first monday of July']], ['en', 'last workday of', ['last workday of the month', 'last workday of July']],
  ['es', 'primer lunes de', ['primer lunes del próximo mes', 'primer lunes de julio']], ['pt', 'primeira segunda de', ['primeira segunda de maio']], ['fr', 'premier lundi de', ['premier lundi de mai', 'premier lundi de juin']],
  ['de', 'erster Montag im', ['erster Montag im Monat', 'erster Montag im Juni']], ['de', 'erster Montag im Ju', ['erster Montag im Juni', 'erster Montag im Juli']],
  ['en', 'end of d', ['end of day', 'end of december']], ['en', 'friday 5om', ['friday 5pm']], ['en', '5qm', ['5am']],
  ['de', 'um 17 u', ['um 17 uhr']], ['de', 'morgen um 9 ', ['morgen um 9', 'morgen um 21:00']],
  // The first Monday of a month, however it is written, and the end of a period with an article.
  ['de', 'am ersten Montag i', ['am ersten Montag im Monat', 'am ersten Montag im Juni']], ['de', 'erster Arbeitstag d', ['erster Arbeitstag des Monats']], ['de', 'am ersten Mont', ['am ersten Montag nächsten Monats']],
  ['fr', 'le premier lundi d', ['le premier lundi du mois prochain', 'le premier lundi du mois']], ['it', 'il primo lunedì d', ['il primo lunedì del prossimo mese', 'il primo lunedì del mese']],
  ['pt', 'a primeira segunda-feira d', ['a primeira segunda-feira do próximo mês']], ['es', 'el último viernes d', ['el último viernes del mes']], ['nl', 'de eerste maandag v', ['de eerste maandag van de maand']],
  ['fr', 'la fin d', ['la fin du mois', 'la fin de la semaine']], ['de', 'am Ende', ['am Ende der Woche', 'am Ende des Jahres']], ['nl', 'het einde ', ['het einde van de maand']], ['pt', 'o fim d', ['o fim do mês']],
  ['en', 'at 9 3', ['at 9 30']], ['en', 'tomorrow at 9 4', ['tomorrow at 9 45']], ['es', 'mañana a las 9 3', ['mañana a las 9 30']],
  ['en', 'on the ', ['on the 16th', 'on the 1st']], ['en', 'next month on the ', ['next month on the 1st', 'next month on the 15th']], ['en', 'june 2t', ['june 2nd']], ['en', 'end of 202', ['end of 2024', 'end of 2025']],
  // The other order of day and month.
  ['en', '17/5/2024', ['5/17/2024']], ['en', '17/5', ['5/17']], ['en', '31/12/2024 5pm', ['12/31/2024 5pm']], ['de', '5/17/2024', ['17/5/2024']],
  ['pt', 'duas ', ['duas semanas', 'duas horas']], ['pt', 'dois ', ['dois dias', 'dois meses']],
];

const RANGES: typeof DATES = [
  ['en', 'week c', ['week commencing Monday']], ['en', 'jan -', ['jan - February', 'jan - March']], ['en', 'tomorrow 2-4', ['tomorrow 2-4pm', 'tomorrow 2-4am']], ['en', 'h1-2', ['h1-q2']],
  ['en', 'mon-fir', ['mon-Friday']], ['en', 'mon - tuh', ['mon - Thursday']], ['it', 'dalle 9 a', ['dalle 9 alle 17:00', 'dalle 9 alle 12:00']],
  ['pt', 'das 9 a', ['das 9 às 17:00']], ['es', 'desde las 9 a', ['desde las 9 a las 17:00']],
  ['tr', '3 hazirandan ', ['3 hazirandan 7 hazirana', '3 hazirandan 10 hazirana']], ['tr', '28 hazirandan 3 t', ['28 hazirandan 3 temmuza']], ['tr', 'hazirandan t', ['hazirandan temmuza']],
  ['tr', 'bugünden c', ['bugünden cumaya']], ['tr', 'haziranın ilk ', ['haziranın ilk haftası', 'haziranın ilk yarısı']],
  ['en', '3-7 ', ['3-7 June', '3-7 July', '3-7 days']], ['fr', 'du 3 au 7 ', ['du 3 au 7 juin', 'du 3 au 7 juillet']], ['es', '3-7 ', ['3-7 de junio']], ['de', '3.-7. ', ['3.-7. Juni', '3.-7. Juli']],
  ['en', 'within the ', ['within the week', 'within the month']],
  ['en', 'last ho', ['last hour', 'last 3 hours']], ['en', 'next 3 h', ['next 3 hours']], ['en', '9-', ['9-5pm']], ['en', '5/20 - 5/', ['5/20 - 5/21', '5/20 - 5/24']],
  ['en', 'from june 3 to j', ['from june 3 to june 7']], ['nl', 'de afgelopen ', ['de afgelopen 2 dagen', 'de afgelopen week']],
  ['es', 'del 3 al 7 de ', ['del 3 al 7 de mayo', 'del 3 al 7 de junio']], ['es', 'del 3 de junio al 7 de ', ['del 3 de junio al 7 de junio']],
  ['es', 'hasta el 1 de ', ['hasta el 1 de junio']], ['pt', 'de 3 de junho a 7 de ', ['de 3 de junho a 7 de junho']], ['pt', 'até 1 de ', ['até 1 de junho']],
  ['en', '9am to 1', ['9am to 1pm', '9am to 12pm']], ['it', 'dalle 9 alle 1', ['dalle 9 alle 17:00', 'dalle 9 alle 12:00']], ['it', 'negli ul', ['negli ultimi 7 giorni']],
  ['de', 'vom 3', ['vom 3. bis 7. Juni']], ['fr', 'du 3 a', ['du 3 au 7 juin']], ['es', 'del 3', ['del 3 al 7 de junio']], ['pt', 'de 3 a', ['de 3 a 7 de junho']],
  ['de', 'von d', ['von dienstag bis Freitag']], ['nl', 'van d', ['van donderdag tot vrijdag']], ['en', 'mon - fri n', ['mon - fri next week']],
  ['en', 'first 3', ['first 3 days of May']], ['en', 'first we', ['first week of May', 'first weekend of May']], ['es', 'de 9 a 17h', ['de 9 a 17h']],
  ['en', 'in the l', ['in the last 7 days', 'in the last month']], ['en', 'within the ', ['within the next 7 days', 'within the next month']],
  ['de', 'innerhalb der ', ['innerhalb der nächsten 7 Tage']], ['es', 'en la última ', ['en la última semana']], ['it', "nell'", ["nell'ultima settimana"]],
  ['en', 'from tom', ['from tomorrow to Friday']], ['en', 'from j', ['from june to July']], ['en', 'week to', ['week to date']],
  ['en', '9 - ', ['9 - 5pm', '9 - tomorrow']], ['en', '9-5 f', ['9-5 friday']], ['en', '10pm - 2am f', ['10pm - 2am friday']],
  ['en', 'first h', ['first half of May', 'first half of the year']],
  ['pt', 'de junho a ', ['de junho a julho', 'de junho a agosto']], ['pt', 'de junho a agost', ['de junho a agosto']],
  ['pt', 'de segunda a ', ['de segunda a sexta-feira']], ['pt', 'de hoje a s', ['de hoje a sexta-feira', 'de hoje a sábado']],
  ['pt', '1/6 a ', ['1/6 a sexta-feira']], ['pt', 'até o dia ', ['até o dia 1 de maio']], ['pt', 'nos últimos ', ['nos últimos 2 dias']],
  ['de', 'in den letzten ', ['in den letzten 2 Tagen', 'in den letzten 2 Wochen']], ['de', 'in den letzten 7 ', ['in den letzten 7 Tagen']],
  ['de', 'seit dem ', ['seit dem 1. Juni']], ['de', 'vom 1.6. ', ['vom 1.6.', 'vom 1.6. bis Freitag']], ['de', '1.6.-', ['1.6.-Freitag']],
  ['es', 'entre el lunes ', ['entre el lunes y el viernes']], ['es', 'primera q', ['primera quincena de mayo']],
  ['fr', 'entre le ', ['entre le lundi et le vendredi', 'entre le vendredi et le dimanche']], ['fr', 'dans les 7 ', ['dans les 7', 'dans les 7 prochains jours']],
  ['fr', 'du 1er juin ', ['du 1er juin', 'du 1er juin au vendredi']], ['fr', 'première q', ['première quinzaine de mai']],
  ['it', 'negli ultimi 7 ', ['negli ultimi 7 giorni']], ['nl', 'laatste 7 ', ['laatste 7 dagen']], ['tr', 'önümüzdeki 2 ', ['önümüzdeki 2 gün']],
  ['en', 'may 1 - ', ['may 1 - today', 'may 1 - tomorrow', 'may 1 - Friday']], ['en', 'last 24 ho', ['last 24 hours']],
  ['en', 'today u', ['today until tomorrow', 'today until Friday']], ['en', 'past ', ['past week', 'past month', 'past year']],
  ['en', 'rest of ', ['rest of the week']], ['en', 'from june 5 ', ['from june 5 to next month']],
  ['en', 'week of ', ['week of May 19', 'week of May 26']], ['en', 'year t', ['year to date']], ['en', 'first 3 days of ', ['first 3 days of May', 'first 3 days of June']],
  ['en', '2 weeks starting ', ['2 weeks starting today']], ['de', 'heute b', ['heute bis Freitag', 'heute bis morgen']],
  ['de', 'Juni bis ', ['Juni bis Juli', 'Juni bis August']], ['de', 'seit ', ['seit Freitag', 'seit 3 Tagen']],
  ['fr', 'depuis la ', ['depuis la semaine dernière']], ['fr', "jusqu'à ", ["jusqu'à vendredi", "jusqu'à samedi", "jusqu'à demain"]],
  ['es', 'desde el ', ['desde el lunes', 'desde el lunes hasta el viernes']], ['es', 'junio a ', ['junio a julio']], ['pt', 'até p', ['até a próxima semana', 'até o próximo mês']],
  ['en', 'june 3 for ', ['june 3 for 2 days', 'june 3 for 2 weeks']], ['en', 'june 3 fo', ['june 3 for 2 days']], ['en', 'june 3 for 2 ', ['june 3 for 2 days', 'june 3 for 2 weeks']],
  ['en', 'tomorrow 3pm for ', ['tomorrow 3pm for 1 hour', 'tomorrow 3pm for 2 hours']], ['fr', '3 juin pendant ', ['3 juin pendant 2 jours']],
  ['en', 'june 3 - ', ['june 3 - June 7', 'june 3 - June 10']], ['en-GB', '20/5 - ', ['20/5 - 24 May']], ['en-GB', '3 june - ', ['3 june - 7 June']], ['pt', '3 de junho a ', ['3 de junho a 7 de junho']], ['en', 'jan - ', ['jan - February', 'jan - March']],
  ['en', 'last 1', ['last 14 days', 'last 12 months']], ['en', 'last 9', ['last 9 days', 'last 90 days']], ['en', 'quarter to d', ['quarter to date']],
  ['fr', "jusqu'à la fin du ", ["jusqu'à la fin du mois"]], ['fr', 'première quinzaine d', ['première quinzaine de mai', "première quinzaine d'août"]],
  ['es', 'hasta fin de ', ['hasta fin de mes', 'hasta fin de año']], ['pt', 'até o fim do ', ['até o fim do mês']], ['nl', 'tot eind van ', ['tot eind van de maand']],
  ['en', 'week starting ', ['week starting Monday']], ['en', 'through ', ['through Friday', 'through tomorrow']], ['en', 'the last ', ['the last 7 days', 'the last week']],
  ['en', 'june 1 for a', ['june 1 for a week', 'june 1 for a month']], ['en', 'first 2 weeks ', ['first 2 weeks of May', 'first 2 weeks of June']], ['en', 'monday too friday', ['monday to friday']],
  ['fr', 'entre le 3 et le ', ['entre le 3 et le 7 juin']], ['es', 'entre el lunes y el ', ['entre el lunes y el viernes']], ['it', 'dal ve', ['dal venerdì alla domenica']],
  ['de', 'freitag 9-', ['freitag 9-17:00', 'freitag 9-12:00']], ['es', 'viernes de 9 a ', ['viernes de 9 a 17:00']], ['es', 'hasta las ', ['hasta las 9:00', 'hasta las 17:00']],
  ['es', '20 al ', ['20 al 24 de mayo', '20 al sábado']], ['de', 'rest', ['rest der Woche', 'rest des Monats']], ['nl', 'tot en ', ['tot en met vrijdag', 'tot en met morgen']],
  ['fr', 'au c', ['au cours des 7 derniers jours']], ['tr', "9'dan ", ["9'dan 17'ye"]], ['tr', 'haftanın ', ['haftanın geri kalanı']],
  ['es', 'entre las 9 y ', ['entre las 9 y las 17:00']], ['es', 'desde el 1 de jun', ['desde el 1 de junio hasta el 5 de junio']], ['es', 'desde el viernes ', ['desde el viernes hasta el domingo']],
  ['it', 'dalle 9 ', ['dalle 9 alle 17:00']], ['it', 'dal 1 giu', ['dal 1 giugno al 5 giugno']], ['it', 'tra le 9 ', ['tra le 9 e le 17:00']], ['it', 'tra il ', ['tra il lunedì e il venerdì', 'tra il venerdì e la domenica']],
  ['it', 'tra il 3 e ', ['tra il 3 e il 7 giugno']], ['pt', 'das 9h ', ['das 9h às 17:00']], ['pt', 'entre as 9 e ', ['entre as 9 e as 17:00']], ['fr', 'de 9h ', ['de 9h à 17:00']], ['de', 'von 9 Uhr ', ['von 9 Uhr bis 17:00']],
  ['de', 'bis Ende d', ['bis Ende der Woche', 'bis Ende des Monats']], ['de', 'spätestens ', ['spätestens Freitag', 'spätestens nächste Woche']], ['nl', 'uiterlijk ', ['uiterlijk vrijdag']],
  ['en', 'for ', ['for 3 days', 'for a week']], ['en', 'week e', ['week ending Friday']], ['en', '30 days ending ', ['30 days ending Friday']], ['en', 'between may 20 a', ['between may 20 and May 24']],
  ['en', 'between 9am a', ['between 9am and 5pm']], ['en', '6/3/2024 - 6/7/', ['6/3/2024 - 6/7/2024']], ['en', 'second half of 202', ['second half of 2024']], ['en', '3 days ago to', ['3 days ago to today']],
  ['en', 'tomorrow 9am ', ['tomorrow 9am to 5pm']], ['de', 'morgen 9 Uhr ', ['morgen 9 Uhr bis 17:00']], ['es', 'mañana a las 9:00 ', ['mañana a las 9:00 a las 17:00']], ['en', '17/5/2024 - 20/5/2024', ['5/17/2024 - 5/20/2024']],
  ['it', 'fino al ', ['fino al prossimo mese']], ['tr', 'salıdan c', ['salıdan cumaya']], ['nl', 'vandaag tot ', ['vandaag tot morgen']],
];

const texts = (list: { text: string }[]) => list.map(({ text }) => text);

describe('completions', () => {
  it.each(DATES)('of a date in %s: "%s"', (locale, input, expected) => {
    const list = texts(engine({ locale }).suggest(input));
    for (const text of expected) expect(list).toContain(text);
    expect(list[0]).toBe(expected[0]);
  });

  it.each(RANGES)('of a range in %s: "%s"', (locale, input, expected) => {
    expect(texts(engine({ locale }).suggestRange(input))).toEqual(expect.arrayContaining(expected));
  });

  it.each([
    ['it', 'il d', /domani/], ['it', 'entro la ', /^entro la (?:settimana scorsa|prossimo)/], ['es', 'la ', /la (?:mes|próximo|\d)/], ['es', 'lunes y ', /y (?:de|del|desde|entre) /], ['it', 'da ', /da (?:da|tra) /],
    ['en', '3 hours ', /today|friday/i], ['tr', '3 saat ', /bugün|cuma/i], ['en', '2024-05-', /today|friday/i], ['de', '3 Tage vor ', /vor 2/],
    ['en', 'tomorrow at 5', /days|weeks/], ['en', 'in 3 d', /december/], ['en', 'last 7 d', /december/], ['en', 'on the 2', /the 2 days/],
    ['en', 'end of the m', /march|may/], ['en', 'may 13 - ', / in \d| ago/], ['en', 'may 13-', /-in \d| ago/], ['en', 'today u', /until$/],
    ['en', 'week of m', /mid/], ['de', 'seit d', /diese[rs]? /], ['de', 'vor ei', /ein Tag|eine Woche/], ['es', 'desde el ', /\d:/],
    ['es', 'desde la ', /el |las |lunes/], ['es', '17 de m', /mes|martes|mañana/], ['fr', 'depuis ', /depuis semaine/], ['de', 'Juni bis ', /bis Juni/],
    ['it', 'fino a ', /a prossim/], ['pt', 'até ', /até próxim/], ['es', 'del 3 al 7 de ', /hoy|mañana|viernes/], ['es', 'de 9 a 17h', /horas/],
    ['en', 'in t', /in this /], ['en', 'within the ', /friday|night|workday/i], ['en', 'by ', /last|this/], ['en', 'weekend a', /now|tonight|morning/],
    ['de', 'vom 3', /3 (?:Tage|Wochen)/], ['en', 'from 3', /days|weeks|May to/], ['de', 'in d', /diese|nächste Freitag/], ['it', 'negli ', /settimana|ora$/],
    ['en', '3 days after', /afternoon/], ['de', '20. mai b', /binnen/], ['tr', "9'dan ", /Mayıs|Haziran/], ['tr', "17'sinden ", /Mayıs|Haziran/], ['pt', 'duas ', /dias|meses/],
    ['pt', 'dois ', /semanas|horas/], ['de', 'morgen um 9 ', /Freitag|heute/], ['es', 'hasta las ', /viernes|semana/], ['it', 'dal v', /al domenica/],
    ['fr', 'vendredi a', / a /], ['it', '3 giorni d', /3 giorni \d/], ['en', 'next month on', /hundred/],
  ])('leave out what nobody would write in %s: "%s"', (locale, input, wrong) => {
    const dates = engine({ locale });
    for (const text of texts([...dates.suggest(input), ...dates.suggestRange(input)])) expect(text).not.toMatch(wrong);
  });

  it('put numbers next to nothing that they do not count', () => {
    const dates = engine();
    for (const text of texts([...dates.suggest('half past five'), ...dates.suggestRange('june 3 - 5')])) expect(text).not.toMatch(/weeks|5 May$/);
    for (const text of texts([...dates.suggest('+2w'), ...dates.suggestRange('from mon')])) expect(text).not.toMatch(/workday|from on /);
  });

  it('leave out times of a range where a date is asked for', () => {
    for (const [locale, input] of [['it', 'venerdì d'], ['pt', 'amanhã d'], ['es', 'el primer lunes d']] as const) {
      expect(texts(engine({ locale }).suggest(input)).join('; ')).not.toMatch(/ (?:dalle|das|de las) /);
    }
  });

  it('offer the day of a copied moment where times are not allowed', () => {
    const dates = engine({ allowTime: false });
    expect(texts(dates.suggest('2024-05-24T15:30:00.000Z'))).toEqual(['2024-05-24']);
    expect(texts(dates.suggest('May 24, 2024 3:30 PM'))).toEqual(['2024-05-24']);
  });

  it('are the same with a default time', () => {
    const [dates, plain] = [engine({ defaultTime: '09:00' }), engine()];
    for (const input of ['mon - ', 'may 20 - ', 'from mon to ', 'june 1-']) {
      expect(texts(dates.suggestRange(input))).toEqual(texts(plain.suggestRange(input)));
    }
    // "tomorrow 9am" is missing there, since "tomorrow" says the same.
    for (const input of ['5pm ', 'may 17 2', 'next ']) expect(texts(dates.suggest(input))).toEqual(texts(plain.suggest(input)));
  });

  it('write months the way they are written after a day', () => {
    const polish = engine({ locale: defineLocale({ tag: 'pl', phrases: ['{month}', '{d} {month}'] }) });
    expect(texts(polish.suggest('17 m'))).toContain('17 maja');
    expect(texts(polish.suggest('ma'))).toContain('maj');
  });

  it('do not need a string', () => {
    expect(texts(engine().suggest(null as never))).toEqual(texts(engine().suggest('')));
  });

  it('check the continuations of a locale', () => {
    expect(() => defineLocale({ tag: 'pl', continuations: { od: ['{day}'] } })).toThrow(/^continuations: "\{day\}"/);
  });
});
