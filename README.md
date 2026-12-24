# Date Shortcuts

Turns `next fri 5pm`, `last 7 days` or `in 3 Tagen` into dates, and completes them while they are typed.

- **Completion that can be trusted.** Every suggestion is run through the parser before it is offered, so none of them can be invalid. Typing mistakes are forgiven.
- **Dates and ranges**, with or without a time: `mon - fri`, `last 7 days`, `since March`, `tomorrow 9 - 5pm`.
- **Eight languages** (English, German, Spanish, French, Italian, Dutch, Portuguese, Turkish), the conventions of their regions, and [a short way to add yours](#your-own-language).
- **Correct.** Time zones, daylight saving, holidays, limits, impossible dates. What cannot be a date is an error that says where the problem is, never a guess.
- **An input element**, accessible and ready for forms: `<date-shortcut-input>`.
- No dependencies. Runs in browsers and in Node.js 18 and newer, as ES modules and as CommonJS.

```bash
npm install date-shortcut-parser
```

## Quick start

In a page, after `import 'date-shortcut-parser/element'` in a script of yours, or without a bundler after `<script type="module" src="https://cdn.jsdelivr.net/npm/date-shortcut-parser@2/dist/element.js"></script>`:

```html
<label for="due">Due</label>
<date-shortcut-input id="due" name="due" min="today" required></date-shortcut-input>
```

It takes whole days. With `mode="datetime"` it takes `next fri 5pm` as well, and with `mode="range"` it takes `mon - fri`.

In code:

```ts
import { createDateShortcuts } from 'date-shortcut-parser';

const dates = createDateShortcuts({ locale: 'en-GB', timeZone: 'Europe/London' });

dates.parse('next fri 5pm').date;      // a Date
dates.parse('next fri 5pm').iso;       // '2024-05-24T17:00'

const { start, until } = dates.parseRange('last 7 days');
// start.date <= x && x < until

dates.suggest('next f')[0];
// { text: 'next friday', completion: 'riday', label: 'Fri, 24 May 2024', hint: 'in 9 days', result: { … } }
```

`npm run demo` in this repository serves a page to try it all out, at the address that it prints.

## What you can type

The examples assume that today is Wednesday, May 15, 2024, 10:00, and use the default locale, American English. Upper case, accents and extra spaces never matter. All tables in this section are checked by the tests.

### Relative dates

| Input | Result |
| :--- | :--- |
| `today`, `t` | 2024-05-15 |
| `tomorrow`, `tom`, `tmr` | 2024-05-16 |
| `day after tomorrow` | 2024-05-17 |
| `+3d`, `3 days`, `in three days`, `within 3 days` | 2024-05-18 |
| `2 weeks ago`, `-2w` | 2024-05-01 |
| `+1y -2m`, `+1y - 2 months` | 2025-03-15 |
| `a week from friday` | 2024-05-24 |
| `3 days before end of month` | 2024-05-28 |
| `day after friday`, `saturday before may 24` | 2024-05-18 |
| `+2h`, `in 2 hours` | 2024-05-15T12:00 |
| `in 1 hour 30`, `1h30m`, `in an hour and a half` | 2024-05-15T11:30 |
| `a couple of weeks ago` | 2024-05-01 |
| `weekend after next`, `first weekend of june` | 2024-06-01 |

A sign counts until the next one, so `-1y 2m` goes back a year and two months. After hours, `m` means minutes: `+1h30m`. Amounts are applied from left to right.

| Unit | Short forms |
| :--- | :--- |
| year, quarter, month | `y`, `q`, `m` |
| week, day | `w`, `d` |
| workday | `bd` |
| hour, minute | `h`, `min` |

### Weekdays, weeks and months

| Input | Result |
| :--- | :--- |
| `fri`, `friday` | 2024-05-17 |
| `next fri` | 2024-05-24 |
| `last fri` | 2024-05-10 |
| `fri 13` | 2024-09-13 |
| `next friday, may 24` | 2024-05-24 |
| `last march 15` | 2024-03-15 |
| `next week`, `next week sunday` | 2024-05-19 |
| `march` | 2025-03-01 |
| `next month`, `start of next month` | 2024-06-01 |
| `eom`, `end of month` | 2024-05-31 |
| `15th of next month` | 2024-06-15 |
| `first monday of june` | 2024-06-03 |
| `last friday of the month`, `last friday before june 1` | 2024-05-31 |
| `second to last friday of may` | 2024-05-24 |
| `mid june` | 2024-06-15 |
| `q3`, `2024 q3`, `3q24` | 2024-07-01 |
| `last q4` | 2023-10-01 |
| `w30`, `2024-W30` | 2024-07-22 |

`sow`, `som`, `soq` and `soy` are the start of the week, month, quarter and year, and `eow`, `eom`, `eoq`, `eoy` the end. They work in every language. Numbered weeks are ISO weeks.

### Workdays

| Input | Result |
| :--- | :--- |
| `+3bd`, `3 workdays` | 2024-05-20 |
| `next workday` | 2024-05-16 |
| `2wd` | 2024-05-02 |
| `-1wd`, `last workday of the month` | 2024-05-31 |
| `6/1.`, `eom +1d.` | 2024-05-31 |

`2wd` is the second workday of the month and `-1wd` the last. A dot at the end moves a weekend or [holiday](#options) to the closest workday. Where a dot belongs to the date or to an abbreviation, as in the German `1.6.` and `Sa.`, it takes a second one.

### Dates and times

| Input | Result |
| :--- | :--- |
| `5/17`, `5/17/2024`, `5/17/24` | 2024-05-17 |
| `may 17`, `17 may 2024`, `17th of may`, `17-may-24` | 2024-05-17 |
| `17` | 2024-05-17 |
| `2024-05-17`, `20240517` | 2024-05-17 |
| `5pm`, `17:00`, `1700`, `at 5` | 2024-05-15T17:00 |
| `tomorrow 9:30am`, `9:30 tomorrow` | 2024-05-16T09:30 |
| `fri noon` | 2024-05-17T12:00 |
| `tonight` | 2024-05-15T20:00 |
| `tonight at 9`, `9 in the evening` | 2024-05-15T21:00 |
| `half past 5`, `5:30`, `at 5 30`, `1730 hours` | 2024-05-15T17:30 |
| `eod` | 2024-05-15T23:59 |

`3/5` is March 5 in the United States and May 3 in most other places. The region decides, and nothing is swapped behind your back: `17/5` is an error in the locale `en`, for which completion offers `5/17`.

### Ranges

| Input | Result |
| :--- | :--- |
| `mon - fri`, `monday to friday`, `mon..fri` | 2024-05-20/2024-05-24 |
| `mon - fri last week`, `last week mon - fri` | 2024-05-06/2024-05-10 |
| `the 5th to the 10th of next month` | 2024-06-05/2024-06-10 |
| `last 7 days` | 2024-05-09/2024-05-15 |
| `next 7 days`, `within the next week` | 2024-05-15/2024-05-21 |
| `this month` | 2024-05-01/2024-05-31 |
| `last quarter` | 2024-01-01/2024-03-31 |
| `ytd` | 2024-01-01/2024-05-15 |
| `since monday` | 2024-05-13/2024-05-15 |
| `until eom`, `by eom` | 2024-05-15/2024-05-31 |
| `may 13 - 17`, `13-17 may` | 2024-05-13/2024-05-17 |
| `30 days ago to 7 days ago` | 2024-04-15/2024-05-08 |
| `12/28 - 1/3` | 2024-12-28/2025-01-03 |
| `jun 1 .. +2w` | 2024-06-01/2024-06-15 |
| `in 3 to 5 days`, `3-5 days` | 2024-05-18/2024-05-20 |
| `last hour` | 2024-05-15T09:00/2024-05-15T10:00 |
| `first 3 days of june` | 2024-06-01/2024-06-03 |
| `last week of june`, `last 7 days of june` | 2024-06-24/2024-06-30 |
| `week of may 20` | 2024-05-19/2024-05-25 |
| `week starting may 20`, `week beginning monday` | 2024-05-20/2024-05-26 |
| `week of may 13`, `week of the 13th` | 2024-05-12/2024-05-18 |
| `first half of june` | 2024-06-01/2024-06-15 |
| `h2`, `second half of the year` | 2024-07-01/2024-12-31 |
| `within 2 weeks` | 2024-05-15/2024-05-29 |
| `june 3 for 2 weeks`, `from june 3 2 weeks` | 2024-06-03/2024-06-16 |
| `for 3 days` | 2024-05-15/2024-05-17 |
| `week ending friday` | 2024-05-11/2024-05-17 |
| `quarter ending june 30` | 2024-04-01/2024-06-30 |
| `the week before june 5` | 2024-05-29/2024-06-04 |
| `this and next week` | 2024-05-12/2024-05-25 |
| `sat and sun` | 2024-05-18/2024-05-19 |
| `2 weeks starting monday` | 2024-05-20/2024-06-02 |
| `rest of the month` | 2024-05-15/2024-05-31 |
| `now until 5pm` | 2024-05-15T10:00/2024-05-15T17:00 |
| `tomorrow 3pm for 1 hour` | 2024-05-16T15:00/2024-05-16T16:00 |
| `9am - 5pm`, `9 to 5` | 2024-05-15T09:00/2024-05-15T17:00 |
| `tomorrow from 9 to 5`, `9 - 5pm tomorrow` | 2024-05-16T09:00/2024-05-16T17:00 |
| `9-5 friday`, `friday 9-5` | 2024-05-17T09:00/2024-05-17T17:00 |
| `9-5 june 3`, `3 june from 9 to 5pm` | 2024-06-03T09:00/2024-06-03T17:00 |
| `10pm - 2am`, `10-2am` | 2024-05-15T22:00/2024-05-16T02:00 |
| `10pm - 2am friday` | 2024-05-17T22:00/2024-05-18T02:00 |
| `5pm - tomorrow 9am` | 2024-05-15T17:00/2024-05-16T09:00 |

`wtd`, `mtd`, `qtd` and `ytd` are the week, month, quarter and year to date. Single dates and periods are ranges too: `tomorrow` is one day long.

### Where people disagree

Some phrases have no single right meaning. These are the choices made here:

- **`next friday` is the Friday of next week**, not the one in two days. `friday` alone is the closest one ahead, and so is `coming friday`. `this friday` is the one of this week, or of the next one if it has passed. `last friday` is the latest one before today.
- **Open dates are ahead.** `march`, `5/3`, `q1` or `friday` mean the next one, today included. Use the option [`prefer`](#options) for forms that ask about the past, such as a date of birth. What has already begun but is not over counts as ahead: `week of may 13`, and `3 weeks after may 1`, which is May 22. Only a length of a few months can reach back like that: `a year from june 1` is June 1 of next year.
- **Parts of the current month are in this month**, even if they are over: `start of may` and `first week of may` are in 2024, while `may 6` is in 2025.
- **`last 7 days` includes today**, and so does `next 7 days`. `last week` is the week before this one, but `past week` and `in the last week` are the last seven days, and `within the next week` the next seven.
- **`3 calendar months` and `2 full weeks`** leave out the current one: `last 2 full weeks` ends with last Saturday, and `last 2 weeks` today. `all of may` and `the whole week` are those periods.
- **`7 days`** are the next ones for `parseRange`, today included, or the last ones with `prefer: 'past'`. For `parse`, and in `+7d`, it is a single day.
- **The first week of a month** is its first seven days, whatever day it begins on. The first week of a year is the ISO week 1, which may begin in December.
- **A period next to a range** is about both halves: `mon - fri next week`, `june to august next year`. `friday to monday next week` still begins this Friday.
- **`2 weeks starting monday`** is a range. Where a single date is expected, it is the day after its end.
- **`the 2 weeks before june 5`** are a range of 14 days up to June 4, and `2 weeks before june 5` is a single day.
- **`july 4th weekend`** is the weekend closest to July 4, and `weekend of dec 25` works the same way. `june 1st weekend` and `may 3rd weekend` are the first and the third one of the month.
- **`monday 2 weeks ago`** is the Monday closest to that day, and so are `friday in 3 months` and `friday in 10 days`. `friday in 2 weeks` counts from the coming Friday, as `2 weeks from friday` does. `may 10 a year ago` is about last year.
- **`m` means months**, except next to a time: `+3m`, but `+1h30m`, `5pm +30m`, `now-15m` and `9am for 45m`. `min` always means minutes.
- **Four digits are a day** if they can be one: `0930` is September 30, `1730` is a time, and so are `mon 0930` and `in 3 days 0930`. Completion offers `09:30` as well.
- **Hours without am or pm** are in the afternoon from 1 to 6 where people use am and pm: `tomorrow at 5` is 17:00. `05:00` and `5am` are in the morning, and other locales always count to 24.
- **A number after a weekday** is the day of the month if that weekday falls on it within five weeks: `fri 17`. If not, it is an hour where it can be one: `fri 5` is Friday at 17:00. `fri at 17` is always an hour. The same goes for the end of a range: `now until fri 24` ends on the 24th, and `mon 9am - fri 17` at 17:00. In other languages than English, it is always the day: `Freitag 13` and `vendredi 13` are the next one, however far away.
- **Two numbers after a weekday** are hours if they can be: `mon 9-11`. In locales with am and pm, they go up to 12, so there `fri 17-19` are days.
- **After a period is after its end**: `day after the weekend` is Monday, and `3 days after next week` counts from its last day. `3 days from next week` counts from its first.
- **`until june` includes June**, and `until friday` includes Friday. `by june` ends on its first day, but `no later than june` on its last.
- **A night belongs to the day it begins on**: `night from friday to saturday` and the German `in der Nacht zum Samstag` are on Friday, `tonight at 1` and `friday night at 1am` are early the next morning, `10pm - 2am friday` ends on Saturday (but `5pm - 9am friday` on Friday), and `tonight at midnight` is the end of today. `tomorrow 2 at night` is early tomorrow.
- **`9-5` is a range for `parseRange`** where dates have slashes or dots. Where they have dashes, as in Dutch, it is May 9.
- **`9 to 5` is a working day**, from 9:00 to 17:00, also where people count to 24. `9 to 17` are days of the month unless there is an hour or a day next to them.
- **`mon - fri 9 to 5`** is an error, because those are five ranges and not one. `3 to 7 june at noon` begins with the 3rd and ends at noon on the 7th.
- **`within 2 weeks`** is everything until then for `parseRange`, and the last day of it for `parse`. `within the week` and `by this month` are what is left of the current one.
- **`week of may 21 to 24`** is about those four days, while `week of may 21` is the whole week.
- **`H1`** is the first half of the year. In French that is `S1`, and `S2` the second one; `S3` and `S01` are weeks.
- **The first half of a month** ends on the 15th, and `mid june` is that day too. `middle of the week` is Wednesday, or whatever is in the middle of the workdays.
- **Amounts in a range** count from its start: `jun 1 .. +2w`. If the start is an amount too, both count from today: `-7d .. +7d`.
- **A time without a day** is today, even if it has passed.
- **`2 hours` counts from now**, like `in 2 hours`, so `2 hours tomorrow` is an error. `tomorrow at 2` is a time.
- **`12 in the morning` is noon**, and so are its translations, such as `12 de la mañana`. `12am` is midnight.
- **Midnight is where a day begins**: `friday midnight` is the first moment of Friday.
- **A number after a month and a day** is a year if it has two digits: `may 17 24`. `may 17 at 10` is an hour. After a comma it has to be close to this year, because `may 17, 18` are two days, which is an error.
- **A number after a month** is a day in English: `oct 25`. In languages that write the day first, it is a year if it is one of the next: `Okt 25` is October 2025, and `Mai 20` is May 20.
- **The same twice** is as long as it can be: `saturday to saturday` is a week, `next saturday to saturday` as well, `8 to 8` twelve hours, and `noon to noon` a day.
- **`next` and `following` at the end of a range** differ: `june 3 to the following friday` ends on June 7, while `next friday` counts from today and is before June 3, so `june 3 to next friday` is an error.
- **Since or from?** The Italian `da` and the Spanish `desde` mean both. `da lunedì` is since Monday. A day that is still to come needs an end: `dal 1 giugno al 5 giugno`. `since 9` is nine o'clock, like `until 9`, where people use am and pm; the day is `since the 9th`.
- **Until which nine?** Where people count to 24, `bis um 9` and `hasta las 9` at ten in the morning are until 21:00, because people often say it like that. Written like a time, as in `bis 9 Uhr`, `hasta las 9:00` or `jusqu'à 9h30`, it is the next morning.
- **Counting months stays within the month**: `1/31 +1m` is the last day of February.
- **Half a day is 12 hours**, and half a week is rounded up to four days: `1.5 weeks` is 11 days from now. Other parts of a day are an error, as in `1.3 weeks`.
- **`june 5 - june 3` is an error**, since it is more likely a mistake than a range of a year. Between two months, `june 5 - may 3` ends next year.
- **`10 next month` is a day**, the 10th, and so is `5 last month`. `next 10 months` and `10 calendar months` are periods.
- **`for` before a day changes nothing**: `for friday` is that Friday, while `for 3 days` is a range.

## Completion

`suggest(input, { limit })` returns up to 8 suggestions for a single date, the best first, and `suggestRange` does the same for ranges. An empty input gives a useful start. Each suggestion has:

| Property | |
| :--- | :--- |
| `text` | The completed input, with the accents that were left out. |
| `completion` | The part of `text` that is not typed yet, to show behind the cursor. Empty if `text` does not continue the input, as when a typing mistake was corrected. Such a suggestion is a guess: offer it, but let people choose it themselves. |
| `label` | The date, written out: `Fri, May 24, 2024`. |
| `hint` | How far away it is, `in 9 days`, or how long a range is, `7 days`. |
| `result` | What `parse(text)` or `parseRange(text)` returns. |

It usually takes one to five milliseconds on a desktop computer, and rarely more than 20, so there is no need to delay it.

## The input element

`import 'date-shortcut-parser/element'` registers `<date-shortcut-input>`. It is a form control like the built-in ones: it has a `name` and a `value`, works with `<label>`, `<fieldset disabled>`, reset and validation, and submits with Enter. In TypeScript its type is `DateShortcutInputElement`, and `DateShortcutInputProps` is what can be set on it. It brings all eight languages, about 107 kB minified and gzipped.

| Attribute | |
| :--- | :--- |
| `mode` | `date` (default), `datetime` (a day without a time gets `default-time`, or 00:00), `range` for ranges of days, or `datetime-range` for ranges with or without hours. |
| `value` | The initial value: an ISO date or any shortcut, such as `today`. A shortcut is resolved once and keeps its date from then on. |
| `locale` | Default: the closest `lang` attribute, followed when it changes, or English if that language is not available. |
| `time-zone`, `prefer`, `min`, `max`, `default-time` | See [options](#options). |
| `name`, `form`, `required`, `disabled`, `readonly`, `autofocus`, `placeholder`, `title`, `aria-label`, `aria-labelledby`, `aria-describedby` | As usual. Without a label, the `title` names the field, and otherwise it describes it. In a modal `<dialog>`, browsers may focus something else first; call `focus()` after `showModal()`. |
| `autocomplete`, `inputmode`, `enterkeyhint` | For the browser and the keyboard on the screen. `autocomplete` is `off` by default, so that the browser does not cover the suggestions with its own. It is a property too. |

Shortcuts in `value`, `min`, `max` and your own `shortcuts` may be in English on any page, whatever its language: `min="today"` works in a German field as well. If the field follows the language of the page, English also wins where a text means something in both languages: `dec 25` is Christmas in French too, where it would be December 2025. Dates in numbers alone are read as people there write them: `5/3` is March 5 on a French page. With a `locale`, that language wins. What people type is only read in the language of the field.

Attributes have a property of the same name, such as `timeZone` for `time-zone` and `readOnly` for `readonly`. There are also:

| Property | |
| :--- | :--- |
| `value` | `2024-05-17`, `2024-05-17T17:00`, `2024-05-13/2024-05-17` or an empty string. Can be set to any shortcut; one that cannot be read leaves the field empty, with a warning in the console. Without a time or a range in `mode`, only the day or the start of a value is used, until `mode` allows more. A value with a `Z` or an offset is converted to the time zone of the field. While something is typed, it stays what it was. Setting it to the same value again does nothing, so that a framework can do so whenever it renders. |
| `defaultValue` | The attribute `value`, to which a reset of the form returns. A page that keeps the value in a state of its own, as with the bindings for React and Lit [below](#in-a-framework), gets that state back instead. Vue's `v-model` does not, just as with an `<input>`: set the state when you reset the form. |
| `clear()` | Empties the field, including a text that is not a date, for which `value` is empty already. |
| `result` | The complete [result](#results) or `null`. |
| `valueAsDate` | The date, or the start of the range, as a `Date`. Read-only. A day begins at midnight in the time zone of the field, unlike in `<input type=date>`, where that is midnight in UTC. To store or send a day, use `value`: `toISOString()` can name the day before. |
| `validity`, `validationMessage`, `willValidate`, `checkValidity()`, `reportValidity()`, `setCustomValidity(message)`, `select()` | As in the built-in fields. A message of your own comes before those of the field. |
| `form` | The form that the field belongs to. Can be set to the id of one, as the attribute. |
| `options` | Options without an attribute: `{ shortcuts, holidays, weekend, … }`, and `locale` for a [language of your own](#your-own-language). Setting equal ones again does nothing. Functions are equal if they are the same, so keep them outside of what renders again and again. |
| `suggestion` | The highlighted suggestion or `null`. |
| `dates` | The engine behind the field. |

`input` and `change` fire when the value changes because a date was chosen, corrected or removed, not on every key. That includes a text that was rejected and becomes a date because `min` has changed. If a script submits the form before that, the field first takes what the text says. A text that is no date leaves `value` empty: where the browser does not check the form, as with `novalidate`, ask `checkValidity()` before you use the value. `preview` fires when another suggestion is highlighted; use it to show the date in a calendar next to the field.

| Key | |
| :--- | :--- |
| ↓ ↑ | Open the list and move in it. If there is a date in the field, the first press only opens it, and so does Alt+↓. |
| → or End, at the end of the text | Accept the completion and go on typing. |
| Enter, Tab | Choose what is highlighted. Tab also moves on. |
| Escape | Close the list, then go back to the last date. |

The field never takes a date that nobody asked for. While you type, a suggestion is only highlighted if it continues your text. A corrected typing mistake is offered in the list, but it has to be chosen: with a click, with the arrow keys, or with Enter twice. Clicking elsewhere takes what the arrow keys have highlighted, or else the text exactly as it is. If that is not a date, or not an allowed one, it stays in the field, with a message in the language of the locale.

A date in the field can be edited in place. Changing the 24 in `Fri, May 24, 2024` to 25 is enough; the field corrects the weekday, which it wrote itself. If the year is deleted on the way, as in `Fri, May 25`, it stays the same, unless the date would be over by now and was not before.

Style it with the custom properties `--date-shortcut-accent`, `-accent-text`, `-background`, `-text`, `-muted`, `-border`, `-error` and `-radius`, and with `::part()`: `field`, `input`, `ghost`, `hint`, `list`, `option`, `option-text`, `option-typed`, `option-label`, `option-hint`, `message`. The completion behind the text, `ghost`, takes its font and padding from `input`. By default it follows the font and the color scheme of the page, so a dark page needs `color-scheme: dark`. Set `-accent-text` along with `-accent`, because its default is light on light pages and dark on dark ones.

The field is 20em wide, 25em for ranges and for dates with a time, and 31em in the mode `datetime-range`. It shrinks where there is less room. With `display: block`, and in a grid or a column of a flexbox, it is as wide as its container. A `width` works as for any other element.

It also works on right-to-left pages. The element needs a browser from 2023 or later. Importing it on a server is safe and does nothing. To register it under another name, import `defineDateShortcutInput` and call it with that name.

### In a framework

It is an ordinary element, so there is nothing to install. The property `value` can be bound to state in both directions. A text that is rejected leaves `value` empty, and `change` tells you so if there was a date before. Because of that, setting an empty value does not remove such a text: a button that empties the field calls `clear()`. `preview` does not bubble, so listen to it on the element itself.

**React 19**, which is the first version that knows custom elements: `onChange`, `onpreview` in lower case, and properties as props: `options={{ weekStart: 1 }}`.

```tsx
<date-shortcut-input value={due} min="today" onChange={(event) => setDue(event.currentTarget.value)} />
```

Update the state in `onChange`, also if you refuse a value: React does not put the old one back by itself.

If the page is rendered on a server, or the element is defined after React has rendered, React writes attributes instead of properties. That is enough for everything but `options` and `onpreview`. During development, React may warn about `defaultValue` there, but it works. Set the other two through a `ref`:

```tsx
<date-shortcut-input
  ref={(element) => {
    if (!element) return;
    element.options = { weekStart: 1 };
    const show = () => setShown(element.suggestion);
    element.addEventListener('preview', show);
    return () => element.removeEventListener('preview', show);
  }}
/>
```

For TypeScript, tell JSX about the element once:

```tsx
import type { DateShortcutInputElement, DateShortcutInputProps } from 'date-shortcut-parser/element';
import type { HTMLAttributes, RefAttributes } from 'react';

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'date-shortcut-input': DateShortcutInputProps & HTMLAttributes<DateShortcutInputElement> & RefAttributes<DateShortcutInputElement>;
    }
  }
}
```

**Vue 3**: `<date-shortcut-input v-model="due">`. Tell the Vue plugin in the configuration of Vite that it is no component of Vue:

```ts
vue({ template: { compilerOptions: { isCustomElement: (tag) => tag === 'date-shortcut-input' } } });
```

**Angular**: `<date-shortcut-input [value]="due" (change)="due = $any($event.target).value">`, with `CUSTOM_ELEMENTS_SCHEMA` in the `schemas` of the component.

**Lit**: `<date-shortcut-input .value=${due} @change=${…}>`.

## Reference

### Options

`createDateShortcuts(options)` takes:

| Option | |
| :--- | :--- |
| `locale` | A tag such as `de` or `en-GB`, or a locale object. Default: `en`. |
| `timeZone` | Where "today" and all times are, as an IANA name. Default: that of the system. |
| `now` | A date, a number, or a function that returns one. Default: the clock. |
| `prefer` | Which date an open input means: `future` (default), `past`, `nearest`, or `current` for the one in the current week, month or year. |
| `min`, `max` | Limits, as ISO dates or shortcuts: `today`, `+1y`. Relative ones move with the time. A function that returns one is called every time. If only the past or only the future is allowed, open dates are there, whatever `prefer` says: with `max: 'today'`, `march` is the last one, and `mon - fri` the last five that are over. If they are in another year, `may 17` is the one of that year. A limit on today also cuts off periods: with `max: 'today'`, `this week` ends today. |
| `defaultTime` | Time for dates without one: `09:00`. Without it they have none. Ranges ignore it. |
| `allowTime` | `false` accepts dates only. |
| `shortcuts` | Your own words: `{ payday: '25th.', xmas: 'dec 25' }`. They can refer to each other and are suggested first. A function gets `{ today }`, an ISO date, and returns the text. |
| `holidays` | Days off, as ISO dates or as a function of one. |
| `weekend` | Days of the week without work, 0 = Sunday. Default: `[6, 0]`. |
| `weekStart` | First day of the week. Default: that of the region. |
| `checkWeekday` | `false` ignores a weekday that does not match its date: `Mon, May 24, 2024`. |
| `snap` | Where a dot at the end moves a day off: `nearest` (default), `next`, `previous`. |
| `dayParts` | Times for `morning` (09:00), `noon`, `afternoon` (15:00), `evening` (18:00), `night` (20:00), `midnight` and `endOfDay` (23:59). |

Mistakes in the options throw a `RangeError` or `TypeError` right away, and so does an option that does not exist.

### Methods

| Method | |
| :--- | :--- |
| `parse(input)`, `parseRange(input)` | Return a [result](#results) or throw a [`DateShortcutError`](#errors). |
| `safeParse(input)`, `safeParseRange(input)` | Return `{ ok: true, value }` or `{ ok: false, error }`. |
| `suggest(input, { limit })`, `suggestRange(…)` | See [completion](#completion). |
| `format(result, { style })` | Writes a result in the language of the locale, `short` or `long`, so that it can be read back. Years before 1900 and after 2199 can be an exception: `Mar 7, 1000` is a time. So is an hour that happens twice, of which the text does not say which one it is; `iso` does. |
| `hint(result)` | `in 9 days`, `7 days`. |
| `with(options)` | A copy with some options changed. |

The methods are bound, so `const { parse } = createDateShortcuts()` works. `format` and `hint` also take results that were stored as JSON.

### Results

A date is `{ kind: 'date', date, iso, year, month, day, time, precision, timeZone }`. `date` is a `Date`: the exact moment, or the start of the day in `timeZone` if no time was given. In that case `time` is `null` and `iso` has no time either. `precision` tells `next week` (`week`) from `monday` (`day`).

A range is `{ kind: 'range', start, end, until, iso, timeZone }`. `start` and `end` are dates, and `end` is the last day that belongs to the range. `until` is the moment at which it is over, which is what queries need: `start.date <= x && x < until`.

The `iso` of every result is valid input for the same moment, so it is the right thing to store. It does not keep the `precision`: `next week` becomes the first day of that week. When clocks are set back and an hour happens twice, the `iso` of the second one has an offset: `2024-11-03T01:30-05:00`.

### Errors

`DateShortcutError` has a `code`, the `input`, and the `index` and `length` of the part that is wrong.

| Code | Example |
| :--- | :--- |
| `empty` | |
| `unknown_word` | `next fryday` |
| `syntax` | `today tomorrow`, `next` |
| `invalid_date`, `invalid_time` | `2/30`, `25:00` |
| `weekday_mismatch` | `Mon, May 17, 2024`, which is a Friday |
| `out_of_range` | `+9999y`: only the years 1 to 9999 are supported |
| `reversed_range` | `today - yesterday` |
| `unexpected_range` | `last 7 days` where a single date is expected |
| `time_not_allowed`, `too_early`, `too_late` | Depends on the options. The last two have a `limit`. |

Messages of errors are in English and meant for developers; `dates.locale.messages` has a few in the language of the locale.

## Languages

Built in are `en`, `de`, `es`, `fr`, `it`, `nl`, `pt` and `tr`. Add a region to get its conventions: `en` is American, `en-GB` puts the day first, counts to 24 and starts the week on Monday.

`createDateShortcuts` contains all languages, about 95 kB minified and gzipped. With `createFactory` only those you name end up in your bundle, about 75 kB for one:

```ts
import { createFactory } from 'date-shortcut-parser/core';
import { de } from 'date-shortcut-parser/locales/de';

const createDateShortcuts = createFactory(de);
```

### Your own language

A locale is a list of words. The names of months and weekdays, the order of dates, the clock and the first day of the week come from `Intl` unless you give them:

```ts
import { createDateShortcuts, defineLocale } from 'date-shortcut-parser';

const sv = defineLocale({
  tag: 'sv',
  units: { day: ['d', 'dag', 'dagar'], week: ['v', 'vecka', 'veckor'] },
  words: { today: ['idag'], tomorrow: ['imorgon'], next: ['nästa'], in: ['om'], to: ['till'], filler: ['på', 'den'] },
  phrases: ['idag', 'imorgon', '{weekday}', 'nästa {weekday}', 'om {n} {dag|dagar}'],
});

createDateShortcuts({ locale: sv }).parse('om 3 dagar');
```

There is no grammar to write: word order is left open. The input element says a few things of its own, such as what is wrong with an input; they are in English until you translate them with `messages`. Words that `Intl` puts into a date, such as the Swedish `kl.` before a time, are known already. In a few languages, such as Japanese, dates as `Intl` writes them cannot be read back; there, `format` writes `2024-05-17` instead. The same happens if your own names of months or weekdays leave out those that `Intl` uses, so list both. `phrases` is what completion offers, best first, and `rangePhrases` the same for ranges: `från {weekday} till {until}`, where `{until}` is a day that such a range is likely to end on. `{dag|dagar}` picks the singular or the plural; a language with more forms lists them in the order in which counting reaches them, as in the Polish `{tydzień|tygodnie|tygodni}` for 1, 2 and 5. Where a word decides about the form of the next one, `continuations` lists what can follow it, as in German: `{ vor: ['{n} Tagen', 'einer Woche'] }`. The type `Locale` documents every field, and `src/locales` has complete examples. A list or a field that does not exist throws a `TypeError`. A phrase that cannot be read with your words is never offered, so if one is missing from the suggestions, pass it to `parse` to see why. To add words to a built-in language, import it from `date-shortcut-parser` and spread it and its lists: `{ ...en, words: { ...en.words, tomorrow: [...en.words.tomorrow!, 'tomoz'] } }`.

## Coming from version 1

`DateShortcutParser` is gone, and so are its `Localization` objects.

```ts
// Before
new DateShortcutParser({ fromDate, defaultTime: '09:00', locale: 'de' }).parse('+1d');
// After
createDateShortcuts({ now: fromDate, defaultTime: '09:00', locale: 'de', timeZone: 'UTC', prefer: 'current' }).parse('+1d').date;
```

- Version 1 calculated in UTC. Now the time zone of the system is the default, so pass `timeZone: 'UTC'` if you relied on that.
- Dates without a year were in the current year. Now they are the next ones, unless you pass `prefer: 'current'`.
- `5` after a date is 17:00 in English, not 5:00.
- `2weekday` for `2wd` is gone, since `2 weekdays` are now two workdays from today. `2wd` and `-1wd` still work.
- Some words changed in other languages too. In German, `h` no longer stands for today, and `2 werktage` counts from today; `2wt` still is the second workday of the month. In French, `2jo` counts from today; the second workday of the month is `2e jour ouvré du mois`.
- `now` includes the time of day.

## Development

```bash
npm install
npm test               # the engine
npm run test:browser   # the element, in Chrome or Chromium
npm run typecheck
npm run build && npm run test:dist
npm run demo
```

The browser tests use an installed Chrome, or the Chromium that `CHROMIUM_PATH` points to.

An input goes through `lexer.ts` (words, with all their meanings), `grammar.ts` (all expressions they can form), `evaluate.ts` (the first one that makes sense) and `read.ts` (single dates and ranges). `suggest.ts` generates candidates and keeps those that survive this.

## License

MIT
