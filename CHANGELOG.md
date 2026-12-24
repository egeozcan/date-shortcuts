# Changelog

## Unreleased

A rewrite with a new API. The README explains how to [come from version 1](README.md#coming-from-version-1).

### Added

- Completion: `suggest` and `suggestRange` complete an input while it is typed, forgive typing
  mistakes, and offer nothing that the parser would not accept.
- Ranges: `parseRange` reads `mon - fri`, `last 7 days`, `since March`, `9 - 5pm`, `ytd` and more. Results
  have an exclusive end for queries.
- `<date-shortcut-input>`, an accessible form control with completion, from `date-shortcut-parser/element`. It takes
  dates, dates with a time, and ranges of days or hours. Dates can be edited in place, and `min="today"` works on
  pages in any language. It binds to state in React, Vue, Angular and Lit.
- Phrases next to the short forms, in any order: `next fri 5pm`, `3 days before end of month`,
  `first monday of june`, `in two weeks`, `w30`, `q3`, `tonight at 9`, `half past 5`, `17-may-24`,
  `first 3 days of june`, `2 weeks starting monday`, `in 2 and a half hours`, `9-5 friday`, `first half of june`,
  `mon - fri next week`, `weekend after next`, `within the next week`, `june 3 for 2 weeks`, `week ending friday`.
- Spanish, Italian, Dutch and Portuguese, regional conventions such as `en-GB`, and `defineLocale`,
  which takes whatever is missing from `Intl`.
- Time zones with daylight saving, holidays, other weekends, limits, own shortcuts, and `prefer` to
  choose between past and future dates.
- `format` and `hint` write results in the language of the locale.
- Errors have a `code` and the position of the part that is wrong. `safeParse` returns them.
- Entry points for the engine without languages (`/core`) and for each language (`/locales/de`).
- A CommonJS build next to the ES modules.

### Changed

- `createDateShortcuts(options)` replaces `new DateShortcutParser(options)`, and `parse` returns an
  object with the `date` and more, instead of a `Date`.
- The time zone of the system is the default, not UTC.
- Dates without a year are the next ones, not those of the current year. `prefer: 'current'` restores this.
- In 12-hour locales, hours from 1 to 6 without am or pm are in the afternoon.
- French `a` means years and no longer today.
- Two-digit years are within 50 years of today, not always in this century.
- Impossible dates such as `2/30` are errors instead of moving to the next month.
- Adding months and years stays within the month: `2/29/2024 +1y` is February 28, 2025.

### Removed

- `DateShortcutParser`, `Localization` and `datePatterns`. `defineLocale` replaces custom locales.
- The word `weekday` for `wd`, as in `2weekday`. `2 weekdays` are two workdays from today.
- German `h` for today. German `werktage` and French `jo` count workdays from today, as in `2jo`, instead of naming
  one of the month.

### Packaging

- CI runs the tests on Node 20, 22 and 24, the element in Chrome, and the built package on Node 18.
- The GitHub workflow publishes to npm with `--provenance`. `npm run release` on your own computer does not.
