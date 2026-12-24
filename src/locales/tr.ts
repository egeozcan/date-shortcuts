import { defineLocale } from '../locale';

/** "pazartesiden" is "from Monday". */
function ablatives(): Record<string, string> {
  const days = ['pazar', 'pazartesi', 'salı', 'çarşamba', 'perşembe', 'cuma', 'cumartesi', 'bugün', 'yarın'];
  return Object.fromEntries(days.map((day) => {
    const ending = /[aıou][^aeıioöuü]*$/.test(day) ? 'dan' : 'den';
    return [day + ending, `${day} ${ending}`];
  }));
}

/** Turkish. */
export const tr = defineLocale({
  tag: 'tr',
  order: 'dmy',
  hour12: false,
  weekStart: 1,
  months: [
    ['ocak', 'oca'], ['şubat', 'şub'], ['mart', 'mar'], ['nisan', 'nis'], ['mayıs', 'may'], ['haziran', 'haz'],
    ['temmuz', 'tem'], ['ağustos', 'ağu'], ['eylül', 'eyl'], ['ekim', 'eki'], ['kasım', 'kas'], ['aralık', 'ara'],
  ],
  // "cumaya" is "to Friday" and "ayın son cuması" the last Friday of the month.
  weekdays: [
    ['pazar', 'paz', 'pazara', 'pazarı'], ['pazartesi', 'pzt', 'pts', 'pazartesiye', 'pazartesisi'],
    ['salı', 'sal', 'salıya', 'salısı'], ['çarşamba', 'çar', 'çrş', 'çarşambaya', 'çarşambası'],
    ['perşembe', 'per', 'prş', 'perşembeye', 'perşembesi'], ['cuma', 'cum', 'cumaya', 'cuması'],
    ['cumartesi', 'cmt', 'cts', 'cumartesiye', 'cumartesisi'],
  ],
  units: {
    minute: ['dk', 'dakika'],
    hour: ['sa', 'saat'],
    day: ['g', 'gün', 'günü'],
    workday: ['iş', 'iş günü', 'işgünü', 'iş günleri', 'işgünleri'],
    week: ['h', 'hafta', 'haftanın'],
    weekend: ['hafta sonu', 'haftasonu'],
    month: ['a', 'ay', 'ayın', 'ayının'],
    quarter: ['ç', 'çeyrek', 'çeyreğin'],
    year: ['y', 'yıl', 'yılın', 'sene', 'senenin'],
  },
  words: {
    now: ['şimdi', 'şu an'],
    today: ['bugün', 'b', 'bugüne'],
    tomorrow: ['yarın', 'yarına', 'ertesi gün'],
    yesterday: ['dün', 'dünden'],
    dayAfterTomorrow: ['öbür gün', 'yarından sonraki gün'],
    dayBeforeYesterday: ['evvelsi gün', 'önceki gün'],
    next: ['gelecek', 'bir sonraki', 'sonraki'],
    coming: ['önümüzdeki'],
    last: ['geçen', 'son', 'önceki', 'bir önceki', 'geçtiğimiz'],
    this: ['bu'],
    ago: ['önce', 'evvel'],
    later: ['sonra', 'içinde'],
    start: ['başı', 'başında', 'başlangıcı'],
    middle: ['ortası', 'ortasında'],
    end: ['sonu', 'sonunda', 'sonuna'],
    // Endings: "9'dan 17'ye", "pazartesiden cumaya kadar".
    to: ["'dan", "'den", "'tan", "'ten", 'dan', 'den', 'ile'],
    and: ['ve', 'ile'],
    since: ['beri', "'dan beri", "'den beri", "'tan beri", "'ten beri", 'dan beri', 'den beri', 'itibaren'],
    until: ['kadar', "'a kadar", "'e kadar", "'ya kadar", "'ye kadar", 'dek'],
    nthWorkday: ['ig'],
    quarterMark: ['ç'],
    at: ['saat'],
    filler: [
      'günü', 'ayı', 'yılı', 'tarihi', 'tarihinde', 'de', 'da', "'de", "'da", "'te", "'ta", "'a", "'e", "'ya", "'ye", "'ın",
      "'in", "'un", "'ün", "'nın", "'nin", 'kadar', "'a kadar", "'e kadar", "'ya kadar", "'ye kadar", 'arası', 'arasında', 'dan', 'den',
    ],
  },
  dayParts: {
    morning: ['sabah', 'sabahı'],
    noon: ['öğlen', 'öğle', 'öğleyin'],
    afternoon: ['öğleden sonra'],
    evening: ['akşam', 'akşamı'],
    night: ['gece', 'gecesi'],
    midnight: ['gece yarısı'],
  },
  minutes: { buçuk: 30 },
  numbers: [
    ['bir'], ['iki'], ['üç'], ['dört'], ['beş'], ['altı'], ['yedi'], ['sekiz'], ['dokuz'], ['on'], ['on bir'],
    ['on iki'], ['on üç'], ['on dört'], ['on beş'], ['on altı'], ['on yedi'], ['on sekiz'], ['on dokuz'], ['yirmi'],
  ],
  ordinals: [['ilk', 'birinci'], ['ikinci'], ['üçüncü'], ['dördüncü'], ['beşinci']],
  ordinalSuffixes: ["'inci", "'ıncı", "'üncü", "'uncu", "'nci", "'ncı", "'si", "'sı", "'i", "'ı", "'ü", "'u"],
  ordinalDot: true,
  shortcuts: {
    ...ablatives(), haftaya: 'gelecek hafta', 'bu gece': 'bugün gece', 'bu sabah': 'bugün sabah', 'yarım saat': '30 dakika',
    'bir buçuk saat': '90 dakika',
  },
  phrases: [
    'bugün', 'yarın', '{weekday}', 'gelecek {weekday}', 'gelecek hafta', 'gelecek ay', 'ay sonu',
    '{n} gün', '{n} hafta', '{n} ay', '{n} yıl', '{n} iş günü',
    '{month}', '{d} {month}',
    '{n} gün sonra', '{n} hafta sonra', '{n} ay sonra', '{n} yıl sonra', '{n} iş günü sonra',
    'bu akşam', 'şimdi', '{n} saat sonra', '{n} dakika sonra', '{n} saat', '{n} dakika', 'öbür gün',
    'haftanın sonu', 'gelecek haftanın sonu', 'gelecek ay sonu', 'çeyrek sonu', 'yıl sonu', 'sonraki iş günü',
    'gelecek hafta sonu', 'gelecek çeyrek', 'gelecek yıl', 'dün', 'geçen {weekday}', 'geçen hafta', 'geçen ay',
    'geçen yıl', '{n} gün önce', '{n} hafta önce', '{n} ay önce', '{n} yıl önce', 'bu {weekday}',
    'gelecek hafta {weekday}', 'bu hafta sonu', 'evvelsi gün', 'ay başı', 'gelecek ay başı', 'çeyrek başı',
    'gelecek çeyrek başı', 'yıl başı', 'gelecek yıl başı', 'geçen ay sonu', '{month} sonu',
    'gelecek ayın ilk {weekday} günü', 'ayın son {weekday} günü', 'ayın son iş günü', 'gelecek ayın son iş günü',
    'gelecek ayın ilk iş günü', 'önceki iş günü', 'geçen hafta sonu', 'geçen çeyrek',
    'ayın son günü', 'gelecek ayın ilk günü', 'önümüzdeki {weekday}', 'önümüzdeki hafta', 'bir gün sonra',
    'bir hafta sonra', 'bir ay sonra', 'bir yıl sonra', 'bir saat sonra', 'yarım saat sonra', 'bir gün', 'bir hafta',
    'bir ay', 'bir yıl',
  ],
  rangePhrases: [
    'bu hafta', 'son 7 gün', 'bu ay', 'son {n} gün', 'geçen hafta', 'geçen ay', 'son 30 gün', 'gelecek hafta',
    'gelecek 7 gün', 'gelecek ay', 'gelecek {n} gün', 'bu çeyrek', 'geçen çeyrek', 'gelecek çeyrek', 'bu yıl',
    'geçen yıl', 'gelecek yıl', 'ytd', 'mtd', 'qtd', 'son {n} hafta', 'son {n} ay', 'son {n} yıl',
    'gelecek {n} hafta', 'gelecek {n} ay', 'bu hafta sonu', 'gelecek hafta sonu', 'geçen hafta sonu',
    'pazartesi - cuma', 'Ç1', 'Ç2', 'Ç3', 'Ç4', '{month}',
    'pazartesiden cumaya', 'cumaya kadar', 'pazartesiye kadar', 'ay sonuna kadar', 'yıl sonuna kadar',
    'pazartesiden beri', 'dünden beri', 'önümüzdeki hafta sonu',
  ],
  messages: {
    invalid: 'Bu bir tarih değil.',
    impossible: 'Böyle bir tarih yok.',
    noTime: 'Saat olmadan bir tarih girin.',
    noRange: 'Tek bir tarih girin.',
    required: 'Bir tarih girin.',
    tooEarly: 'En erken tarih: {limit}.',
    tooLate: 'En geç tarih: {limit}.',
  },
});
