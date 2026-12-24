import type { Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { DateShortcutInputElement } from '../../src/element';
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
const set = (properties: Pick<Partial<DateShortcutInputElement>, 'mode' | 'value'>) =>
  host().evaluate((element, given) => void Object.assign(element, given), properties);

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
    expect(await takeLog(page)).toEqual(['2024-05-15', '2024-05-15', '2024-05-16', 'nothing']);
  });

  it('is not a matter of where the mouse happens to be', async () => {
    await open('<date-shortcut-input></date-shortcut-input><p style="margin-top: 400px">text</p>');
    await field().click();
    await page.keyboard.type('next');
    await options().nth(4).hover();
    await page.locator('p').click();
    expect(await value()).toBe('2024-05-24');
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

  it('does not choose anything that was not typed', async () => {
    await open('<date-shortcut-input></date-shortcut-input><p style="margin-top: 400px">text</p>');
    await field().click();
    await page.locator('p').click();
    expect(await value()).toBe('');
    expect(await options().count()).toBe(0);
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
    expect(await data()).toEqual([]);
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

  it('fall back to English for a page in a language that is not built in', async () => {
    await open('<div lang="ja"><date-shortcut-input></date-shortcut-input></div>');
    await field().click();
    await page.keyboard.type('tomorrow');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-16');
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
      element.value = 'tomorrow';
      document.body.append(element);
      customElements.define('late-input', Late);
      return element.value;
    });
    expect(result).toBe('2024-05-16');
  });

  it('report mistakes without breaking the field', async () => {
    await open('');
    const errors: string[] = [];
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    await page.evaluate(() => (document.body.innerHTML = '<date-shortcut-input min="gibberish"></date-shortcut-input>'));
    expect(errors.join()).toContain('min: "gibberish" is not a date');
    await field().click();
    await page.keyboard.type('today');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('2024-05-15');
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

describe('the list', () => {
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
