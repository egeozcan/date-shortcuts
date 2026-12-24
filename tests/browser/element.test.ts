import type { Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { DateShortcutInputElement } from '../../src/element';
import type { DateShortcutsOptions } from '../../src/types';
import { launch, takeLog } from './browser';

let browser: Awaited<ReturnType<typeof launch>>;
let page: Page;

beforeAll(async () => {
  browser = await launch();
});
afterAll(() => browser?.close());
afterEach(async () => {
  await page.context().close();
  expect(browser.takeErrors()).toEqual([]);
});

const open = async (body: string, options?: Parameters<typeof browser.open>[1]) => {
  page = await browser.open(body, options);
};
const host = (selector = 'date-shortcut-input') => page.locator(selector);
const field = (selector?: string) => host(selector).getByRole('combobox');
const options = () => page.getByRole('option');
const optionTexts = () => page.locator('[part=option-text]').allTextContents();
const ghost = () => host().locator('[part=ghost] span:last-child').textContent();
const value = (selector?: string) => host(selector).evaluate((element) => (element as DateShortcutInputElement).value);
const message = () => host().locator('[part=message]').textContent();
type Settable = 'mode' | 'value' | 'locale' | 'timeZone' | 'prefer' | 'min' | 'max' | 'placeholder' | 'options';
const set = (properties: Partial<Pick<DateShortcutInputElement, Settable>>) =>
  host().evaluate((element, given: object) => void Object.assign(element, given), properties as object);

describe('typing', () => {
  it('completes the text and shows what it means', async () => {
    await open('<date-shortcut-input id="a"></date-shortcut-input>');
    await field().click();
    expect(await options().count()).toBe(8);
    await page.keyboard.type('tom');
    expect(await ghost()).toBe('orrow');
    expect(await host().locator('[part=hint]').textContent()).toBe('tomorrow');
    expect(await options().first().textContent()).toBe('tomorrow Thu, May 16, 2024 tomorrow');
    expect(await value()).toBe('');
    expect(await takeLog(page)).toEqual([]);

    await page.keyboard.press('Enter');
    expect(await field().inputValue()).toBe('Thu, May 16, 2024');
    expect(await value()).toBe('2024-05-16');
    expect(await options().count()).toBe(0);
    expect(await takeLog(page)).toEqual(['input a 2024-05-16', 'change a 2024-05-16']);
  });

  it('takes the completion over with the right arrow and goes on from there', async () => {
    await open('<date-shortcut-input mode="datetime"></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('tom');
    await page.keyboard.press('ArrowRight');
    expect(await field().inputValue()).toBe('tomorrow');
    await page.keyboard.type(' 5');
    expect(await ghost()).toBe('pm');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-16T17:00');
  });

  it('leaves shortcuts of the browser alone', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('tom');
    await page.keyboard.press('Alt+ArrowRight');
    expect(await field().inputValue()).toBe('tom');
  });

  it('leaves the arrow key alone when the caret is not at the end', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('tom');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    expect(await field().inputValue()).toBe('tom');
    await page.keyboard.press('ArrowRight');
    expect(await field().inputValue()).toBe('tomorrow');
  });

  it('replaces the whole date when typing into a filled field', async () => {
    await open('<date-shortcut-input value="2024-05-20"></date-shortcut-input><button>x</button>');
    await field().click();
    await page.keyboard.type('fri');
    expect(await field().inputValue()).toBe('fri');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('2024-05-17');
  });

  it('clears the value when the text is removed', async () => {
    await open('<date-shortcut-input id="a" value="2024-05-20"></date-shortcut-input>');
    await field().click();
    await page.keyboard.press('Delete');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
    expect(await takeLog(page)).toEqual(['input a ', 'change a ']);
  });

  it('stays quiet when nothing changes', async () => {
    await open('<date-shortcut-input value="2024-05-16"></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('tomorrow');
    await page.keyboard.press('Enter');
    expect(await takeLog(page)).toEqual([]);
  });
});

describe('choosing', () => {
  it('works with the arrow keys, around the ends', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().focus();
    expect(await options().count()).toBe(0);
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => field().getAttribute('aria-activedescendant')).toBe('option-0');
    await page.keyboard.press('ArrowUp');
    expect(await field().getAttribute('aria-activedescendant')).toBe('option-7');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    expect(await field().getAttribute('aria-activedescendant')).toBe('option-1');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-16');
  });

  it('takes more than a look at the list', async () => {
    for (const key of ['ArrowDown', 'ArrowUp', 'Alt+ArrowDown']) {
      await open('<date-shortcut-input value="2024-06-01"></date-shortcut-input><button>Next</button>');
      await field().focus();
      await page.keyboard.press(key);
      expect(await options().count(), key).toBe(8);
      await page.keyboard.press('Tab');
      expect(await value(), key).toBe('2024-06-01');
      expect(await takeLog(page), key).toEqual([]);
    }
    await field().focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('2024-05-15');
    await field().focus();
    await page.keyboard.press('Alt+ArrowDown');
    await page.keyboard.press('Alt+ArrowUp');
    expect(await options().count()).toBe(0);
  });

  it('works with the mouse, without losing the focus', async () => {
    await open('<date-shortcut-input id="a"></date-shortcut-input>');
    await field().click();
    await options().nth(2).click();
    expect(await value()).toBe('2024-05-17');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('a');
    expect(await options().count()).toBe(0);
  });

  it('can be followed while it happens', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await host().evaluate((element) => {
      const { log } = window as unknown as { log: string[] };
      element.addEventListener('preview', () => {
        log.push((element as DateShortcutInputElement).suggestion?.result.iso ?? 'nothing');
      });
    });
    await field().click();
    await page.keyboard.type('to');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    expect(await takeLog(page)).toEqual(['2024-05-15', '2024-05-16', 'nothing']);
  });

  it('leaves the date ready to be replaced', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('fri');
    await options().first().click();
    await page.keyboard.type('mon');
    expect(await field().inputValue()).toBe('mon');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-20');
  });

  it('is not a matter of where the mouse happens to be', async () => {
    await open('<date-shortcut-input></date-shortcut-input><p style="margin-top: 400px">text</p>');
    await field().click();
    await page.keyboard.type('next');
    await page.keyboard.press('ArrowDown');
    const chosen = await host().evaluate((element) => (element as DateShortcutInputElement).suggestion!.result.iso);
    await options().nth(4).hover();
    await page.locator('p').click();
    expect(await value()).toBe(chosen);
  });

  it('is announced to assistive technology', async () => {
    await open('<label for="a">Due date</label><date-shortcut-input id="a"></date-shortcut-input>');
    const input = page.getByRole('combobox', { name: 'Due date' });
    await page.getByText('Due date').click();
    expect(await input.evaluate((element: HTMLElement) => element.matches(':focus'))).toBe(true);
    await page.keyboard.type('to');
    expect(await input.getAttribute('aria-expanded')).toBe('true');
    const active = await input.getAttribute('aria-activedescendant');
    expect(await host().locator(`#${active}`).getAttribute('aria-selected')).toBe('true');
    await page.keyboard.press('Enter');
    expect(await input.getAttribute('aria-expanded')).toBe('false');
    expect(await host().getByRole('status').textContent()).toBe('Wed, May 15, 2024');
  });
});

describe('editing a date in place', () => {
  const change = async (from: string, to: string) => {
    const text = await field().inputValue();
    expect(text).toContain(from);
    await field().fill(text.replace(from, to));
  };

  it('does not insist on the weekday that the field wrote', async () => {
    await open('<date-shortcut-input value="2024-05-24"></date-shortcut-input>');
    await change('24', '25');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-25');
    expect(await field().inputValue()).toBe('Sat, May 25, 2024');
    await change('May', 'June');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('2024-06-25');
    await set({ locale: 'de' });
    await change('2024', '2025');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2025-06-25');
  });

  it('works in ranges', async () => {
    await open('<date-shortcut-input mode="range" value="2024-05-20/2024-05-24"></date-shortcut-input>');
    await change('24', '25');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-20/2024-05-25');
  });

  it('works where the number of words changes', async () => {
    await open('<date-shortcut-input locale="fr" value="2023-06-01"></date-shortcut-input>');
    await change('1er', '28');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2023-06-28');
    await set({ locale: 'en', mode: 'datetime', value: '2024-05-24T17:00' });
    await change('24, 2024, 5:00 PM', '25, 2024, 17:00');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-25T17:00');
    // Someone who writes a weekday of their own means it.
    await field().fill('fri june 3');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
    expect(await message()).toBe('The day of the week does not match the date.');
  });

  it('keeps what the text leaves out if the same text is typed again', async () => {
    await open('<date-shortcut-input mode="datetime" time-zone="America/New_York" value="2024-11-03T01:30:00-05:00"></date-shortcut-input>');
    const time = () => host().evaluate((element) => (element as DateShortcutInputElement).valueAsDate?.toISOString());
    expect(await time()).toBe('2024-11-03T06:30:00.000Z');
    const text = await field().inputValue();
    await field().fill('x');
    await field().fill(text);
    await page.keyboard.press('Enter');
    expect(await field().inputValue()).toBe(text);
    expect(await time()).toBe('2024-11-03T06:30:00.000Z');
  });

  it('keeps the year if it is deleted with the end', async () => {
    const retype = async (end: string, text: string, key = 'Enter') => {
      const old = await field().inputValue();
      expect(old.endsWith(end)).toBe(true);
      await field().fill(old.slice(0, -end.length) + text);
      await page.keyboard.press(key);
      return value();
    };
    await open('<date-shortcut-input value="2024-05-24"></date-shortcut-input>');
    // May 23 is a Friday in 2025, and May 30 is one too.
    await change('24, 2024', '23');
    expect(await options().first().textContent()).toContain('Thu, May 23, 2024');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-23');
    expect(await retype('23, 2024', '30', 'Tab')).toBe('2024-05-30');
    await set({ value: '2022-03-10' });
    expect(await retype('10, 2022', '11')).toBe('2022-03-11');
    // What is over by now comes next year, like everything that someone types, unless the date was over before.
    await set({ value: '2024-12-27' });
    expect(await retype('Dec 27, 2024', 'Jan 3')).toBe('2025-01-03');
    await set({ mode: 'range', value: '2024-06-03/2024-06-14' });
    expect(await retype('14, 2024', '13')).toBe('2024-06-03/2024-06-13');
    // The start is not touched, and stays where it is.
    await set({ value: '2024-01-10/2024-01-28' });
    expect(await retype('28, 2024', '16')).toBe('2024-01-10/2024-01-16');
    // Nobody asked for a year between the two.
    await set({ value: '2024-06-03/2024-06-14' });
    expect(await retype('14, 2024', '1')).toBe('');
  });

  it('keeps the year if the date is written in another way', async () => {
    await open('<date-shortcut-input locale="de" mode="range" value="2026-01-18/2026-09-01"></date-shortcut-input>');
    await change('Jan.', 'Mai');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2026-05-18/2026-09-01');
    await set({ locale: 'en', mode: 'date', value: '2026-01-02' });
    await change('Jan 2', '2 May');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('2026-05-02');
  });

  it('knows a month that is written like a weekday', async () => {
    await open('<date-shortcut-input locale="es" value="2024-05-24"></date-shortcut-input>');
    await change('may', 'mar');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-03-24');
    // But not a weekday that someone wrote.
    await change('dom', 'mar');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
    await set({ locale: 'it', mode: 'range', value: '2026-08-02/2026-12-29' });
    expect(await field().inputValue()).toBe('dom 2 ago – mar 29 dic 2026');
    await change('ago', 'mar');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2026-03-02/2026-12-29');
    await change('mar 29', 'mer 29');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
  });

  it('does not look for a year in which the old weekday is right', async () => {
    await open('<date-shortcut-input mode="range" value="2026-12-24/2026-12-28"></date-shortcut-input>');
    await page.clock.setFixedTime(new Date('2026-12-20T10:00:00Z'));
    await change('24', '25');
    expect(await options().first().textContent()).toContain('Fri, Dec 25 – Mon, Dec 28, 2026');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2026-12-25/2026-12-28');
    await change('28', '29');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('2026-12-25/2026-12-29');
    await host().evaluate((element) => element.setAttribute('min', 'today'));
    await set({ value: '2027-01-06/2027-01-20' });
    await change('6', '7');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('2027-01-07/2027-01-20');
  });

  it('does not move the start back a year for an end that is before it', async () => {
    await open('<date-shortcut-input mode="range" value="2024-05-20/2024-05-24"></date-shortcut-input>');
    await change('24,', '17,');
    expect(await options().count()).toBe(0);
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
    expect(await message()).toBe('The end is before the start.');
    await change('17,', '28,');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('2024-05-20/2024-05-28');
    await change('2024', '2023');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('2023-05-20/2023-05-28');
  });

  it('only offers the date if someone wrote the wrong weekday', async () => {
    await open('<date-shortcut-input value="2024-05-24"></date-shortcut-input>');
    await change('Fri', 'Mon');
    expect(await options().first().textContent()).toContain('May 24, 2024');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
    expect(await message()).toBe('The day of the week does not match the date.');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-24');
  });
});

