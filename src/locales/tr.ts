import { defineLocale } from '../locale';
import { largerNumbers } from './numbers';

/** "pazartesiden" is "from Monday", "marttan" "from March" and "geçen haftadan beri" "since last week". */
function ablatives(): Record<string, string> {
  const names = [
    'pazar', 'pazartesi', 'salı', 'çarşamba', 'perşembe', 'cuma', 'cumartesi', 'bugün', 'yarın',
    'ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık',
    'gün', 'günü', 'hafta', 'ay', 'yıl', 'sene',
  ];
  return Object.fromEntries(names.map((name) => {
    const vowel = /[aıou][^aeıioöuü]*$/.test(name) ? 'a' : 'e';
    const isHard = /[fstkçşhp]$/.test(name);
    // "günü" takes an "n" in between.
    return [`${name}${name === 'günü' ? 'n' : ''}${isHard ? 't' : 'd'}${vowel}n`, `${name} d${vowel}n`];
  }));
}

/** "dokuzda" is "at nine", and "dokuza çeyrek var" and "dokuzu on geçiyor" count from it. */
function hourForms(): Record<string, string> {
  const forms = [
    ['birde', 'birden', 'bire', 'biri'], ['ikide', 'ikiden', 'ikiye', 'ikiyi'], ['üçte', 'üçten', 'üçe', 'üçü'],
    ['dörtte', 'dörtten', 'dörde', 'dördü'], ['beşte', 'beşten', 'beşe', 'beşi'], ['altıda', 'altıdan', 'altıya', 'altıyı'],
    ['yedide', 'yediden', 'yediye', 'yediyi'], ['sekizde', 'sekizden', 'sekize', 'sekizi'], ['dokuzda', 'dokuzdan', 'dokuza', 'dokuzu'],
    ['onda', 'ondan', 'ona', 'onu'], ['on birde', 'on birden', 'on bire', 'on biri'], ['on ikide', 'on ikiden', 'on ikiye', 'on ikiyi'],
  ];
  return Object.fromEntries(forms.flatMap(([at, from, to, past], i) => [
    [at!, `saat ${i + 1}`], [from!, `${i + 1}'den`], [to!, `${i + 1}'e`], [past!, `${i + 1}'i`],
  ]));
}

/** The forms of the months that mean "to", "from" and "of". */
const MONTHS = [
  ['ocağa', 'ocaktan', 'ocağın'], ['şubata', 'şubattan', 'şubatın'], ['marta', 'marttan', 'martın'], ['nisana', 'nisandan', 'nisanın'],
  ['mayısa', 'mayıstan', 'mayısın'], ['hazirana', 'hazirandan', 'haziranın'], ['temmuza', 'temmuzdan', 'temmuzun'], ['ağustosa', 'ağustostan', 'ağustosun'],
  ['eylüle', 'eylülden', 'eylülün'], ['ekime', 'ekimden', 'ekimin'], ['kasıma', 'kasımdan', 'kasımın'], ['aralığa', 'aralıktan', 'aralığın'],
] as const;

/** "hazirandan" goes on with "temmuza", and "haziranın" with "son günü". */
function monthContinuations(): Record<string, string[]> {
  return Object.fromEntries(MONTHS.flatMap(([to, from, of], i) => {
    const later = [1, 2, 3, 6].map((count) => MONTHS[(i + count) % 12]![0]);
    return [[from, [`{d} ${to}`, `{d} ${later[0]}`, ...later]], [of, ['ilk günü', 'son günü', 'ilk haftası', 'son haftası', 'ilk pazartesisi', 'son cuması', 'ilk yarısı', 'ikinci yarısı', 'ortası', 'sonu', 'başı']]];
  }));
}

