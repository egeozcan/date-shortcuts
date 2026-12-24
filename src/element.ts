/**
 * `<date-shortcut-input>`: a text field that completes dates while they are typed. It is a form control like
 * the built-in ones, and an ARIA combobox for assistive technology.
 *
 * It sends `input` and `change` when its value changes, which is when a date is chosen and not while one is
 * being typed, and `preview` whenever another suggestion is highlighted.
 */

import { createDateShortcuts } from './index';
import { DateShortcutError } from './errors';
import { styles } from './element-styles';
import type { DateResult, DateShortcuts, DateShortcutsOptions, RangeResult, Suggestion } from './types';

export type DateShortcutInputMode = 'date' | 'datetime' | 'range';

type Result = DateResult | RangeResult;

const TAG_NAME = 'date-shortcut-input';

// Lets the module load where there is no DOM, as in server-side rendering.
const BaseElement = (globalThis.HTMLElement ?? class {}) as typeof HTMLElement;

let sheet: CSSStyleSheet | undefined;

function part<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  name: string,
  attributes: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.setAttribute('part', name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

export class DateShortcutInputElement extends BaseElement {
  static readonly formAssociated = true;

  static get observedAttributes(): string[] {
    return [
      'locale', 'mode', 'time-zone', 'prefer', 'default-time', 'min', 'max', 'value', 'placeholder', 'required',
      'readonly', 'aria-label',
    ];
  }

  readonly #internals: ElementInternals;
  readonly #input: HTMLInputElement;
  readonly #field: HTMLElement;
  readonly #ghost: HTMLElement;
  readonly #ghostTyped = document.createElement('span');
  readonly #ghostRest = document.createElement('span');
  readonly #hint: HTMLElement;
  readonly #list: HTMLElement;
  readonly #message: HTMLElement;
  readonly #status: HTMLElement;

  #options: DateShortcutsOptions = {};
  #dates: DateShortcuts | undefined;
  #result: Result | null = null;
  /** Text that was entered but is not a date. */
  #rejected: DateShortcutError | null = null;
  #suggestions: Suggestion[] = [];
  #active = -1;
  #preview: Suggestion | null = null;
  #isOpen = false;
  /** True while the text differs from the last committed value. */
  #isEditing = false;
  /** True once the value was set by the user or a script, after which the attribute no longer matters. */
  #isDirty = false;
  #isDisabled = false;

  constructor() {
    super();
    this.#internals = this.attachInternals();
    const root = this.attachShadow({ mode: 'open', delegatesFocus: true });
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(styles);
    }
    root.adoptedStyleSheets = [sheet];

    this.#field = part('div', 'field');
    this.#ghost = part('div', 'ghost', { 'aria-hidden': 'true' });
    this.#ghostTyped.className = 'typed';
    this.#ghost.append(this.#ghostTyped, this.#ghostRest);
    this.#input = part('input', 'input', {
      type: 'text',
      role: 'combobox',
      'aria-autocomplete': 'both',
      'aria-expanded': 'false',
      'aria-controls': 'list',
      'aria-describedby': 'message',
      autocomplete: 'off',
      autocapitalize: 'none',
      autocorrect: 'off',
      spellcheck: 'false',
      enterkeyhint: 'done',
    });
    this.#hint = part('span', 'hint', { 'aria-hidden': 'true' });
    this.#field.append(this.#ghost, this.#input, this.#hint);
    this.#list = part('div', 'list', { id: 'list', role: 'listbox', popover: 'manual', hidden: '' });
    this.#message = part('div', 'message', { id: 'message', hidden: '' });
    this.#status = part('div', 'status', { role: 'status', class: 'visually-hidden' });
    root.append(this.#field, this.#message, this.#list, this.#status);

    this.#input.addEventListener('input', (event) => {
      // The host sends its own event when its value changes.
      event.stopPropagation();
      this.#isEditing = true;
      this.#clearError();
      this.#update();
      this.#open();
    });
    this.#input.addEventListener('change', (event) => event.stopPropagation());
    this.#input.addEventListener('keydown', (event) => this.#onKeyDown(event));
    this.#input.addEventListener('click', () => {
      if (this.#isOpen || !this.#isEditable) return;
      this.#update();
      this.#open();
    });
    this.#input.addEventListener('focus', () => {
      this.#updateLabel();
      // A committed date is replaced as a whole, not edited letter by letter.
      if (!this.#isEditing) this.#input.select();
    });
    this.#input.addEventListener('blur', () => {
      this.#commitText();
      this.#close();
    });
    // Keeps the focus in the field when the list is used with a pointer.
    this.#list.addEventListener('pointerdown', (event) => event.preventDefault());
    this.#list.addEventListener('mousedown', (event) => event.preventDefault());
    this.#list.addEventListener('click', (event) => {
      const suggestion = this.#suggestions[this.#optionAt(event)];
      if (suggestion) this.#commit(suggestion.result);
    });
    this.addEventListener('invalid', () => this.#showError());
  }

  connectedCallback(): void {
    // Properties may have been set before the element was defined; run them through the setters.
    for (const name of ['options', 'value'] as const) {
      if (Object.prototype.hasOwnProperty.call(this, name)) {
        const value = (this as Record<string, unknown>)[name];
        delete (this as Record<string, unknown>)[name];
        (this as Record<string, unknown>)[name] = value;
      }
    }
    this.#dates = undefined;
    if (!this.#isEditing) this.#reload();
    this.#updateLabel();
  }

  disconnectedCallback(): void {
    this.#close();
  }

  /** Reads the value again after the options changed. */
  #reload(): void {
    // The same moment can be another day in another time zone, so go through the ISO text.
    this.#setFrom(this.#isDirty ? this.value : (this.getAttribute('value') ?? ''));
  }

  attributeChangedCallback(name: string, previous: string | null, value: string | null): void {
    if (previous === value) return;
    if (name === 'placeholder') this.#input.placeholder = value ?? '';
    else if (name === 'readonly') this.#input.readOnly = value !== null;
    else if (name === 'aria-label') this.#updateLabel();
    else if (name === 'value') {
      if (!this.#isDirty && this.isConnected) this.#setFrom(value ?? '');
    } else if (name === 'required') {
      if (this.isConnected) this.#validate();
    } else {
      this.#dates = undefined;
      if (!this.isConnected) return;
      if (this.#isEditing) this.#update();
      else this.#reload();
    }
  }

  formDisabledCallback(isDisabled: boolean): void {
    this.#isDisabled = isDisabled;
    this.#input.disabled = isDisabled;
    if (isDisabled) this.#close();
  }

  formResetCallback(): void {
    this.#isDirty = false;
    this.#setFrom(this.getAttribute('value') ?? '');
  }

  formStateRestoreCallback(state: string | File | FormData | null): void {
    if (typeof state === 'string') this.value = state;
  }

  /** The value in ISO form: "2024-05-17", "2024-05-17T17:00", or "2024-05-13/2024-05-17" for ranges. */
  get value(): string {
    return this.#result?.iso ?? '';
  }

  /** Takes an ISO value or any other shortcut, such as "today". */
  set value(value: string) {
    this.#isDirty = true;
    this.#setFrom(String(value ?? ''));
  }

  /** The complete result, or null if the field is empty or its text is not a date. */
  get result(): Result | null {
    return this.#result;
  }

  /** The suggestion that is highlighted at the moment. The event `preview` tells when it changes. */
  get suggestion(): Suggestion | null {
    return this.#preview;
  }

  /** The date (or start of the range) as an exact moment. */
  get valueAsDate(): Date | null {
    if (!this.#result) return null;
    return new Date((this.#result.kind === 'range' ? this.#result.start : this.#result).date);
  }

  /** Options of the engine that have no attribute, such as `shortcuts` and `holidays`. Attributes win. */
  get options(): DateShortcutsOptions {
    return this.#options;
  }

  set options(options: DateShortcutsOptions) {
    this.#options = options ?? {};
    this.#dates = undefined;
    if (this.isConnected && !this.#isEditing) this.#reload();
  }

  /** The engine behind the field. */
  get dates(): DateShortcuts {
    return (this.#dates ??= this.#createEngine());
  }

  get mode(): DateShortcutInputMode {
    const mode = this.getAttribute('mode');
    return mode === 'datetime' || mode === 'range' ? mode : 'date';
  }

  set mode(mode: DateShortcutInputMode) {
    this.setAttribute('mode', mode);
  }

  get name(): string {
    return this.getAttribute('name') ?? '';
  }

  set name(name: string) {
    this.setAttribute('name', name);
  }

  get disabled(): boolean {
    return this.hasAttribute('disabled');
  }

  set disabled(isDisabled: boolean) {
    this.toggleAttribute('disabled', Boolean(isDisabled));
  }

  get required(): boolean {
    return this.hasAttribute('required');
  }

  set required(isRequired: boolean) {
    this.toggleAttribute('required', Boolean(isRequired));
  }

  get readOnly(): boolean {
    return this.hasAttribute('readonly');
  }

  set readOnly(isReadOnly: boolean) {
    this.toggleAttribute('readonly', Boolean(isReadOnly));
  }

  get form(): HTMLFormElement | null {
    return this.#internals.form;
  }

  get labels(): NodeList {
    return this.#internals.labels;
  }

  get validity(): ValidityState {
    return this.#internals.validity;
  }

  get validationMessage(): string {
    return this.#internals.validationMessage;
  }

  get willValidate(): boolean {
    return this.#internals.willValidate;
  }

  checkValidity(): boolean {
    return this.#internals.checkValidity();
  }

  reportValidity(): boolean {
    return this.#internals.reportValidity();
  }

  get #isEditable(): boolean {
    return !this.#isDisabled && !this.readOnly;
  }

  #createEngine(): DateShortcuts {
    const { mode } = this;
    const attribute = (name: string) => this.getAttribute(name) ?? undefined;
    const options: DateShortcutsOptions = { ...this.#options, allowTime: mode === 'datetime' };
    const given: DateShortcutsOptions = {
      locale: attribute('locale') ?? options.locale,
      timeZone: attribute('time-zone') ?? options.timeZone,
      prefer: (attribute('prefer') as DateShortcutsOptions['prefer']) ?? options.prefer,
      min: attribute('min') ?? options.min,
      max: attribute('max') ?? options.max,
      // A date and time field always has a time, so that its value always has the same form.
      defaultTime: mode === 'datetime' ? (attribute('default-time') ?? options.defaultTime ?? '00:00') : undefined,
    };
    const merged = { ...options, ...given };
    if (merged.locale === undefined) {
      // Follow the language of the page as far as there is a vocabulary for it.
      const lang = this.closest('[lang]')?.getAttribute('lang') || 'en';
      try {
        return createDateShortcuts({ ...merged, locale: lang });
      } catch (error) {
        if (!(error instanceof RangeError) || !error.message.startsWith('locale:')) return this.#fallBack(error);
      }
    }
    try {
      return createDateShortcuts(merged);
    } catch (error) {
      return this.#fallBack(error);
    }
  }

  /** A mistake in one attribute should be loud for the developer, but not leave users with a dead field. */
  #fallBack(error: unknown): DateShortcuts {
    console.error(`<${this.localName}>`, error);
    const { mode } = this;
    return createDateShortcuts(mode === 'datetime' ? { defaultTime: '00:00' } : { allowTime: false });
  }

  #read(text: string, dates = this.dates): Result | DateShortcutError {
    const parsed = this.mode === 'range' ? dates.safeParseRange(text) : dates.safeParse(text);
    return parsed.ok ? parsed.value : parsed.error;
  }

  #suggest(text: string): Suggestion[] {
    return this.mode === 'range' ? this.dates.suggestRange(text) : this.dates.suggest(text);
  }

  /** Sets the value from a script, without events. */
  #setFrom(text: string): void {
    this.#rejected = null;
    // Like the built-in fields, accept a value outside of the limits and call it invalid.
    const result = text.trim() ? this.#read(text, this.dates.with({ min: undefined, max: undefined })) : null;
    this.#result = result instanceof DateShortcutError ? null : result;
    this.#isEditing = false;
    this.#input.value = this.#result ? this.dates.format(this.#result) : '';
    this.#clearError();
    this.#afterChange();
    this.#close();
  }

  #commit(result: Result | null): void {
    const previous = this.value;
    this.#rejected = null;
    this.#result = result;
    this.#isDirty = true;
    this.#isEditing = false;
    this.#input.value = result ? this.dates.format(result) : '';
    this.#clearError();
    this.#afterChange();
    this.#close();
    if (result) this.#status.textContent = this.#input.value;
    this.#notify(previous);
  }

  /** Takes over what was typed: the highlighted suggestion, or without a list the text itself. */
  #commitText(): void {
    if (!this.#isEditing) return;
    const text = this.#input.value.trim();
    if (!text) {
      this.#commit(null);
      return;
    }
    const highlighted = this.#isOpen ? this.#suggestions[this.#active] : undefined;
    const result = highlighted?.result ?? this.#read(text);
    if (!(result instanceof DateShortcutError)) {
      this.#commit(result);
      return;
    }
    const previous = this.value;
    // Keep the text, so that a mistake can be corrected instead of typed again.
    this.#rejected = result;
    this.#result = null;
    this.#isDirty = true;
    this.#isEditing = false;
    this.#afterChange();
    this.#showError();
    this.#close();
    this.#notify(previous);
  }

  #notify(previous: string): void {
    if (this.value === previous) return;
    this.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    this.dispatchEvent(new Event('change', { bubbles: true }));
  }

  #afterChange(): void {
    this.#suggestions = [];
    this.#active = -1;
    this.#internals.setFormValue(this.value || null);
    this.#validate();
    this.#render();
  }

  #validate(): void {
    const { messages } = this.dates.locale;
    const fail = (flags: ValidityStateFlags, message: string) => this.#internals.setValidity(flags, message, this.#input);
    // The value may have been set by a script, or the limits may have moved since.
    const error = this.#rejected ?? (this.#result ? this.#read(this.value) : null);
    if (error instanceof DateShortcutError) {
      const limit = error.limit ?? '';
      if (error.code === 'too_early') fail({ rangeUnderflow: true }, messages.tooEarly.replace('{limit}', limit));
      else if (error.code === 'too_late') fail({ rangeOverflow: true }, messages.tooLate.replace('{limit}', limit));
      else fail({ badInput: true }, messages.invalid);
    } else if (this.required && !this.#result) {
      fail({ valueMissing: true }, messages.required);
    } else {
      this.#internals.setValidity({});
      this.#clearError();
    }
  }

  #showError(): void {
    const { validationMessage } = this.#internals;
    if (!validationMessage) return;
    this.#input.setAttribute('aria-invalid', 'true');
    this.#message.textContent = validationMessage;
    this.#message.hidden = false;
    this.#status.textContent = validationMessage;
  }

  #clearError(): void {
    this.#input.removeAttribute('aria-invalid');
    this.#message.hidden = true;
    this.#message.textContent = '';
  }

  #updateLabel(): void {
    const own = this.getAttribute('aria-label');
    const labels = [...(this.#internals.labels ?? [])].map((label) => {
      // A label that wraps the field contains nothing of its text, which lives in the shadow tree.
      return (label.textContent ?? '').trim();
    });
    const name = own ?? labels.filter(Boolean).join(' ');
    if (name) this.#input.setAttribute('aria-label', name);
    else this.#input.removeAttribute('aria-label');
  }

  /** Reads the current text and offers completions for it. */
  #update(): void {
    const text = this.#input.value;
    this.#suggestions = this.#suggest(this.#isEditing ? text : '');
    this.#active = this.#isEditing && text.trim() && this.#suggestions.length > 0 ? 0 : -1;
    this.#list.replaceChildren(
      ...this.#suggestions.map((suggestion, i) => {
        const option = part('div', 'option', { role: 'option', id: `option-${i}`, 'aria-selected': 'false' });
        const text = part('span', 'option-text');
        const { completion } = suggestion;
        const typed = part('span', 'option-typed');
        typed.textContent = completion ? suggestion.text.slice(0, -completion.length) : suggestion.text;
        text.append(typed, completion);
        const label = part('span', 'option-label');
        label.textContent = suggestion.label;
        const hint = part('span', 'option-hint');
        hint.textContent = suggestion.hint;
        // Spaces keep the three columns apart for screen readers.
        option.append(text, ' ', label, ' ', hint);
        return option;
      }),
    );
    this.#activate(this.#active);
  }

  #activate(index: number): void {
    this.#active = index;
    [...this.#list.children].forEach((option, i) => option.setAttribute('aria-selected', String(i === index)));
    if (index >= 0 && this.#isOpen) {
      this.#input.setAttribute('aria-activedescendant', `option-${index}`);
      this.#list.children[index]?.scrollIntoView({ block: 'nearest' });
    } else {
      this.#input.removeAttribute('aria-activedescendant');
    }
    this.#render();
  }

  #render(): void {
    const active = this.#isEditing && this.#isOpen ? this.#suggestions[this.#active] : undefined;
    const fits = this.#input.scrollWidth <= this.#input.clientWidth;
    this.#ghostTyped.textContent = this.#input.value;
    this.#ghostRest.textContent = active && fits && this.#continues(active) ? active.completion : '';
    const result = active?.result ?? (this.#isEditing ? null : this.#result);
    this.#hint.textContent = result ? (active?.hint ?? this.dates.hint(result)) : '';

    const preview = (this.#isOpen && this.#suggestions[this.#active]) || null;
    if (preview === this.#preview) return;
    this.#preview = preview;
    this.dispatchEvent(new Event('preview'));
  }

  /** True if the completion can be shown right behind the text. */
  #continues({ text, completion }: Suggestion): boolean {
    return completion !== '' && text === this.#input.value.trimStart() + completion;
  }

  #open(): void {
    if (!this.#isEditable || this.#suggestions.length === 0) {
      this.#close();
      return;
    }
    if (!this.#isOpen) {
      this.#isOpen = true;
      this.#list.hidden = false;
      this.#list.showPopover?.();
      this.#input.setAttribute('aria-expanded', 'true');
      window.addEventListener('scroll', this.#place, { capture: true, passive: true });
      window.addEventListener('resize', this.#place);
    }
    this.#place();
    this.#activate(this.#active);
  }

  #close(): void {
    if (!this.#isOpen) return;
    this.#isOpen = false;
    if (this.#list.isConnected) this.#list.hidePopover?.();
    this.#list.hidden = true;
    this.#input.setAttribute('aria-expanded', 'false');
    this.#input.removeAttribute('aria-activedescendant');
    window.removeEventListener('scroll', this.#place, { capture: true });
    window.removeEventListener('resize', this.#place);
    this.#render();
  }

  /** Does what Enter does in a built-in field: presses the submit button of the form. */
  #submit(): void {
    const { form } = this;
    if (!form) return;
    const button = [...form.elements].find(
      (element): element is HTMLButtonElement | HTMLInputElement =>
        (element instanceof HTMLButtonElement || element instanceof HTMLInputElement) && element.type === 'submit',
    );
    if (button) button.click();
    else form.requestSubmit();
  }

  /** Puts the list below the field, or above it if there is more room. */
  readonly #place = (event?: Event): void => {
    // Scrolling the list itself moves nothing.
    if (event?.type === 'scroll' && event.composedPath().includes(this.#list)) return;
    const field = this.#field.getBoundingClientRect();
    const gap = 4;
    const below = window.innerHeight - field.bottom - 2 * gap;
    const above = field.top - 2 * gap;
    const { style } = this.#list;
    style.maxHeight = '';
    const isAbove = this.#list.offsetHeight > below && above > below;
    style.maxHeight = `${Math.max(isAbove ? above : below, 80)}px`;
    style.minWidth = `${field.width}px`;
    const left = Math.min(field.left, window.innerWidth - this.#list.offsetWidth - gap);
    style.left = `${Math.max(left, gap)}px`;
    style.top = `${isAbove ? field.top - gap - this.#list.offsetHeight : field.bottom + gap}px`;
  };

  #optionAt(event: Event): number {
    const option = event.composedPath().find((node) => node instanceof Element && node.matches('[role=option]'));
    return option ? [...this.#list.children].indexOf(option as Element) : -1;
  }

  #onKeyDown(event: KeyboardEvent): void {
    if (event.isComposing || !this.#isEditable) return;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        if (!this.#isOpen) {
          this.#update();
          this.#open();
          if (this.#active < 0 && this.#isOpen) this.#activate(event.key === 'ArrowDown' ? 0 : this.#suggestions.length - 1);
          return;
        }
        const count = this.#suggestions.length;
        const step = event.key === 'ArrowDown' ? 1 : -1;
        this.#activate(this.#active < 0 ? (step > 0 ? 0 : count - 1) : (this.#active + step + count) % count);
        return;
      }
      case 'ArrowRight':
      case 'End': {
        const ghost = this.#ghostRest.textContent;
        const { selectionStart, selectionEnd, value } = this.#input;
        if (!ghost || event.shiftKey || selectionStart !== value.length || selectionEnd !== value.length) return;
        event.preventDefault();
        this.#input.value = value + ghost;
        this.#update();
        this.#open();
        return;
      }
      case 'Enter':
        if (this.#isOpen && this.#active >= 0) {
          event.preventDefault();
          this.#commit(this.#suggestions[this.#active]!.result);
          this.#input.select();
        } else if (this.#isEditing) {
          event.preventDefault();
          this.#commitText();
        } else {
          this.#submit();
        }
        return;
      case 'Tab':
        // Leaves the field with what is highlighted, so that dates can be entered without a stop.
        if (this.#isOpen && this.#active >= 0) this.#commit(this.#suggestions[this.#active]!.result);
        return;
      case 'Escape':
        if (this.#isOpen) {
          this.#close();
        } else if (this.#isEditing || this.#rejected) {
          this.#rejected = null;
          this.#isEditing = false;
          this.#input.value = this.#result ? this.dates.format(this.#result) : '';
          this.#afterChange();
        } else {
          return;
        }
        // Handled here; a surrounding dialog should stay open.
        event.preventDefault();
        event.stopPropagation();
        return;
    }
  }
}

/** Registers the element, by default as `<date-shortcut-input>`. Importing the module does this already. */
export function defineDateShortcutInput(tagName = TAG_NAME): void {
  if (typeof customElements === 'undefined' || customElements.get(tagName)) return;
  // A class can only be registered once.
  customElements.define(
    tagName,
    tagName === TAG_NAME ? DateShortcutInputElement : class extends DateShortcutInputElement {},
  );
}

defineDateShortcutInput();

declare global {
  interface HTMLElementTagNameMap {
    'date-shortcut-input': DateShortcutInputElement;
  }
}