describe('Escape', () => {
  it('first closes the list, then restores the last value', async () => {
    await open('<date-shortcut-input value="2024-05-20"></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('fri');
    await page.keyboard.press('Escape');
    expect(await options().count()).toBe(0);
    expect(await field().inputValue()).toBe('fri');
    await page.keyboard.press('Escape');
    expect(await field().inputValue()).toBe('Mon, May 20, 2024');
    expect(await takeLog(page)).toEqual([]);
  });

  it('brings back a date that something else took the place of', async () => {
    await open('<date-shortcut-input id="a" value="2024-05-20"></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('blah');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
    expect(await takeLog(page)).toEqual(['input a ', 'change a ']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    expect(await field().inputValue()).toBe('Mon, May 20, 2024');
    expect(await takeLog(page)).toEqual(['input a 2024-05-20', 'change a 2024-05-20']);
    expect(await host().locator('[part=message]').isVisible()).toBe(false);
  });

  it('turns the suggestions down, so the text counts as it is', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('tommorow');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
    expect(await field().getAttribute('aria-invalid')).toBe('true');
  });

  it('closes a dialog only when there is nothing left to do for the field', async () => {
    await open('<dialog><date-shortcut-input></date-shortcut-input></dialog>');
    await page.evaluate(() => document.querySelector('dialog')!.showModal());
    const isOpen = () => page.evaluate(() => document.querySelector('dialog')!.open);
    await field().click();
    await page.keyboard.type('fri');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    expect(await isOpen()).toBe(true);
    await page.keyboard.press('Escape');
    await expect.poll(isOpen).toBe(false);
  });
});

describe('leaving the field', () => {
  it('commits with Tab and moves on', async () => {
    await open('<date-shortcut-input id="a"></date-shortcut-input><input id="next">');
    await field().click();
    await page.keyboard.type('next f');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('2024-05-24');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('next');
    expect(await takeLog(page)).toEqual(['input a 2024-05-24', 'change a 2024-05-24']);
  });

  it('keeps text that is not a date, and says so', async () => {
    await open('<date-shortcut-input></date-shortcut-input><input id="next">');
    await field().click();
    await page.keyboard.type('whenever');
    await page.keyboard.press('Tab');
    expect(await field().inputValue()).toBe('whenever');
    expect(await field().getAttribute('aria-invalid')).toBe('true');
    expect(await host().locator('[part=message]').textContent()).toBe('This is not a date.');

    await field().click();
    await page.keyboard.type('today');
    await page.keyboard.press('Tab');
    expect(await field().getAttribute('aria-invalid')).toBeNull();
    expect(await host().locator('[part=message]').isVisible()).toBe(false);
    expect(await value()).toBe('2024-05-15');
  });

  it('takes what was picked with the arrow keys, even if nothing was typed', async () => {
    await open('<date-shortcut-input></date-shortcut-input><p style="margin-top: 400px">text</p>');
    await field().click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.locator('p').click();
    expect(await value()).toBe('2024-05-16');
  });

  it('does not choose anything that was not typed', async () => {
    await open('<date-shortcut-input></date-shortcut-input><p style="margin-top: 400px">text</p>');
    await field().click();
    await page.locator('p').click();
    expect(await value()).toBe('');
    expect(await options().count()).toBe(0);
  });
});

describe('guesses', () => {
  const highlighted = () => host().locator('[aria-selected=true]').count();

  it('are offered but not taken without being asked for', async () => {
    await open('<date-shortcut-input></date-shortcut-input><input>');
    await field().click();
    await page.keyboard.type('tommorow');
    expect((await optionTexts())[0]).toBe('tomorrow');
    expect(await highlighted()).toBe(0);
    await page.keyboard.press('Tab');
    expect(await value()).toBe('');
    expect(await field().inputValue()).toBe('tommorow');
    expect(await message()).toBe('This is not a date.');
  });

  it('take a second Enter', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('tommorow');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
    expect(await field().getAttribute('aria-activedescendant')).toBe('option-0');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-16');
  });

  it('never replace a date that is complete but not allowed', async () => {
    await open('<date-shortcut-input min="today"></date-shortcut-input><input>');
    for (const text of ['yesterday', 'feb 30', 'mon, may 17, 2024', 'last fri']) {
      await field().fill(text);
      expect(await highlighted()).toBe(0);
      await page.keyboard.press('Tab');
      expect(await value()).toBe('');
      expect(await field().inputValue()).toBe(text);
    }
    expect(await message()).toBe('The earliest date is Wed, May 15, 2024.');
  });

  it('leave a day of the week that the field wrote out of what is wrong', async () => {
    await open('<date-shortcut-input min="today"></date-shortcut-input>');
    for (const [from, to, text] of [['17', '14', 'The earliest date is Wed, May 15, 2024.'], ['2024', '2023', 'The earliest date is Wed, May 15, 2024.'], ['2024', '2024 5pm', 'Enter a date without a time.']] as const) {
      await field().fill('fri');
      await page.keyboard.press('Enter');
      await field().fill('Fri, May 17, 2024'.replace(from, to));
      await page.keyboard.press('Enter');
      expect(await message()).toBe(text);
    }
  });

  it('need a choice of their own next to a date that does not exist', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('feb 30');
    await page.keyboard.press('Enter');
    expect(await highlighted()).toBe(0);
    expect(await message()).toBe('This date does not exist.');
  });

  it('are not taken by holding Enter', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('tommorow');
    for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
    expect(await highlighted()).toBe(1);
    expect(await value()).toBe('');
  });

  it('are offered again when coming back to a mistake', async () => {
    await open('<date-shortcut-input></date-shortcut-input><input>');
    await field().click();
    await page.keyboard.type('tommorow');
    await page.keyboard.press('Tab');
    await field().click();
    expect((await optionTexts())[0]).toBe('tomorrow');
    await options().first().click();
    expect(await value()).toBe('2024-05-16');
  });

  it('are not taken by clicking elsewhere, but what was typed is', async () => {
    await open('<date-shortcut-input></date-shortcut-input><p style="margin-top: 400px">text</p>');
    await field().click();
    await page.keyboard.type('next f');
    await page.locator('p').click();
    expect(await value()).toBe('');
    await field().fill('next fri');
    await page.locator('p').click();
    expect(await value()).toBe('2024-05-24');
  });
});

describe('a text that the browser fills in', () => {
  const fillIn = (text: string) => field().evaluate((element, given) => {
    (element as HTMLInputElement).value = given;
    element.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
  }, text);

  it('is taken at once, because nobody is there to leave the field', async () => {
    await open('<form><date-shortcut-input name="due"></date-shortcut-input></form>');
    await fillIn('may 24');
    expect(await value()).toBe('2024-05-24');
    expect(await options().count()).toBe(0);
    expect(await takeLog(page)).not.toEqual([]);
    await fillIn('blah');
    expect(await value()).toBe('');
    expect(await options().count()).toBe(0);
    await expect.poll(message).toBe('This is not a date.');
  });
});

describe('an accepted completion', () => {
  it('can be undone', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('next f');
    await page.keyboard.press('ArrowRight');
    expect(await field().inputValue()).toBe('next friday');
    expect(await options().first().textContent()).toContain('next friday');
    await page.keyboard.press('Control+z');
    expect(await field().inputValue()).not.toBe('next friday');
    expect('next f').toContain(await field().inputValue());
  });
});

describe('a form without an id', () => {
  it('does not lose the field when a framework sets the property', async () => {
    await open('<form><date-shortcut-input name="due"></date-shortcut-input></form>');
    expect(await host().evaluate((element) => {
      const input = element as DateShortcutInputElement;
      input.form = element.closest('form');
      return input.form === element.closest('form');
    })).toBe(true);
  });
});

describe('a guess that Enter has highlighted', () => {
  it('is not taken by clicking elsewhere either', async () => {
    await open('<date-shortcut-input></date-shortcut-input><p style="margin-top: 400px">text</p>');
    await field().click();
    await page.keyboard.type('tommorow');
    await page.keyboard.press('Enter');
    expect(await field().getAttribute('aria-activedescendant')).toBe('option-0');
    await page.locator('p').click();
    expect(await value()).toBe('');
    // The message waits until the click is over, so that nothing moves away from under it.
    await expect.poll(message).toBe('This is not a date.');
  });
});

