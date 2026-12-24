import { createDateShortcuts, type DateResult, type RangeResult } from '../src/index';
import type { DateShortcutInputElement, DateShortcutInputMode } from '../src/element';
import '../src/element';

const LANGUAGES = ['en', 'en-GB', 'de', 'es', 'fr', 'it', 'nl', 'pt', 'tr'];
const DAY = 86_400_000;

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const field = byId<DateShortcutInputElement>('field');
const language = byId<HTMLSelectElement>('language');

for (const tag of LANGUAGES) {
  const name = new Intl.DisplayNames([tag], { type: 'language' }).of(tag) ?? tag;
  language.append(new Option(name[0]!.toLocaleUpperCase(tag) + name.slice(1), tag));
}

function el(tag: string, className = '', ...children: (Node | string)[]): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...children);
  return element;
}

/** Days as UTC midnights, so that daylight saving cannot get in the way. */
const dayOf = ({ year, month, day }: DateResult) => Date.UTC(year, month - 1, day);

function drawMonths(result: DateResult | RangeResult | null): void {
  const today = dayOf(createDateShortcuts().parse('today'));
  const [start, end] = !result ? [NaN, NaN] : result.kind === 'range' ? [dayOf(result.start), dayOf(result.end)] : [dayOf(result), dayOf(result)];
  // A long range shows its end; everything else is in the middle.
  const middle = new Date(result ? (end - start > 45 * DAY ? end : start) : today);
  const { tag, weekStart } = field.dates.locale;
  const format = (options: Intl.DateTimeFormatOptions, day: number) =>
    new Intl.DateTimeFormat(tag, { ...options, timeZone: 'UTC' }).format(day);

  byId('months').replaceChildren(...[-1, 0, 1].map((offset) => {
    const first = Date.UTC(middle.getUTCFullYear(), middle.getUTCMonth() + offset, 1);
    const count = new Date(Date.UTC(middle.getUTCFullYear(), middle.getUTCMonth() + offset + 1, 0)).getUTCDate();
    const blank = (new Date(first).getUTCDay() - weekStart + 7) % 7;
    const days = el('div', 'days');
    for (let i = 0; i < 7; i++) {
      // January 7, 2024 is a Sunday.
      days.append(el('i', '', format({ weekday: 'short' }, Date.UTC(2024, 0, 7 + weekStart + i))));
    }
    for (let i = 0; i < blank; i++) days.append(el('span'));
    for (let i = 0; i < count; i++) {
      const day = first + i * DAY;
      const classes = [
        [0, 6].includes(new Date(day).getUTCDay()) && 'off', day === today && 'today', day >= start && day <= end && 'in',
        (day === start || day === end) && 'end', day === start && 'first', day === end && 'last',
      ];
      days.append(el('span', classes.filter(Boolean).join(' '), String(i + 1)));
    }
    const title = el('h2', '', format({ month: 'long' }, first), ' ', el('span', '', format({ year: 'numeric' }, first)));
    return el('section', offset === 0 ? 'main' : '', title, days);
  }));
}

function drawFacts(result: DateResult | RangeResult | null): void {
  const facts = result
    ? [
        ['Value', result.iso],
        [result.kind === 'range' ? 'Length' : 'Distance', field.dates.hint(result)],
        ['Starts at', (result.kind === 'range' ? result.start : result).date.toISOString()],
        ...(result.kind === 'range' ? [['Over at', result.until.toISOString()]] : []),
      ]
    : [['Value', 'nothing yet']];
  byId('facts').replaceChildren(...facts.map(([name, value]) => el('div', '', el('dt', '', name!), el('dd', '', value!))));
}

function drawPhrases(): void {
  const { dates } = field;
  const options = { limit: 24 };
  const suggestions = field.mode.endsWith('range') ? dates.suggestRange('', options) : dates.suggest('', options);
  byId('phrases').replaceChildren(...suggestions.map(({ text, label }) => {
    const button = el('button', '', el('b', '', text), el('span', '', label)) as HTMLButtonElement;
    button.type = 'button';
    button.lang = dates.locale.tag;
    button.addEventListener('click', () => {
      field.value = text;
      draw();
      field.scrollIntoView({ block: 'center' });
      field.focus();
    });
    return button;
  }));
}

function draw(): void {
  const result = field.suggestion?.result ?? field.result;
  drawMonths(result);
  drawFacts(result);
}

field.addEventListener('preview', draw);
field.addEventListener('change', draw);
language.addEventListener('change', () => {
  field.setAttribute('locale', language.value);
  drawPhrases();
  draw();
});
document.querySelector('fieldset')!.addEventListener('change', (event) => {
  field.mode = (event.target as HTMLInputElement).value as DateShortcutInputMode;
  if (!field.value) field.value = field.mode.endsWith('range') ? 'eow - +2w' : '+3d';
  drawPhrases();
  draw();
});

field.value = 'today - +9d';
drawPhrases();
draw();