/** Turkish. */
export const tr = defineLocale({
  tag: 'tr',
  order: 'dmy',
  hour12: false,
  weekStart: 1,
  months: [
    // "hazirana" is "to June", "haziranda" "in June" and "haziranın" "of June".
    ['ocak', 'oca', 'ocağa', 'ocakta', 'ocağın'], ['şubat', 'şub', 'şubata', 'şubatta', 'şubatın'], ['mart', 'mar', 'marta', 'martta', 'martın'],
    ['nisan', 'nis', 'nisana', 'nisanda', 'nisanın'], ['mayıs', 'may', 'mayısa', 'mayısta', 'mayısın'], ['haziran', 'haz', 'hazirana', 'haziranda', 'haziranın'],
    ['temmuz', 'tem', 'temmuza', 'temmuzda', 'temmuzun'], ['ağustos', 'ağu', 'ağustosa', 'ağustosta', 'ağustosun'], ['eylül', 'eyl', 'eylüle', 'eylülde', 'eylülün'],
    ['ekim', 'eki', 'ekime', 'ekimde', 'ekimin'], ['kasım', 'kas', 'kasıma', 'kasımda', 'kasımın'], ['aralık', 'ara', 'aralığa', 'aralıkta', 'aralığın'],
  ],
  // "cumaya" is "to Friday" and "ayın son cuması" the last Friday of the month.
  weekdays: [
    ['pazar', 'paz', 'pazara', 'pazarı'], ['pazartesi', 'pzt', 'pts', 'pazartesiye', 'pazartesisi'],
    ['salı', 'sal', 'salıya', 'salısı'], ['çarşamba', 'çar', 'çrş', 'çarşambaya', 'çarşambası'],
    ['perşembe', 'per', 'prş', 'perşembeye', 'perşembesi'], ['cuma', 'cum', 'cumaya', 'cuması'],
    ['cumartesi', 'cmt', 'cts', 'cumartesiye', 'cumartesisi'],
  ],
  units: {
    minute: ['dk', 'dakika', 'dk.'],
    hour: ['sa', 'saat'],
    day: ['g', 'gün', 'günü', 'günün', 'günde'],
    workday: ['iş', 'iş günü', 'işgünü', 'iş günleri', 'işgünleri'],
    week: ['h', 'hafta', 'haftanın', 'haftada', 'haftası'],
    weekend: ['hafta sonu', 'haftasonu', 'hafta sonunda', 'hafta sonuna', 'haftasonunda'],
    month: ['a', 'ay', 'ayın', 'ayının', 'ayı', 'ayda'],
    quarter: ['ç', 'çeyrek', 'çeyreğin', 'çeyreği'],
    year: ['y', 'yıl', 'yılın', 'sene', 'senenin'],
  },
  words: {
    now: ['şimdi', 'şu an'],
    today: ['bugün', 'b', 'bugüne'],
    tomorrow: ['yarın', 'yarına', 'ertesi gün'],
    yesterday: ['dün', 'dünden'],
    dayAfterTomorrow: ['öbür gün', 'yarından sonraki gün'],
    dayBeforeYesterday: ['evvelsi gün', 'evvelki gün', 'önceki gün'],
    next: ['gelecek', 'bir sonraki', 'sonraki'],
    coming: ['önümüzdeki'],
    afterNext: ['öbür'],
    whole: ['takvim', 'tam', 'tüm', 'bütün'],
    last: ['geçen', 'son', 'önceki', 'bir önceki', 'geçtiğimiz'],
    this: ['bu'],
    ago: ['önce', 'evvel'],
    later: ['sonra', 'içinde'],
    within: ['içinde'],
    starting: ['itibaren', 'dan itibaren', 'den itibaren', "'dan itibaren", "'den itibaren", "'tan itibaren", "'ten itibaren", 'başlayarak', 'dan başlayarak', 'den başlayarak'],
    start: ['başı', 'başında', 'başlangıcı'],
    middle: ['ortası', 'ortasında'],
    end: ['sonu', 'sonunda', 'sonuna'],
    beforeLast: ['sondan bir önceki', 'sondan ikinci'],
    half: ['yarı', 'yarısı', 'yarısında'],
    halfYear: ['yarıyıl', 'yarıyılı'],
    // Endings: "9'dan 17'ye", "pazartesiden cumaya kadar". Days are written "9'undan 17'sine".
    to: ["'dan", "'den", "'tan", "'ten", 'dan', 'den', 'ile'],
    and: ['ve', 'ile'],
    latest: ['en geç'],
    since: ['beri', "'dan beri", "'den beri", "'tan beri", "'ten beri", 'dan beri', 'den beri'],
    until: ['kadar', "'a kadar", "'e kadar", "'ya kadar", "'ye kadar", 'dek'],
    minutesPast: ['geçe', 'geçiyor'],
    minutesTo: ['kala', 'var'],
    nthWorkday: ['ig'],
    quarterMark: ['ç'],
    at: ['saat'],
    on: ["'de", "'da", "'te", "'ta"],
    filler: [
      "'yi", "'yı", 'günü', 'gününe', 'ayı', 'ayına', 'ayında', 'yılı', 'yılına', 'yılında', 'tarihi', 'tarihinde', 'tarihleri', 'de', 'da', "'a", "'e", "'ya", "'ye", "'ın",
      "'in", "'un", "'ün", "'nın", "'nin", 'kadar', "'a kadar", "'e kadar", "'ya kadar", "'ye kadar", 'arası', 'arasında', 'içinde', 'dan', 'den', "'dan", "'den", "'tan", "'ten",
    ],
  },
  dayParts: {
    morning: ['sabah', 'sabahı', 'sabaha', 'sabahleyin', 'öğleden önce'],
    noon: ['öğlen', 'öğle', 'öğleyin', 'öğlene'],
    afternoon: ['öğleden sonra'],
    evening: ['akşam', 'akşamı', 'akşama'],
    night: ['gece', 'gecesi'],
    midnight: ['gece yarısı'],
  },
  minutes: { buçuk: 30, buçukta: 30, buçuğa: 30 },
  numbers: [
    ['bir'], ['iki'], ['üç'], ['dört'], ['beş'], ['altı'], ['yedi'], ['sekiz'], ['dokuz'], ['on'], ['on bir', 'onbir'], ['on iki', 'oniki'], ['on üç', 'onüç'], ['on dört', 'ondört'], ['on beş', 'onbeş'], ['on altı', 'onaltı'], ['on yedi', 'onyedi'], ['on sekiz', 'onsekiz'], ['on dokuz', 'ondokuz'], ['yirmi'],
    ['yirmi bir'], ['yirmi iki'], ['yirmi üç'], ['yirmi dört'], ['yirmi beş'], ['yirmi altı'], ['yirmi yedi'],
    ['yirmi sekiz'], ['yirmi dokuz'], ['otuz'], ['otuz bir'],
    ...largerNumbers(
      ['otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'],
      ['bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'],
      (ten, unit) => `${ten} ${unit}`, 'yüz',
    ),
  ],
  ordinals: [['ilk', 'birinci'], ['ikinci'], ['üçüncü'], ['dördüncü'], ['beşinci']],
  ordinalSuffixes: ["'inci", "'ıncı", "'üncü", "'uncu", "'nci", "'ncı", "'si", "'sı", "'i", "'ı", "'ü", "'u", "'inde", "'ında", "'ünde", "'unda", "'sinde",
    "'sında", "'inden", "'ından", "'ünden", "'undan", "'sinden", "'sından", "'ine", "'ına", "'üne", "'una", "'sine", "'sına"],
  ordinalDot: true,
  shortcuts: {
    'haftanın geri kalanı': 'bugün - eow', 'ayın geri kalanı': 'bugün - eom',
    'yılın geri kalanı': 'bugün - eoy', 'günün geri kalanı': 'şimdi - eod',
    ...ablatives(), ...hourForms(), haftaya: 'gelecek hafta', 'gelecek haftaya': 'gelecek hafta', 'bu gece': 'bugün gece', 'bu sabah': 'bugün sabah', 'yarım saat': '30 dakika',
    'çeyrek saat': '15 dakika', başından: 'başı dan', sonundan: 'sonu dan', ortasından: 'ortası dan', 'haftaya bugün': '7 gün sonra',
    seneye: 'gelecek yıl', yılbaşı: '1 ocak', 'yılbaşından beri': 'yılın başından beri', 'bu hafta içi': 'bu hafta pazartesiden cumaya',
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
    'gelecek çeyrek başı', 'yıl başı', 'gelecek yıl başı', 'geçen ay sonu', '{month} sonu', '{month} başı', '{month} ortası',
    'gelecek ayın ilk {weekday} günü', 'ayın son {weekday} günü', 'ayın son iş günü', 'gelecek ayın son iş günü',
    'gelecek ayın ilk iş günü', 'önceki iş günü', 'geçen hafta sonu', 'geçen çeyrek',
    'ayın son günü', 'gelecek ayın ilk günü', 'önümüzdeki {weekday}', 'önümüzdeki hafta', 'bir gün sonra',
    'bir hafta sonra', 'bir ay sonra', 'bir yıl sonra', 'bir saat sonra', 'yarım saat sonra', 'bir gün', 'bir hafta',
    'bir ay', 'bir yıl', 'bir gün önce', 'bir hafta önce', 'bir ay önce', 'bir yıl önce', 'bir saat önce', '{n} saat önce', '{n} dakika önce', 'haftaya {weekday}', 'haftaya bugün',
    '{n} gün içinde', '{n} hafta içinde', '{n} ay içinde', 'ay ortası', 'hafta başı', 'yıl başı', 'gelecek ayın başı', 'gelecek haftanın başı', 'gelecek ayın sonu',
  ],
  rangePhrases: [
    'bu hafta', 'son 7 gün', 'bu ay', 'son {n} gün', 'geçen hafta', 'geçen ay', 'son 30 gün', 'gelecek hafta',
    'gelecek 7 gün', 'gelecek ay', 'gelecek {n} gün', 'bu çeyrek', 'geçen çeyrek', 'gelecek çeyrek', 'bu yıl',
    'geçen yıl', 'gelecek yıl', 'ytd', 'mtd', 'qtd', 'son {n} hafta', 'son {n} ay', 'son {n} yıl',
    'gelecek {n} hafta', 'gelecek {n} ay', 'bu hafta sonu', 'gelecek hafta sonu', 'geçen hafta sonu',
    '{weekday} - {until}', 'Ç1', 'Ç2', 'Ç3', 'Ç4', '{month}',
    'pazartesiden cumaya', 'salıdan cumaya', 'çarşambadan cumaya', 'perşembeden cumaya', 'cumadan pazara',
    'cumartesiden pazara', 'cumaya kadar', 'pazartesiye kadar', 'ay sonuna kadar', 'yıl sonuna kadar',
    'pazartesiden beri', 'dünden beri', 'önümüzdeki hafta sonu', 'önümüzdeki {n} gün',
    'önümüzdeki {n} hafta', 'önümüzdeki {n} ay', "9'dan 17'ye", 'gelecek haftaya kadar', 'yılın ilk yarısı', 'yılın ikinci yarısı', 'haftanın geri kalanı', 'ayın geri kalanı', 'yılın geri kalanı', 'günün geri kalanı',
  ],
  continuations: {
    ...monthContinuations(),
    bugünden: ['cumaya', 'yarına', 'pazara', 'pazartesiye', 'gelecek cumaya', 'ay sonuna', 'yıl sonuna', 'gelecek haftaya'],
    yarından: ['cumaya', 'pazara', 'pazartesiye', 'gelecek cumaya', 'ay sonuna', 'yıl sonuna'],
  },
  messages: {
    invalid: 'Bu bir tarih değil.',
    invalidRange: 'Bu bir tarih aralığı değil.',
    impossible: 'Böyle bir tarih yok.',
    wrongWeekday: 'Haftanın günü bu tarihle uyuşmuyor.',
    reversed: 'Bitiş, başlangıçtan önce.',
    noTime: 'Saat olmadan bir tarih girin.',
    noRange: 'Tek bir tarih girin.',
    required: 'Bir tarih girin.',
    requiredRange: 'Bir tarih aralığı girin.',
    tooEarly: 'En erken tarih: {limit}.',
    tooLate: 'En geç tarih: {limit}.',
  },
});