describe('the selection', () => {
  const selected = () => field().evaluate((element) => {
    const { value, selectionStart, selectionEnd } = element as HTMLInputElement;
    return value.slice(selectionStart!, selectionEnd!);
  });

  it('is the whole date after a click, and one word after a double click', async () => {
    await open('<date-shortcut-input value="2024-05-24"></date-shortcut-input><input>');
    const x = await host().evaluate((element) => {
      const input = element.shadowRoot!.querySelector('input')!;
      const context = document.createElement('canvas').getContext('2d')!;
      context.font = getComputedStyle(input).font;
      return parseFloat(getComputedStyle(input).paddingLeft) + context.measureText('Fri, May 2').width;
    });
    await field().dblclick({ position: { x, y: 10 } });
    expect(await selected()).toBe('24');
    await page.locator('body > input').click();
    await page.waitForTimeout(600);
    await field().click({ position: { x, y: 10 } });
    expect(await selected()).toBe('Fri, May 24, 2024');
  });

  it('is the whole date again after Escape has brought it back', async () => {
    await open('<date-shortcut-input value="2024-05-24"></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('nonsense');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    expect(await selected()).toBe('Fri, May 24, 2024');
    await page.keyboard.type('tom');
    expect(await field().inputValue()).toBe('tom');
  });
});

describe('a click after a mistake', () => {
  it('does not wait for the release of the right button', async () => {
    await open('<date-shortcut-input></date-shortcut-input><p style="padding: 40px">text</p><input id="next">');
    await field().click();
    await page.keyboard.type('blah');
    // The menu that opens gets the release.
    await page.evaluate(() => document.querySelector('p')!.dispatchEvent(new PointerEvent('pointerdown', { button: 2, bubbles: true })));
    await page.evaluate(() => document.querySelector<HTMLElement>('#next')!.focus());
    expect(await message()).toBe('This is not a date.');
  });

  it('still hits what it was aimed at', async () => {
    await open(
      '<date-shortcut-input style="display: flex"></date-shortcut-input><button id="save" style="display: block; height: 14px; padding: 0">Save</button>',
    );
    await page.evaluate(() => {
      document.querySelector('#save')!.addEventListener('click', () => (window as unknown as { log: string[] }).log.push('clicked'));
    });
    await field().click();
    await page.keyboard.type('whenever');
    await page.locator('#save').hover();
    await page.mouse.down();
    expect(await host().locator('[part=message]').isVisible()).toBe(false);
    await page.mouse.up();
    expect(await takeLog(page)).toContain('clicked');
    await expect.poll(() => host().locator('[part=message]').isVisible()).toBe(true);
  });
});

describe('in a form', () => {
  const form = `<form>
    <date-shortcut-input id="a" name="due" required value="2024-05-20"></date-shortcut-input>
    <button type="button" id="other">Other</button><button id="save">Save</button><button type="reset">Reset</button>
  </form>`;
  const data = () => page.evaluate(() => [...new FormData(document.querySelector('form')!)]);

  it('takes part in the data, in resets and in validation', async () => {
    await open(form);
    expect(await data()).toEqual([['due', '2024-05-20']]);
    await field().click();
    await page.keyboard.type('fri');
    await page.keyboard.press('Enter');
    expect(await data()).toEqual([['due', '2024-05-17']]);

    await field().fill('');
    await page.click('#save');
    // Like an empty built-in field, so that the server learns about it.
    expect(await data()).toEqual([['due', '']]);
    expect((await takeLog(page)).filter((entry) => entry.startsWith('submit'))).toEqual([]);
    expect(await host().locator('[part=message]').textContent()).toBe('Enter a date.');

    await page.click('[type=reset]');
    expect(await data()).toEqual([['due', '2024-05-20']]);
    expect(await field().inputValue()).toBe('Mon, May 20, 2024');
    expect(await host().locator('[part=message]').isVisible()).toBe(false);
  });

  it('submits with Enter through the submit button, once the value is committed', async () => {
    await open(form);
    await field().click();
    await page.keyboard.type('fri');
    await page.keyboard.press('Enter');
    expect(await takeLog(page)).toEqual(['input a 2024-05-17', 'change a 2024-05-17']);
    await page.keyboard.press('Enter');
    expect(await takeLog(page)).toEqual(['submit save']);
  });

  it('is disabled together with its fieldset', async () => {
    await open(`<form><fieldset disabled>${form.replace(/<\/?form>/g, '')}</fieldset></form>`);
    expect(await field().isDisabled()).toBe(true);
    expect(await data()).toEqual([]);
    await page.evaluate(() => (document.querySelector('fieldset')!.disabled = false));
    expect(await field().isDisabled()).toBe(false);
  });

  it('does not complain about a field that nobody has used yet', async () => {
    await open(form.replace(' value="2024-05-20"', ''));
    const check = () => host().evaluate((element) => (element as DateShortcutInputElement).checkValidity());
    expect(await check()).toBe(false);
    expect(await host().locator('[part=message]').isVisible()).toBe(false);
    await field().focus();
    await page.locator('#other').focus();
    expect(await check()).toBe(false);
    expect(await host().locator('[part=message]').textContent()).toBe('Enter a date.');
    expect(await field().getAttribute('aria-required')).toBe('true');
  });

  it('can be invalid for a reason of the page', async () => {
    await open('<date-shortcut-input value="2024-05-20"></date-shortcut-input>');
    const custom = (message: string) =>
      host().evaluate((element, text) => {
        const input = element as DateShortcutInputElement;
        input.setCustomValidity(text);
        return [input.validity.customError, input.validationMessage];
      }, message);
    expect(await custom('We are closed.')).toEqual([true, 'We are closed.']);
    expect(await custom('')).toEqual([false, '']);
  });

  it('sends what the text says when a script submits in the middle of typing', async () => {
    await open(form);
    await field().click();
    await page.keyboard.type('fri');
    expect(await data()).toEqual([['due', '2024-05-17']]);
    await page.evaluate(() => document.querySelector('form')!.requestSubmit());
    expect(await takeLog(page)).toEqual(['input a 2024-05-17', 'change a 2024-05-17', 'submit undefined']);
    expect(await value()).toBe('2024-05-17');

    await field().fill('nonsense');
    await page.evaluate(() => document.querySelector('form')!.requestSubmit());
    expect((await takeLog(page)).filter((entry) => entry.startsWith('submit'))).toEqual([]);
  });

  it('submits a form without a button only if it is the only field, and presses image buttons', async () => {
    const submits = async (body: string) => {
      await page?.context().close();
      await open(`<form>${body}</form>`);
      await page.evaluate(() => document.addEventListener('click', (event) => event.preventDefault()));
      await page.evaluate(() => {
        document.querySelector('input[type=image]')?.addEventListener('click', () => {
          (window as unknown as { log: string[] }).log.push('submit image');
        });
      });
      await field('#a').click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Enter');
      return (await takeLog(page)).filter((entry) => entry.startsWith('submit'));
    };
    const element = '<date-shortcut-input id="a"></date-shortcut-input>';
    expect(await submits(element)).toEqual(['submit undefined']);
    expect(await submits(`${element}<input type="checkbox">`)).toEqual(['submit undefined']);
    expect(await submits(`${element}<input>`)).toEqual([]);
    expect(await submits(`${element}<date-shortcut-input></date-shortcut-input>`)).toEqual([]);
    expect(await submits(`${element}<input><input type="image" alt="Go">`)).toEqual(['submit image']);
  });

  it('submits with Enter when it is read-only', async () => {
    await open(form.replace('required', 'readonly'));
    await field().focus();
    await page.keyboard.press('Enter');
    expect(await takeLog(page)).toEqual(['submit save']);
  });

  it('checks the limits', async () => {
    await open('<date-shortcut-input min="today" max="+1m" value="2024-01-01"></date-shortcut-input>');
    const validity = () =>
      host().evaluate((element) => {
        const { validity, validationMessage } = element as DateShortcutInputElement;
        return [validity.valid, validity.rangeUnderflow, validity.rangeOverflow, validationMessage];
      });
    expect(await value()).toBe('2024-01-01');
    expect(await validity()).toEqual([false, true, false, 'The earliest date is Wed, May 15, 2024.']);
    await field().click();
    await page.keyboard.type('12/24');
    await page.keyboard.press('Enter');
    expect(await validity()).toEqual([false, false, true, 'The latest date is Sat, Jun 15, 2024.']);
    await field().fill('fri');
    await page.keyboard.press('Enter');
    expect(await validity()).toEqual([true, false, false, '']);
  });
});

describe('attributes and properties', () => {
  it('follow the language of the page', async () => {
    await open('<div lang="de-AT"><date-shortcut-input></date-shortcut-input></div>');
    await field().click();
    await page.keyboard.type('überm');
    await page.keyboard.press('Enter');
    expect(await field().inputValue()).toBe('Fr., 17. Mai 2024');
    await field().fill('quatsch');
    await page.keyboard.press('Enter');
    expect(await host().locator('[part=message]').textContent()).toBe('Das ist kein Datum.');
  });

  it('follow the language of the page when it changes', async () => {
    await open('<date-shortcut-input value="2024-05-20"></date-shortcut-input>');
    await page.evaluate(() => (document.documentElement.lang = 'nl'));
    await expect.poll(() => field().inputValue()).toBe('ma 20 mei 2024');
    await host().evaluate((element) => element.setAttribute('lang', 'it'));
    expect(await field().inputValue()).toBe('lun 20 mag 2024');
    await host().evaluate((element) => element.setAttribute('locale', 'fr'));
    await page.evaluate(() => (document.documentElement.lang = 'es'));
    expect(await field().inputValue()).toBe('lun. 20 mai 2024');
  });

  it('fall back to English for a page in a language that is not built in', async () => {
    await open('<div lang="ja"><date-shortcut-input></date-shortcut-input></div>');
    await field().click();
    await page.keyboard.type('tomorrow');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-16');
  });

  it('follow the language of the page through shadow trees', async () => {
    await open('<section lang="de"><div id="outer"></div></section>');
    await page.evaluate(() => {
      const root = document.querySelector('#outer')!.attachShadow({ mode: 'open' });
      root.innerHTML = '<date-shortcut-input value="2024-05-20"></date-shortcut-input>';
    });
    expect(await field().inputValue()).toBe('Mo., 20. Mai 2024');
  });

  it('read a value again when it makes sense later', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await set({ value: '2024-05-13/2024-05-17' });
    expect(await value()).toBe('2024-05-13');
    await set({ mode: 'range' });
    expect(await value()).toBe('2024-05-13/2024-05-17');
  });

  it('look at a rejected text again when the limits change', async () => {
    await open('<date-shortcut-input max="2024-06-01"></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('july 4');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await field().fill('july 4');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('');
    await host().evaluate((element) => element.setAttribute('max', '2024-12-31'));
    expect(await value()).toBe('2024-07-04');
    expect(await host().locator('[part=message]').isVisible()).toBe(false);
  });

  it('keep the day of a range that is set again and again', async () => {
    await open('<date-shortcut-input mode="range"></date-shortcut-input>');
    await set({ value: '2024-05-20/2024-05-24' });
    await set({ mode: 'date' });
    await set({ value: '2024-05-20/2024-05-24' });
    expect(await value()).toBe('2024-05-20');
    await set({ mode: 'range' });
    expect(await value()).toBe('2024-05-20/2024-05-24');
  });

  it('take the default value as JSX writes it on a server', async () => {
    await open('<form><date-shortcut-input name="a" defaultvalue="2024-06-01"></date-shortcut-input></form>');
    expect(await value()).toBe('2024-06-01');
    await field().fill('may 20');
    await page.keyboard.press('Tab');
    await page.evaluate(() => document.querySelector('form')!.reset());
    expect(await value()).toBe('2024-06-01');
  });

  it('show no message while someone is typing, even if the page checks its form with every key', async () => {
    await open('<form><date-shortcut-input></date-shortcut-input></form>');
    await field().fill('friday');
    await page.keyboard.press('Tab');
    await page.evaluate(() => document.addEventListener('keyup', () => document.querySelector('form')!.checkValidity()));
    await field().fill('');
    await field().click();
    await page.keyboard.type('next f');
    expect(await host().locator('[part=message]').isVisible()).toBe(false);
    await page.keyboard.type('oo');
    await page.keyboard.press('Tab');
    expect(await message()).toBe('This is not a date.');
  });

  it('resolve a shortcut once, whatever changes later', async () => {
    await open('<date-shortcut-input value="tomorrow"></date-shortcut-input>');
    await page.clock.setFixedTime(new Date('2024-05-20T10:00:00Z'));
    await host().evaluate((element) => {
      element.setAttribute('locale', 'de');
      element.setAttribute('time-zone', 'Asia/Tokyo');
      const { parentNode } = element;
      element.remove();
      parentNode!.append(element);
    });
    expect(await value()).toBe('2024-05-16');
    expect(await field().inputValue()).toBe('Do., 16. Mai 2024');
    await set({ value: 'nächsten Freitag' });
    await set({ locale: 'en' });
    expect(await value()).toBe('2024-05-31');
  });

  it('keep the day when the mode changes, and have the time again when there is room for it', async () => {
    await open('<date-shortcut-input mode="datetime" value="fri 5pm"></date-shortcut-input>');
    const read = [];
    for (const mode of ['date', 'range', 'datetime-range', 'date', 'datetime'] as const) {
      await set({ mode });
      read.push(await value());
    }
    expect(read).toEqual([
      '2024-05-17', '2024-05-17/2024-05-17', '2024-05-17T17:00/2024-05-17T17:00', '2024-05-17', '2024-05-17T17:00',
    ]);
  });

  it('do not disturb someone who is typing', async () => {
    await open('<date-shortcut-input value="2024-05-20"></date-shortcut-input>');
    await host().evaluate((element) => {
      const { log } = window as unknown as { log: string[] };
      const typed = element as DateShortcutInputElement;
      // What a framework does when it renders after every event.
      typed.addEventListener('preview', () => {
        log.push(typed.suggestion?.text ?? 'nothing');
        if (log.length > 50) throw new Error('This never ends.');
        typed.value = typed.value;
        typed.options = { shortcuts: { launch: '2024-06-01' } };
      });
    });
    await field().click();
    await page.keyboard.type('fri');
    await page.keyboard.press('ArrowDown');
    const chosen = await host().evaluate((element) => (element as DateShortcutInputElement).suggestion!.text);
    expect(await field().inputValue()).toBe('fri');
    expect((await takeLog(page)).at(-1)).toBe(chosen);
    await set({ options: { shortcuts: { launch: '2024-06-01' } } });
    expect(await takeLog(page)).toEqual([]);
    expect(await options().count()).toBeGreaterThan(0);
    await page.keyboard.press('Enter');
    expect(await value()).not.toBe('2024-05-20');
  });

  it('have a property each', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await set({ min: 'today', max: '2024-06-01', placeholder: 'When?', locale: 'en-GB', timeZone: 'UTC', prefer: 'past' });
    expect(await host().evaluate((element) => element.getAttributeNames().sort())).toEqual([
      'locale', 'max', 'min', 'placeholder', 'prefer', 'time-zone',
    ]);
    expect(await field().getAttribute('placeholder')).toBe('When?');
    await set({ value: '2024-05-14' });
    expect(await host().evaluate((element) => (element as DateShortcutInputElement).validity.rangeUnderflow)).toBe(true);
    await host().evaluate((element) => ((element as DateShortcutInputElement).min = undefined as never));
    expect(await host().evaluate((element) => element.hasAttribute('min'))).toBe(false);
  });

  it('take the focus with autofocus, unless something else has it', async () => {
    await open('<date-shortcut-input autofocus></date-shortcut-input><input id="other">');
    expect(await page.evaluate(() => document.activeElement!.localName)).toBe('date-shortcut-input');
    await page.locator('#other').focus();
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<date-shortcut-input autofocus></date-shortcut-input>'));
    expect(await page.evaluate(() => document.activeElement!.id)).toBe('other');
  });

  it('leave the help of the browser to the page', async () => {
    await open('<date-shortcut-input autocomplete="bday" inputmode="numeric"></date-shortcut-input>');
    const attributes = () => field().evaluate((input) => ['autocomplete', 'inputmode', 'enterkeyhint'].map((name) => input.getAttribute(name)));
    expect(await attributes()).toEqual(['bday', 'numeric', 'done']);
    await host().evaluate((element) => ((element as DateShortcutInputElement).autocomplete = 'on'));
    expect(await attributes()).toEqual(['on', 'numeric', 'done']);
    await host().evaluate((element) => {
      element.removeAttribute('autocomplete');
      element.removeAttribute('inputmode');
    });
    expect(await attributes()).toEqual(['off', null, 'done']);
  });

  it('take the name from other elements', async () => {
    await open('<b id="x">Due</b> <i id="y">date</i><date-shortcut-input aria-labelledby="x y"></date-shortcut-input>');
    expect(await field().getAttribute('aria-label')).toBe('Due date');
    await field().click();
    expect(await host().getByRole('listbox').getAttribute('aria-label')).toBe('Due date');
  });

  it('take the description from other elements', async () => {
    await open('<i id="x">Working days only</i><date-shortcut-input aria-describedby="x"></date-shortcut-input>');
    const description = await field().evaluate((input) => {
      const root = input.getRootNode() as ShadowRoot;
      const ids = input.getAttribute('aria-describedby')!.split(' ');
      return ids.map((id) => root.getElementById(id)!.textContent).join('');
    });
    expect(description).toBe('Working days only');
  });

  it('close the list when the field becomes read-only', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('fri');
    await host().evaluate((element) => ((element as DateShortcutInputElement).readOnly = true));
    expect(await options().count()).toBe(0);
  });

  it('keep the value when the locale changes', async () => {
    await open('<date-shortcut-input value="2024-05-20"></date-shortcut-input>');
    await host().evaluate((element) => element.setAttribute('locale', 'fr'));
    expect(await field().inputValue()).toBe('lun. 20 mai 2024');
    expect(await value()).toBe('2024-05-20');
  });

  it('can pick ranges', async () => {
    await open('<date-shortcut-input id="a" mode="range"></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('last 7');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-09/2024-05-15');
    expect(await field().inputValue()).toBe('Thu, May 9 – Wed, May 15, 2024');
    expect(await host().locator('[part=hint]').textContent()).toBe('7 days');
  });

  it('give a date without a time in the mode "date", and always one in "datetime"', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('fri 5pm');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
    await set({ mode: 'datetime', value: '2024-05-17' });
    expect(await value()).toBe('2024-05-17T00:00');
  });

  it('accept any shortcut as a value, and report the exact moment', async () => {
    await open('<date-shortcut-input value="next fri" time-zone="America/New_York"></date-shortcut-input>');
    expect(await value()).toBe('2024-05-24');
    const read = (element: Element) => {
      const { valueAsDate, result } = element as DateShortcutInputElement;
      return [valueAsDate?.toISOString(), result?.kind];
    };
    expect(await host().evaluate(read)).toEqual(['2024-05-24T04:00:00.000Z', 'date']);
    await set({ value: 'nonsense' });
    expect(await value()).toBe('');
    expect(await host().evaluate(read)).toEqual([undefined, undefined]);
    expect(await takeLog(page)).toEqual([]);
  });

  it('pass options on to the engine', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await host().evaluate((element) => {
      (element as DateShortcutInputElement).options = { shortcuts: { launch: '2024-06-01' }, holidays: ['2024-05-16'] };
    });
    await field().click();
    expect((await optionTexts())[0]).toBe('launch');
    await page.keyboard.type('+1bd');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-17');
  });

  it('work when they were set before the element was defined', async () => {
    await open('');
    const result = await page.evaluate(() => {
      class Late extends (customElements.get('date-shortcut-input') as typeof DateShortcutInputElement) {}
      const element = document.createElement('late-input') as DateShortcutInputElement;
      element.value = 'this week';
      element.mode = 'range';
      element.required = true;
      const form = Object.assign(document.createElement('form'), { id: 'late-form' });
      (element as unknown as { form: string }).form = 'late-form';
      document.body.append(form, element);
      customElements.define('late-input', Late);
      return [element.value, element.getAttribute('mode'), element.hasAttribute('required'), element.form === form];
    });
    expect(result).toEqual(['2024-05-12/2024-05-18', 'range', true, true]);
  });

  it('report mistakes without breaking the field', async () => {
    await open('');
    const errors: string[] = [];
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    await page.evaluate(() => {
      document.body.innerHTML = '<date-shortcut-input min="gibberish" locale="de" max="2024-06-01"></date-shortcut-input>';
    });
    expect(errors.join()).toContain('min: "gibberish" is not a date');
    await field().click();
    await page.keyboard.type('heute');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-15');
    await field().fill('in 5 Wochen');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
  });

  it('report a mode that does not exist', async () => {
    await open('');
    const error = page.waitForEvent('console', (entry) => entry.type() === 'error');
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<date-shortcut-input mode="date-range"></date-shortcut-input>'));
    expect((await error).text()).toContain('mode: "date-range" is none of');
  });

  it('drop only the option that is wrong', async () => {
    await open('');
    const errors: string[] = [];
    page.on('console', (entry) => entry.type() === 'error' && errors.push(entry.text()));
    const read = await page.evaluate(() => {
      const options: DateShortcutsOptions[] = [
        { shortcuts: { payday: '25th.', launch: '2024-06-01' }, dayParts: { noon: '25:00' } },
        { shortcuts: { a1: 'b1', b1: 'a1', launch: '2024-06-01' } },
        { weekend: [9], shortcuts: { launch: '2024-06-01' } },
        { now: new Date(NaN) },
      ];
      return options.map((given) => {
        const element = document.createElement('date-shortcut-input');
        element.locale = 'de';
        element.options = given;
        document.body.append(element);
        element.value = 'launch';
        const launch = element.value;
        element.value = '2024-05-17';
        return [launch, element.value];
      });
    });
    expect(read).toEqual([
      ['2024-06-01', '2024-05-17'], ['2024-06-01', '2024-05-17'], ['2024-06-01', '2024-05-17'], ['', '2024-05-17'],
    ]);
    expect(errors.length).toBeGreaterThanOrEqual(5);
  });

  it('say what is wrong', async () => {
    await open('<date-shortcut-input></date-shortcut-input><input>');
    for (const [text, expected] of [
      ['fri 5pm', 'Enter a date without a time.'],
      ['mon - fri', 'Enter a single date.'],
      ['mon, may 17, 2024', 'The day of the week does not match the date.'],
      ['feb 30', 'This date does not exist.'],
      ['blah', 'This is not a date.'],
    ] as const) {
      await field().fill(text);
      await page.keyboard.press('Tab');
      expect(await message()).toBe(expected);
    }
    // The mistake is gone, and so is what is said about it.
    await field().click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    expect(await host().locator('[part=status]').textContent()).toBe('');
  });

  it('read ranges of hours in the mode "datetime-range"', async () => {
    await open('<date-shortcut-input mode="datetime-range"></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('fri 9-5');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-17T09:00/2024-05-17T17:00');
    expect(await host().evaluate((element) => (element as DateShortcutInputElement).validity.valid)).toBe(true);
    await field().fill('mon - wed');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-20/2024-05-22');
  });

  it('make the field read-only', async () => {
    await open('<date-shortcut-input readonly value="2024-05-20"></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('today');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-20');
    expect(await options().count()).toBe(0);
  });
});

describe('the words of the developer', () => {
  it('are understood in English on any page', async () => {
    await open('<div lang="fr"><date-shortcut-input min="tomorrow" max="+1y" value="next friday"></date-shortcut-input></div>');
    expect(await value()).toBe('2024-05-24');
    expect(await field().inputValue()).toBe('ven. 24 mai 2024');
    await field().fill("aujourd'hui");
    await page.keyboard.press('Enter');
    expect(await message()).toContain('16 mai 2024');
    await field().fill('dans 2 ans');
    await page.keyboard.press('Enter');
    expect(await message()).toContain('15 mai 2025');
    // Visitors write in the language of the page.
    await field().fill('next friday');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
    await set({ options: { shortcuts: { paie: 'last workday of the month' } } });
    await field().fill('paie');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-31');
    await set({ mode: 'range', options: { shortcuts: { sprint: 'next week' } } });
    await field().fill('sprint');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-20/2024-05-26');
  });

  it('keep their meaning when the language changes', async () => {
    await open('<date-shortcut-input min="today"></date-shortcut-input>');
    await page.evaluate(() => (document.documentElement.lang = 'de'));
    await expect.poll(() => host().locator('[part=field]').getAttribute('lang')).toBe('de');
    await field().fill('gestern');
    await page.keyboard.press('Enter');
    expect(await message()).toContain('15. Mai 2024');
  });
});

describe('a framework that sets the value again and again', () => {
  it('does not close the list or touch the text', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await host().evaluate((element) => {
      const field = element as DateShortcutInputElement;
      let state = '';
      field.addEventListener('change', () => (state = field.value));
      field.addEventListener('preview', () => (field.value = state));
    });
    await field().click();
    await page.keyboard.press('ArrowDown');
    expect(await options().first().getAttribute('aria-selected')).toBe('true');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-16');
    await field().click();
    await set({ value: '2024-05-16' });
    expect(await options().count()).toBe(8);

  });

  it('leaves the caret, the message and what was announced alone', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    const announced = () => host().locator('[part=status]').textContent();
    await field().fill('fri');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Home');
    for (const same of ['2024-05-17', 'friday']) {
      await set({ value: same });
      expect(await announced()).toBe('Fri, May 17, 2024');
      expect(await field().evaluate((element) => (element as HTMLInputElement).selectionEnd)).toBe(0);
    }
    await host().evaluate((element) => {
      const field = element as DateShortcutInputElement;
      field.setCustomValidity('Taken');
      field.blur();
      field.reportValidity();
      field.value = '2024-05-17';
    });
    expect(await message()).toBe('Taken');
  });

  it('may keep a shortcut as its state', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await set({ value: 'today' });
    await field().click();
    await page.keyboard.type('next f');
    await set({ value: 'today' });
    expect(await field().inputValue()).toBe('next f');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-24');
    // Now it is news again.
    await set({ value: 'today' });
    expect(await value()).toBe('2024-05-15');
  });

  it('may do so while it is told of a preview', async () => {
    await open('<date-shortcut-input id="a"></date-shortcut-input>');
    await host().evaluate((element) => {
      const field = element as DateShortcutInputElement;
      let state = '';
      field.addEventListener('change', () => (state = field.value));
      field.addEventListener('preview', () => (field.value = state));
    });
    await field().click();
    await page.keyboard.type('fri');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-17');
    expect(await takeLog(page)).toEqual(['input a 2024-05-17', 'change a 2024-05-17']);
  });

  it('may set the value before the other properties', async () => {
    await open('');
    const values = await page.evaluate(() =>
      [{ value: 'this month', mode: 'range' }, { value: '3/5/2024', locale: 'en-GB' }, { value: 'march', prefer: 'past' }].map((properties) => {
        const element = document.createElement('date-shortcut-input') as DateShortcutInputElement;
        document.body.append(Object.assign(element, properties));
        return element.value;
      }),
    );
    expect(values).toEqual(['2024-05-01/2024-05-31', '2024-05-03', '2024-03-01']);
  });

  it('may change the value that was just chosen', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await host().evaluate((element) => {
      const field = element as DateShortcutInputElement;
      field.addEventListener('change', () => (field.value = `${field.value.slice(0, 7)}-01`));
    });
    await field().click();
    await page.keyboard.type('fri');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-01');
    await page.keyboard.type('jun 3');
    expect(await field().inputValue()).toBe('jun 3');
  });

  it('does not take a mistake away before it is corrected', async () => {
    await open('<form><date-shortcut-input name="due"></date-shortcut-input></form><input>');
    await field().fill('blah');
    await page.keyboard.press('Tab');
    await set({ value: '' });
    expect(await field().inputValue()).toBe('blah');
    expect(await message()).toBe('This is not a date.');
    expect(await page.evaluate(() => document.querySelector('form')!.checkValidity())).toBe(false);
    await host().evaluate((element) => (element as DateShortcutInputElement).clear());
    expect(await field().inputValue()).toBe('');
    expect(await page.evaluate(() => document.querySelector('form')!.checkValidity())).toBe(true);
    await field().fill('blah');
    await page.keyboard.press('Tab');
    await set({ value: '2024-05-20' });
    expect(await field().inputValue()).toBe('Mon, May 20, 2024');
  });
});

describe('a narrow field', () => {
  it('finds out about its width once it is shown', async () => {
    await open('<div hidden><date-shortcut-input value="2024-05-20"></date-shortcut-input></div>');
    await page.evaluate(() => (document.querySelector('div')!.hidden = false));
    await expect.poll(() => host().locator('[part=hint]').isVisible()).toBe(true);
    await host().evaluate((element) => (element.style.width = '10em'));
    await expect.poll(() => host().locator('[part=hint]').isVisible()).toBe(false);
  });

  it('shows the text rather than the hint', async () => {
    await open('<date-shortcut-input mode="datetime" value="fri 5pm" style="width: 13em"></date-shortcut-input>');
    const hint = host().locator('[part=hint]');
    const isCut = () => field().evaluate((input) => input.scrollWidth > input.clientWidth);
    expect(await hint.isVisible()).toBe(false);
    expect(await isCut()).toBe(false);
    await host().evaluate((element) => (element.style.width = '25em'));
    await set({ value: 'fri 6pm' });
    expect(await hint.isVisible()).toBe(true);
    expect(await isCut()).toBe(false);
  });
});

describe('the list', () => {
  it('does not look like the text around the field', async () => {
    await open('<div style="text-align: right; text-indent: 50px; text-transform: uppercase"><date-shortcut-input></date-shortcut-input></div>');
    await field().click();
    const styles = await options().first().evaluate((element) => {
      const { textAlign, textIndent, textTransform } = getComputedStyle(element);
      return [textAlign, textIndent, textTransform];
    });
    expect(styles).toEqual(['start', '0px', 'none']);
  });

  it('shows the phrases on a small screen too', async () => {
    await open('<date-shortcut-input mode="range"></date-shortcut-input>', { viewport: { width: 320, height: 700 } });
    await field().click();
    for (const text of await host().locator('[part=option-text]').all()) {
      const { visible, whole } = await text.evaluate((element) => ({ visible: element.clientWidth, whole: element.scrollWidth }));
      expect(visible).toBeGreaterThanOrEqual(whole);
      expect(visible).toBeGreaterThan(20);
    }
  });

  const box = async () => (await host().getByRole('listbox').boundingBox())!;

  it('opens below the field, or above it where there is no room', async () => {
    await open('<date-shortcut-input></date-shortcut-input>', { viewport: { width: 600, height: 500 } });
    await field().click();
    const input = (await field().boundingBox())!;
    expect((await box()).y).toBeGreaterThan(input.y + input.height - 1);
    await page.keyboard.press('Escape');
    await page.evaluate(() => (document.body.style.paddingTop = '420px'));
    await field().click();
    const moved = (await field().boundingBox())!;
    const list = await box();
    expect(list.y + list.height).toBeLessThan(moved.y + 1);
    expect(list.y).toBeGreaterThanOrEqual(0);
  });

  it('opens in the right place on a zoomed page', async () => {
    await open('<div style="zoom: 1.5; padding: 40px"><date-shortcut-input></date-shortcut-input></div>');
    await field().click();
    const input = (await host().boundingBox())!;
    const list = await box();
    expect(Math.abs(list.x - input.x)).toBeLessThan(2);
    expect(list.y - input.y - input.height).toBeGreaterThan(0);
    expect(list.y - input.y - input.height).toBeLessThan(15);
    expect(list.width).toBeGreaterThanOrEqual(input.width - 2);
  });

  it('opens with a click on any part of the field', async () => {
    await open('<date-shortcut-input value="2024-05-20"></date-shortcut-input>');
    const { x, y, width, height } = (await host().locator('[part=hint]').boundingBox())!;
    await page.mouse.click(x + width / 2, y + height / 2);
    expect(await options().count()).toBe(8);
  });

  it('keeps English in order on a page from right to left', async () => {
    await open('<div dir="rtl" lang="ar"><date-shortcut-input mode="range"></date-shortcut-input></div>');
    await field().click();
    await page.keyboard.type('last 7');
    const isRightToLeft = await page.locator('[part=option-text]').first().evaluate((text) => getComputedStyle(text).direction);
    expect(isRightToLeft).toBe('ltr');
    expect(await host().getByRole('listbox').getAttribute('lang')).toBe('en');
  });

  it('keeps clear of an on-screen keyboard', async () => {
    await open('<div style="height: 200px"></div><date-shortcut-input></date-shortcut-input>', { viewport: { width: 400, height: 700 } });
    await page.evaluate(() => Object.defineProperty(window, 'visualViewport', { value: { offsetTop: 0, height: 380 } }));
    await field().click();
    const { y, height } = await box();
    expect(y + height).toBeLessThanOrEqual(380);
  });

  it('wraps what is too long for a small screen', async () => {
    for (const locale of ['en', 'de', 'es', 'fr', 'it', 'nl', 'pt', 'tr']) {
      await page?.context().close();
      await open(`<date-shortcut-input mode="datetime-range" locale="${locale}"></date-shortcut-input>`, { viewport: { width: 320, height: 700 } });
      await field().fill('5.5. 9:00 - ');
      await field().fill(`${locale === 'en' ? 'mon' : locale === 'tr' ? 'pzt' : 'lun'} 9:00 - `);
      expect(await host().locator('[part=list]').evaluate((list) => list.scrollWidth - list.clientWidth)).toBeLessThanOrEqual(0);
    }
  });

  it('hides when the field is scrolled out of sight', async () => {
    await open('<div style="height: 200px; overflow: auto"><date-shortcut-input></date-shortcut-input><p style="height: 900px"></p></div>');
    await field().click();
    expect(await host().getByRole('listbox').isVisible()).toBe(true);
    await page.evaluate(() => (document.querySelector('div')!.scrollTop = 500));
    await expect.poll(() => host().locator('[part=list]').isVisible()).toBe(false);
    await page.evaluate(() => (document.querySelector('div')!.scrollTop = 0));
    await expect.poll(() => host().locator('[part=list]').isVisible()).toBe(true);
  });

  it('keeps the highlight on the same date when the options change', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    const chosen = await host().locator('[aria-selected=true]').textContent();
    await set({ min: 'tomorrow' });
    expect(await host().locator('[aria-selected=true]').textContent()).toBe(chosen);
  });

  it('is not cut off by its surroundings and stays on a small screen', async () => {
    await open(
      '<div style="overflow: hidden; height: 60px"><date-shortcut-input mode="range"></date-shortcut-input></div>',
      { viewport: { width: 320, height: 640 } },
    );
    await field().click();
    await page.keyboard.type('last 7 y');
    const { x, width } = await box();
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(320);
    await options().first().click();
    expect(await value()).toBe('2017-05-16/2024-05-15');
  });

  it('is not squeezed at the edge of the window', async () => {
    for (const dir of ['ltr', 'rtl']) {
      await page?.context().close();
      await open(
        `<div dir="${dir}" style="position: absolute; ${dir === 'ltr' ? 'right' : 'left'}: 8px">
          <date-shortcut-input style="width: 9em"></date-shortcut-input></div>`,
        { viewport: { width: 1000, height: 640 } },
      );
      await field().click();
      await page.keyboard.type('next');
      const isCut = await page.locator('[part=option-text]').evaluateAll((texts) => texts.some((text) => text.scrollWidth > text.clientWidth));
      expect(isCut).toBe(false);
      const { x, width } = await box();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + width).toBeLessThanOrEqual(1000);
      const input = (await host().boundingBox())!;
      if (dir === 'ltr') expect(x).toBeLessThan(input.x);
      else expect(x + width).toBeGreaterThan(input.x + input.width);
    }
  });

  it('stays with the field when the page moves', async () => {
    await open('<p id="above"></p><date-shortcut-input></date-shortcut-input>');
    await field().click();
    const { y } = await box();
    await page.evaluate(() => (document.querySelector<HTMLElement>('#above')!.style.height = '100px'));
    await expect.poll(async () => (await box()).y).toBeGreaterThan(y + 50);
  });

  it('is no stop for the Tab key, even when it scrolls', async () => {
    await open('<date-shortcut-input></date-shortcut-input><input id="next">', { viewport: { width: 600, height: 180 } });
    await field().click();
    const scrolls = await host().locator('[part=list]').evaluate((list) => list.scrollHeight > list.clientHeight);
    expect(scrolls).toBe(true);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement!.id)).toBe('next');
  });

  it('has enough contrast, light and dark', async () => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page?.context().close();
      await open(`<style>html { color-scheme: light dark }</style><date-shortcut-input></date-shortcut-input>`, { colorScheme });
      await field().click();
      await page.keyboard.type('fr');
      const contrast = await host().locator('[aria-selected=true]').evaluate((option) => {
        const { color, backgroundColor } = getComputedStyle(option);
        const [text, background] = [color, backgroundColor].map((value) => {
          const [r = 0, g = 0, b = 0] = value.match(/\d+/g)!.map((part) => {
            const share = Number(part) / 255;
            return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
        }) as [number, number];
        return Math.max(text, background) / Math.min(text, background);
      });
      expect(contrast).toBeGreaterThan(4.5);
    }
  });

  it('goes away with the element', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.evaluate(() => {
      const element = document.querySelector('date-shortcut-input')!;
      element.remove();
      document.body.append(element);
    });
    expect(await options().count()).toBe(0);
    await field().click();
    expect(await options().count()).toBe(8);
  });
});

describe('a page that changes around the field', () => {
  it('is styled in another document', async () => {
    await open('<date-shortcut-input value="2024-05-24"></date-shortcut-input><iframe></iframe>');
    const styles = await host().evaluate((element) => {
      const count = () => element.shadowRoot!.adoptedStyleSheets.length;
      document.querySelector('iframe')!.contentDocument!.body.append(element);
      const moved = [count(), getComputedStyle(element).display];
      document.body.append(element);
      return [...moved, count()];
    });
    expect(styles).toEqual([1, 'inline-grid', 1]);
  });

  it('tells the page when a rejected text becomes a value', async () => {
    await open('<date-shortcut-input id="a" min="2024-05-20"></date-shortcut-input>');
    await field().fill('5/17/2024');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('');
    await takeLog(page);
    await set({ min: '2024-05-01' });
    expect(await value()).toBe('2024-05-17');
    expect(await takeLog(page)).toEqual(['input a 2024-05-17', 'change a 2024-05-17']);
  });

  it('says nothing about that if the page has set another value in the meantime', async () => {
    await open('<date-shortcut-input id="a" min="2024-05-20"></date-shortcut-input>');
    await field().fill('5/17/2024');
    await page.keyboard.press('Tab');
    await takeLog(page);
    await host().evaluate((element) => {
      const input = element as DateShortcutInputElement;
      input.min = '2024-05-01';
      input.value = '2024-05-22';
    });
    expect(await value()).toBe('2024-05-22');
    expect(await takeLog(page)).toEqual([]);
  });

  it('keeps the message and the caret when options are set again', async () => {
    await open('<date-shortcut-input required></date-shortcut-input>');
    await field().fill('xyzzy');
    await page.keyboard.press('Tab');
    expect(await message()).toBe('This is not a date.');
    await set({ options: { weekStart: 1 } });
    await set({ options: { weekStart: 1 } });
    await set({ max: '2030-01-01' });
    expect(await message()).toBe('This is not a date.');

    await set({ value: '2024-05-17' });
    await field().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Escape');
    await set({ options: { weekStart: 1, shortcuts: { payday: '25th' } } });
    await page.keyboard.press('Backspace');
    expect(await field().inputValue()).toBe('Fri, May 17, 202');
  });

  it('notices options that were changed in place', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await host().evaluate((element) => {
      const input = element as DateShortcutInputElement;
      input.options = { shortcuts: { payday: '25th' } };
      const { options } = input;
      options.shortcuts!.payday = '26th';
      input.options = options;
    });
    await field().fill('payday');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-26');
  });

  it('shows the new message of setCustomValidity', async () => {
    await open('<date-shortcut-input value="2024-05-17"></date-shortcut-input>');
    const complain = (text: string) => host().evaluate((element, text) => {
      const input = element as DateShortcutInputElement;
      input.setCustomValidity(text);
      input.reportValidity();
    }, text);
    await field().focus();
    await page.keyboard.press('Tab');
    await complain('Taken');
    expect(await message()).toBe('Taken');
    await host().evaluate((element) => (element as DateShortcutInputElement).setCustomValidity('Closed'));
    expect(await message()).toBe('Closed');
    await host().evaluate((element) => (element as DateShortcutInputElement).setCustomValidity(''));
    expect(await message()).toBe('');
  });

  it('lets a message of the page win over its own', async () => {
    await open('<date-shortcut-input required></date-shortcut-input>');
    const state = () => host().evaluate((element) => {
      const { validity, validationMessage } = element as DateShortcutInputElement;
      return [validity.valueMissing, validity.customError, validationMessage];
    });
    const complain = (text: string) => host().evaluate((element, text) => (element as DateShortcutInputElement).setCustomValidity(text), text);
    expect(await state()).toEqual([true, false, 'Enter a date.']);
    await complain('We need to know when.');
    expect(await state()).toEqual([true, true, 'We need to know when.']);
    await set({ value: 'today' });
    expect(await state()).toEqual([false, true, 'We need to know when.']);
    await complain('');
    expect(await state()).toEqual([false, false, '']);
  });

  it('asks for a range in a field for ranges, however its mode is written', async () => {
    await open('<date-shortcut-input mode="Range" required></date-shortcut-input>');
    const complaint = () => host().evaluate((element) => (element as DateShortcutInputElement).validationMessage);
    expect(await complaint()).toBe('Enter a date range.');
    await field().fill('blah');
    expect(await complaint()).toBe('This is not a date range.');
    await field().fill('mon - fri');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-20/2024-05-24');
  });

  it('puts the completion behind the text, also if a page only styles the input', async () => {
    await open('<style>::part(input) { padding: 12px 30px; font: 700 22px monospace; letter-spacing: 2px }</style><date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('tom');
    expect(await ghost()).toBe('orrow');
    const same = await host().evaluate((element) => {
      const [input, shown] = ['input', 'ghost'].map((part) => getComputedStyle(element.shadowRoot!.querySelector(`[part=${part}]`)!));
      return (['paddingLeft', 'paddingTop', 'fontSize', 'fontWeight', 'fontFamily', 'letterSpacing'] as const).map((name) => input![name] === shown![name]);
    });
    expect(same).toEqual([true, true, true, true, true, true]);
  });

  it('keeps the day of a value with a time where there is no room for one', async () => {
    await open('<date-shortcut-input value="2024-05-20T10:00"></date-shortcut-input>');
    expect(await value()).toBe('2024-05-20');
    await set({ value: '2024-05-21T10:00:00Z' });
    expect(await value()).toBe('2024-05-21');
    await set({ mode: 'range', value: '2024-05-20T10:00/2024-05-22T12:00' });
    expect(await value()).toBe('2024-05-20/2024-05-22');
  });

  it('warns about a value that cannot be read', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    const warning = page.waitForEvent('console', (entry) => entry.type() === 'warning');
    await set({ value: 'xyzzy' });
    expect((await warning).text()).toContain('"xyzzy" is not a date');
  });

  it('takes the attributes that JSX writes on a server', async () => {
    await open('<date-shortcut-input mode="datetime" timeZone="Asia/Tokyo" defaultTime="09:00"></date-shortcut-input>');
    await field().fill('today');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('2024-05-15T09:00');
  });

  it('checks relative limits again when someone comes back to the page', async () => {
    await open('<date-shortcut-input value="today" min="today"></date-shortcut-input>');
    const isValid = () => host().evaluate((element) => (element as DateShortcutInputElement).validity.valid);
    expect(await isValid()).toBe(true);
    await page.clock.setFixedTime(new Date('2024-05-16T10:00:00Z'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect(await isValid()).toBe(false);
  });

  it('says how far away the date is on that day', async () => {
    await open('<date-shortcut-input value="2024-05-17"></date-shortcut-input>');
    const hint = () => host().locator('[part=hint]').textContent();
    expect(await hint()).toBe('in 2 days');
    await page.clock.setFixedTime(new Date('2024-05-16T10:00:00Z'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect(await hint()).toBe('tomorrow');
  });

  it('follows the text of its labels', async () => {
    await open('<label for="a">Due</label><p id="help">Any day</p><date-shortcut-input id="a" aria-describedby="help"></date-shortcut-input>');
    expect(await field().getAttribute('aria-label')).toBe('Due');
    await page.evaluate(() => {
      document.querySelector('label')!.textContent = 'Fällig';
      document.querySelector('#help')!.firstChild!.nodeValue = 'Irgendein Tag';
    });
    await expect.poll(() => field().getAttribute('aria-label')).toBe('Fällig');
    expect(await host().locator('[part=description]').textContent()).toBe('Irgendein Tag');
  });

  it('is named by a label that comes after it', async () => {
    await open('');
    await page.evaluate(() => {
      const element = Object.assign(document.createElement('date-shortcut-input'), { id: 'a' });
      const label = Object.assign(document.createElement('label'), { htmlFor: 'a', textContent: 'Due' });
      document.body.append(element, label);
    });
    await expect.poll(() => field().getAttribute('aria-label')).toBe('Due');
  });

  it('is named as other fields are, by pictures and names of elements', async () => {
    await open('<label for="a"><img alt="Due date"><span style="visibility:hidden">secret</span></label><span id="b" aria-label="Start day">1</span><date-shortcut-input id="a"></date-shortcut-input>');
    expect(await field().getAttribute('aria-label')).toBe('Due date');
    expect(await page.getByLabel('Due date').count()).toBe(1);
    await host().evaluate((element) => element.setAttribute('aria-labelledby', 'b'));
    expect(await field().getAttribute('aria-label')).toBe('Start day');
  });

  it('checks a relative limit again before the form is sent', async () => {
    await open('<form><date-shortcut-input name="a" mode="datetime" min="now"></date-shortcut-input><button>Go</button></form>');
    await page.evaluate(() => document.querySelector('form')!.addEventListener('submit', (event) => {
      event.preventDefault();
      (window as unknown as { log: string[] }).log.push('submit');
    }));
    await field().fill('in 5 minutes');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await takeLog(page);
    await page.clock.setFixedTime(new Date('2024-05-15T10:30:00Z'));
    await page.getByRole('button').click();
    expect(await takeLog(page)).toEqual([]);
    expect(await message()).toContain('The earliest date is');
    expect(await host().evaluate((element) => (element as DateShortcutInputElement).checkValidity())).toBe(false);
  });

  it('tells a framework that moves the field about the date when it is done', async () => {
    await open('<div id="list"><date-shortcut-input id="a"></date-shortcut-input><p>Other</p></div>');
    await field().click();
    await page.keyboard.type('monday');
    const during = await page.evaluate(() => {
      const list = document.querySelector('#list')!;
      list.append(list.firstElementChild!);
      return (window as unknown as { log: string[] }).log.splice(0);
    });
    expect(during).toEqual([]);
    expect(await takeLog(page)).toEqual(['input a 2024-05-20', 'change a 2024-05-20']);
  });

  it('follows a description that comes and goes', async () => {
    await open('<form><date-shortcut-input aria-describedby="help problem"></date-shortcut-input><p id="help">Any day</p></form>');
    const description = () => host().locator('[part=description]').textContent();
    expect(await description()).toBe('Any day');
    await page.evaluate(() => document.querySelector('form')!.insertAdjacentHTML('beforeend', '<div id="problem"><p>Too late.</p><p>Try <b>Mon</b>day.</p><p style="display: none">secret</p></div>'));
    await expect.poll(description).toBe('Any day Too late. Try Monday.');
    await page.evaluate(() => document.querySelector('#problem')!.remove());
    await expect.poll(description).toBe('Any day');
  });

  it('follows the language of the shadow tree that it is in', async () => {
    await open('<div id="outer"></div>');
    const read = await page.evaluate(async () => {
      const root = document.querySelector('#outer')!.attachShadow({ mode: 'open' });
      root.innerHTML = '<section lang="de"><date-shortcut-input value="2024-05-17"></date-shortcut-input></section>';
      const text = () => root.querySelector('date-shortcut-input')!.shadowRoot!.querySelector('input')!.value;
      const before = text();
      root.querySelector('section')!.lang = 'fr';
      await new Promise((resolve) => setTimeout(resolve));
      return [before, text()];
    });
    expect(read).toEqual(['Fr., 17. Mai 2024', 'ven. 17 mai 2024']);
  });

  it('keeps as much of the value as another mode has room for, without a warning', async () => {
    await open('<date-shortcut-input mode="datetime-range" value="2024-05-17T09:00/2024-05-18T17:00"></date-shortcut-input>');
    const warnings: string[] = [];
    page.on('console', (entry) => warnings.push(entry.text()));
    const values: string[] = [];
    for (const mode of ['range', 'datetime', 'date'] as const) {
      await set({ mode });
      values.push(await value());
    }
    expect(values).toEqual(['2024-05-17/2024-05-18', '2024-05-17T09:00', '2024-05-17']);
    expect(warnings).toEqual([]);
  });

  it('closes the list when Enter sends the form', async () => {
    await open('<form><date-shortcut-input name="due"></date-shortcut-input><button>Send</button></form>');
    await page.evaluate(() => document.querySelector('form')!.addEventListener('submit', (event) => event.preventDefault()));
    await field().click();
    expect(await options().count()).toBe(8);
    await page.keyboard.press('Enter');
    expect(await options().count()).toBe(0);
  });
});

describe('values and options that do not fit at once', () => {
  it('keeps the day of a time in the hour that comes twice', async () => {
    await open('<date-shortcut-input time-zone="America/New_York" mode="datetime" value="2024-11-03T01:30:00-05:00"></date-shortcut-input>');
    expect(await value()).toBe('2024-11-03T01:30-05:00');
    await set({ mode: 'date' });
    expect(await value()).toBe('2024-11-03');
    await set({ mode: 'range', value: '2024-11-03T01:30-05:00/2024-11-04T10:00' });
    expect(await value()).toBe('2024-11-03/2024-11-04');
  });

  it('reads what functions return in English too', async () => {
    await open('<div lang="de"><date-shortcut-input></date-shortcut-input></div>');
    await host().evaluate((element) => {
      (element as DateShortcutInputElement).options = {
        min: () => 'today', max: () => 'nächsten Freitag', shortcuts: { abgabe: () => 'tomorrow', zahltag: () => 'Freitag', nie: () => 'xyzzy' },
      };
    });
    for (const [text, iso] of [['abgabe', '2024-05-16'], ['zahltag', '2024-05-17']] as const) {
      await field().fill(text);
      await page.keyboard.press('Enter');
      expect(await value()).toBe(iso);
    }
    const isTooEarly = async (day: string) => {
      await set({ value: day });
      return host().evaluate((element) => {
        const { validity } = element as DateShortcutInputElement;
        return [validity.rangeUnderflow, validity.rangeOverflow];
      });
    };
    expect(await isTooEarly('2024-05-14')).toEqual([true, false]);
    expect(await isTooEarly('2024-05-15')).toEqual([false, false]);
    expect(await isTooEarly('2024-05-25')).toEqual([false, true]);
  });

  it('shows the complaint of a change handler when the field is left for the first time', async () => {
    await open('<date-shortcut-input></date-shortcut-input><button>x</button>');
    await host().evaluate((element) => {
      const input = element as DateShortcutInputElement;
      input.addEventListener('change', () => {
        input.setCustomValidity(input.value === '2024-05-17' ? 'Taken' : '');
        input.reportValidity();
      });
    });
    await field().click();
    await page.keyboard.type('fri');
    await page.keyboard.press('Tab');
    expect(await value()).toBe('2024-05-17');
    expect(await message()).toBe('Taken');
  });

  it('goes back to a value that fits after the mode changed in the middle of typing', async () => {
    await open('<date-shortcut-input mode="datetime" value="2024-05-20T10:00"></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('fri');
    await set({ mode: 'date' });
    expect(await field().inputValue()).toBe('fri');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    expect(await value()).toBe('2024-05-20');
    expect(await field().inputValue()).toBe('Mon, May 20, 2024');
  });

  it('is named without the hidden parts of its label', async () => {
    await open('<label for="a">Due <span aria-hidden="true">*</span><span hidden>secret</span></label><date-shortcut-input id="a"></date-shortcut-input><p id="b" hidden>Any day</p>');
    expect(await field().getAttribute('aria-label')).toBe('Due');
    await host().evaluate((element) => element.setAttribute('aria-describedby', 'b'));
    expect(await host().locator('[part=description]').textContent()).toBe('Any day');
  });

  it('offers a date with day and month the other way around, but does not choose it', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('17/5/2024');
    expect(await optionTexts()).toEqual(['5/17/2024']);
    await page.keyboard.press('Enter');
    expect(await value()).toBe('');
    await field().click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-17');
  });

  it('has no name where a framework says null', async () => {
    await open('<date-shortcut-input name="due"></date-shortcut-input>');
    expect(await host().evaluate((element) => {
      (element as unknown as { name: null }).name = null;
      return element.hasAttribute('name');
    })).toBe(false);
  });
});

describe('touch', () => {
  it('does not move a button away from under a tap', async () => {
    await open('<date-shortcut-input style="display: flex"></date-shortcut-input><button style="height: 24px">Next</button>', { isMobile: true, hasTouch: true });
    await page.evaluate(() => {
      document.querySelector('button')!.addEventListener('click', () => document.body.setAttribute('data-clicked', ''));
    });
    await field().tap();
    await page.keyboard.type('xyzzy');
    await page.getByRole('button').tap({ position: { x: 10, y: 4 } });
    expect(await page.locator('body').getAttribute('data-clicked')).toBe('');
    await expect.poll(message).toBe('This is not a date.');
  });
});

describe('the width', () => {
  const widths = (selector: string) => page.locator(selector).evaluateAll((all) => all.map((element) => Math.round(element.getBoundingClientRect().width)));

  it('fits into any layout on a small screen', async () => {
    const element = '<date-shortcut-input mode="datetime-range" value="2024-05-17T09:00/2024-05-18T17:00"></date-shortcut-input>';
    const layouts = [
      `<fieldset>${element}</fieldset>`, `<div style="display: grid">${element}</div>`, `<div style="display: flex">${element}</div>`,
      `<div style="display: flex; flex-direction: column">${element}</div>`, `<fieldset><div style="display: flex">${element}</div></fieldset>`, `<p>${element}</p>`,
    ];
    await open(layouts.join(''), { viewport: { width: 375, height: 700 } });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    for (const width of await widths('date-shortcut-input')) expect(width).toBeGreaterThan(280);
  });

  it('does not depend on what the field says next to the text', async () => {
    await open('<date-shortcut-input style="font-size: 16px"></date-shortcut-input>');
    await field().click();
    await page.keyboard.type('quarter after next');
    expect(await widths('date-shortcut-input')).toEqual([320]);
    await page.keyboard.press('Enter');
    expect(await widths('date-shortcut-input')).toEqual([320]);
  });

  it('is set like that of any other element', async () => {
    await open(`
      <style>date-shortcut-input { font-size: 16px }</style>
      <date-shortcut-input></date-shortcut-input><br><date-shortcut-input mode="range"></date-shortcut-input><br>
      <date-shortcut-input mode="datetime-range"></date-shortcut-input><br><date-shortcut-input style="width: 200px"></date-shortcut-input>
      <div style="display: grid; width: 600px"><date-shortcut-input></date-shortcut-input></div>
      <div style="display: flex; flex-direction: column; width: 500px"><date-shortcut-input></date-shortcut-input></div>
      <div style="width: 450px"><date-shortcut-input style="display: block"></date-shortcut-input></div>`, { viewport: { width: 1000, height: 700 } });
    expect(await widths('date-shortcut-input')).toEqual([320, 400, 496, 200, 600, 500, 450]);
    expect(await widths('date-shortcut-input >> [part=field]')).toEqual([320, 400, 496, 200, 600, 500, 450]);
  });
});

describe('a page with habits of its own', () => {
  it('can set a value again while the list is open', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await set({ value: '2024-05-20' });
    await field().click();
    await page.keyboard.type('june 3');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-06-03');
    await page.keyboard.type('j');
    await set({ value: '2024-05-20' });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    expect(await value()).toBe('2024-05-20');
  });

  it('describes the field with a title if there is a label', async () => {
    await open('<label for="due">Due</label><date-shortcut-input id="due" title="The day it must arrive"></date-shortcut-input>');
    expect(await field().getAttribute('aria-label')).toBe('Due');
    expect(await host().locator('[part=description]').textContent()).toBe('The day it must arrive');
    await host().evaluate((element) => element.removeAttribute('title'));
    expect(await host().locator('[part=description]').textContent()).toBe('');
  });

  it('names the field with a title if there is nothing else', async () => {
    await open('<date-shortcut-input title="Due date"></date-shortcut-input>');
    expect(await field().getAttribute('aria-label')).toBe('Due date');
    await host().evaluate((element) => element.setAttribute('title', 'Deadline'));
    expect(await field().getAttribute('aria-label')).toBe('Deadline');
    await host().evaluate((element) => element.setAttribute('aria-label', 'End'));
    expect(await field().getAttribute('aria-label')).toBe('End');
  });

  it('may write its language with an underscore', async () => {
    await open('<div lang="de_DE"><date-shortcut-input value="2024-05-17"></date-shortcut-input></div>');
    expect(await field().inputValue()).toBe('Fr., 17. Mai 2024');
  });

  it('may set undefined, and properties after a server has written attributes', async () => {
    await open('<date-shortcut-input name="due" timezone="Asia/Tokyo"></date-shortcut-input>');
    expect(await host().evaluate((element) => {
      const field = element as DateShortcutInputElement;
      (field as { name?: string | undefined }).name = undefined;
      (field as { timeZone?: string | undefined }).timeZone = undefined;
      return [field.hasAttribute('name'), field.hasAttribute('timezone'), field.timeZone];
    })).toEqual([false, false, '']);
  });

  it('keeps its state when it resets the form, as React does after every action', async () => {
    await open('<form><button type="reset">Reset</button></form>');
    await page.evaluate(() => {
      // What a controlled binding does: the field is created with the state, and gets every change back.
      const element = document.createElement('date-shortcut-input') as DateShortcutInputElement;
      element.value = '2024-05-20';
      element.addEventListener('change', () => (element.value = element.value));
      document.forms[0]!.prepend(element);
    });
    const reset = () => page.evaluate(() => document.forms[0]!.reset());
    await reset();
    expect(await value()).toBe('2024-05-20');
    await field().fill('june 3');
    await page.keyboard.press('Tab');
    await reset();
    expect(await value()).toBe('2024-06-03');
    await set({ value: '' });
    await reset();
    expect(await value()).toBe('');
  });

  it('keeps the state of a field from a server as well', async () => {
    await open('<form><date-shortcut-input value="2024-05-20"></date-shortcut-input></form>');
    await host().evaluate((element) => {
      const field = element as DateShortcutInputElement;
      field.addEventListener('change', () => (field.value = field.value));
    });
    await field().fill('june 3');
    await page.keyboard.press('Tab');
    await page.evaluate(() => document.forms[0]!.reset());
    expect(await value()).toBe('2024-06-03');
    // An ordinary page has a default, which it can change.
    await host().evaluate((element) => ((element as DateShortcutInputElement).defaultValue = '2024-07-01'));
    await page.evaluate(() => document.forms[0]!.reset());
    expect(await value()).toBe('2024-07-01');
  });

  it('may set the value before the mode', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await set({ value: '2024-05-22T15:30' });
    expect(await value()).toBe('2024-05-22');
    await set({ mode: 'datetime' });
    expect(await value()).toBe('2024-05-22T15:30');
    await set({ value: '2024-05-22T15:30/2024-05-24T09:00' });
    await set({ mode: 'datetime-range' });
    expect(await value()).toBe('2024-05-22T15:30/2024-05-24T09:00');
  });

  it('is empty for a value that no mode can read', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    const warnings: string[] = [];
    page.on('console', (entry) => warnings.push(entry.text()));
    const broken = [
      ['range', '2024-05-20/2024-05-10'], ['range', '2024-05-20/2024-02-30'], ['range', '2024-05-20/nonsense'],
      ['datetime-range', '2024-05-20T17:00/2024-05-20T09:00'], ['datetime', '2024-05-17T25:00'], ['date', '2024-05-17garbage'],
    ] as const;
    for (const [mode, given] of broken) {
      await set({ mode, value: '2024-05-17' });
      await set({ value: given });
      expect(await value(), given).toBe('');
      expect(warnings.splice(0).join(), given).toContain(`"${given}" is not a`);
    }
    await set({ mode: undefined });
    expect(await host().getAttribute('mode')).toBeNull();
  });

  it('can be moved to another form with its property, as frameworks do', async () => {
    await open('<form id="one"><date-shortcut-input name="a" value="2024-05-17"></date-shortcut-input></form><form id="two"></form>');
    const move = (id: string | null) => host().evaluate((element, form) => {
      (element as DateShortcutInputElement).form = form;
      return [(element as DateShortcutInputElement).form?.id, element.getAttribute('form'), new FormData(document.forms[1]).get('a')];
    }, id);
    expect(await move('two')).toEqual(['two', 'two', '2024-05-17']);
    expect(await move(null)).toEqual(['one', null, null]);
  });

  it('may change the mode while a mistake is in the field', async () => {
    await open('<date-shortcut-input mode="range" value="2024-05-21/2024-05-24"></date-shortcut-input>');
    await field().fill('garb');
    await page.keyboard.press('Tab');
    await set({ mode: 'date' });
    await field().click();
    await page.keyboard.press('Escape');
    if ((await value()) === '') await page.keyboard.press('Escape');
    expect(await value()).toBe('2024-05-21');
  });

  it('may have English shortcuts that mean something else in its own language', async () => {
    await open('<div lang="fr"><date-shortcut-input value="mar 15"></date-shortcut-input></div>');
    expect(await value()).toBe('2025-03-15');
    await host().evaluate((element) => {
      (element as DateShortcutInputElement).options = { shortcuts: { noel: 'dec 25', fete: () => 'mar 14' } };
    });
    for (const [name, expected] of [['noel', '2024-12-25'], ['fete', '2025-03-14']] as const) {
      await field().fill(name);
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      expect(await value()).toBe(expected);
    }
    // A page that names the language writes in it.
    await set({ locale: 'fr', value: 'mar 15' });
    expect(await value()).toBe('2024-10-15');
  });

  it('may scroll in a part of the page, and use a flexbox', async () => {
    await open('<main style="height:100vh;overflow:auto"><div style="height:1500px"></div><date-shortcut-input style="display:flex"></date-shortcut-input></main>', { viewport: { width: 500, height: 400 } });
    const { page: height, field: width, pane } = await page.evaluate(() => ({
      page: document.documentElement.scrollHeight,
      pane: document.querySelector('main')!.clientWidth,
      field: document.querySelector('date-shortcut-input')!.shadowRoot!.querySelector('[part=field]')!.getBoundingClientRect().width,
    }));
    expect(height).toBeLessThanOrEqual(420);
    expect(width).toBeCloseTo(pane, 0);
  });

  it('gets the date and the mistake back when someone returns to it', async () => {
    await open('');
    const html = `<!doctype html><html lang="en"><script type="module" src="/src/element.ts"></script>
      <form action="/away.html"><date-shortcut-input id="a" name="a"></date-shortcut-input><date-shortcut-input id="b" name="b"></date-shortcut-input>
      <button formnovalidate>Go</button></form>`;
    await page.route('**/form.html', (route) => route.fulfill({ contentType: 'text/html', body: html }));
    await page.route('**/away.html*', (route) => route.fulfill({ contentType: 'text/html', headers: { 'cache-control': 'no-store' }, body: 'Sent' }));
    await page.goto(new URL('/form.html', page.url()).href);
    await field('#a').fill('june 3');
    await field('#b').fill('tomorow blah');
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: 'Go' }).click();
    await page.waitForURL('**/away.html*');
    expect(new URL(page.url()).search).toBe('?a=2024-06-03&b=');
    await page.goBack();
    await expect.poll(() => field('#b').inputValue()).toBe('tomorow blah');
    expect(await field('#a').inputValue()).toBe('Mon, Jun 3, 2024');
    expect([await value('#a'), await value('#b')]).toEqual(['2024-06-03', '']);
  });

  it('has the name of its label when aria-label is empty', async () => {
    await open('<label>Due <date-shortcut-input aria-label=" "></date-shortcut-input></label>');
    expect(await field().getAttribute('aria-label')).toBe('Due');
  });

  it('keeps the list open when it is moved with moveBefore', async () => {
    await open('<div id="from"><date-shortcut-input></date-shortcut-input></div><div id="to"></div>');
    await field().click();
    await page.keyboard.type('tom');
    expect(await options().count()).toBeGreaterThan(0);
    const isMoved = await host().evaluate((element) => {
      const target = document.querySelector('#to') as HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void };
      target.moveBefore?.(element, null);
      return target.contains(element);
    });
    expect(isMoved).toBe(true);
    expect(await options().count()).toBeGreaterThan(0);
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-16');
  });

  it('reads a short year after a comma where only days are asked for', async () => {
    await open('<date-shortcut-input></date-shortcut-input>');
    await field().fill('May 20, 25');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2025-05-20');
  });

  it.each(['tra 2 ore', '2 ore '])('does not turn an amount of hours into a month: "%s"', async (text) => {
    await open('<date-shortcut-input mode="datetime" locale="it"></date-shortcut-input>');
    await field().click();
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-15T14:00');
  });
});
