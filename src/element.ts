/**
 * `<date-shortcut-input>`: a text field that completes dates while they are typed. It is a form control like
 * the built-in ones, and an ARIA combobox for assistive technology.
 *
 * It sends `input` and `change` when its value changes, which is when a date is chosen and not while one is
 * being typed, and `preview` whenever another suggestion is highlighted. A form that is sent in the middle of
 * typing takes what the text says so far.
 */

import { createDateShortcuts } from './index';
import { DateShortcutError, type DateShortcutErrorCode } from './errors';
import { styles } from './element-styles';
import { fold } from './text';
import { DAY_MS } from './zone';
import type { DateResult, DateShortcuts, DateShortcutsOptions, RangeResult, Suggestion } from './types';

export type DateShortcutInputMode = 'date' | 'datetime' | 'range' | 'datetime-range';

/** What can be set on the element, for the JSX types of a framework. */
export type DateShortcutInputProps = {
  [Name in
    | 'value' | 'defaultValue' | 'mode' | 'options' | 'locale' | 'timeZone' | 'prefer' | 'min' | 'max' | 'defaultTime' | 'placeholder'
    | 'autocomplete' | 'name' | 'required' | 'disabled' | 'readOnly']?: DateShortcutInputElement[Name] | undefined;
} & {
  onpreview?: ((event: Event & { currentTarget: DateShortcutInputElement }) => void) | undefined;
  /** The id of a form elsewhere on the page. */
  form?: string | undefined;
};

type Result = DateResult | RangeResult;

const TAG_NAME = 'date-shortcut-input';

/** Properties that are just another way to write an attribute. */
const REFLECTED = {
  locale: 'locale', timeZone: 'time-zone', prefer: 'prefer', min: 'min', max: 'max', defaultTime: 'default-time',
  placeholder: 'placeholder', autocomplete: 'autocomplete',
} as const;

/** The attributes that JSX writes for `timeZone`, `defaultTime` and `defaultValue` on a server, where it knows nothing of properties. */
const WITHOUT_HYPHEN: Record<string, string> = { 'time-zone': 'timezone', 'default-time': 'defaulttime', value: 'defaultvalue' };

/** Attributes for the browser's own help, with their values where the page has none. */
const FOR_THE_BROWSER: Record<string, string | null> = { autocomplete: 'off', enterkeyhint: 'done', inputmode: null };

/** In front of a text that is no date, in the state that a browser keeps of a form. */
const REJECTED = 'text:';

/** Input types in which Enter only sends a form without a button if they are the only one. */
const TEXT_FIELDS =
  'input:is(:not([type]), [type=text], [type=search], [type=tel], [type=url], [type=email], [type=password], ' +
  '[type=date], [type=month], [type=week], [type=time], [type=datetime-local], [type=number])';

/** What decides where the text in the field ends. */
const GHOST_STYLES = ['font', 'letterSpacing', 'wordSpacing', 'textTransform', 'paddingInlineStart', 'paddingInlineEnd', 'paddingBlockStart', 'paddingBlockEnd'] as const;

/** Errors of a text that may only be a part of something. All others mean that it says something impossible. */
const UNFINISHED: ReadonlySet<string> = new Set<DateShortcutErrorCode>(['syntax', 'unknown_word']);

/** Dates are written in the direction of their language, whatever that of the page is. */
function isRightToLeft(tag: string): boolean {
  return /^(?:Arab|Hebr|Thaa|Syrc|Nkoo|Adlm)$/.test(new Intl.Locale(tag).maximize().script ?? '');
}

function isMismatch(result: unknown): boolean {
  return result instanceof DateShortcutError && result.code === 'weekday_mismatch';
}

/** How many engines are kept for the fields that need the same one, as in a table with a date in every row. */
const MAX_ENGINES = 20;
/** With the errors of options that nothing can be made of, because that takes as long to find out. */
const engines = new Map<string, DateShortcuts | { error: unknown }>();

/** Engines keep nothing about a field, so all that have the same options can share one, and its words with others. */
function engineFor({ min, max, ...options }: DateShortcutsOptions): DateShortcuts {
  const engine = engineWithoutLimits(options);
  return min || max ? engine.with({ min, max }) : engine;
}

function engineWithoutLimits(options: DateShortcutsOptions): DateShortcuts {
  const key = keyOf(options);
  if (key === null) return createDateShortcuts(options);
  let engine = engines.get(key);
  if (!engine) {
    try {
      engine = createDateShortcuts(options);
    } catch (error) {
      engine = { error };
    }
    if (engines.size >= MAX_ENGINES) engines.clear();
    engines.set(key, engine);
  }
  if ('error' in engine) throw engine.error;
  return engine;
}

const functionIds = new WeakMap<object, number>();
let lastId = 0;

/** The same text for options that mean the same, and null where nothing can tell. */
function keyOf(options: DateShortcutsOptions): string | null {
  let isPlain = true;
  const key = JSON.stringify(options, (_, value: unknown) => {
    if (typeof value === 'function') {
      if (!functionIds.has(value)) functionIds.set(value, ++lastId);
      return `\0${functionIds.get(value)}`;
    }
    if (typeof value === 'object' && value !== null && !isPlainObject(value)) isPlain = false;
    return value;
  });
  return isPlain ? key : null;
}

function isPlainObject(value: object): boolean {
  if (Array.isArray(value)) return true;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === null || prototype === Object.prototype;
}

/** A copy that does not change when someone changes the original. */
function copyOf(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !isPlainObject(value)) return value;
  if (Array.isArray(value)) return value.map(copyOf);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyOf(item)]));
}

function isEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || !isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  return Array.isArray(a) === Array.isArray(b) && keys.length === Object.keys(b).length &&
    keys.every((key) => key in b && isEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

/**
 * The page may be in any language, but `min="today"` is written by a developer. What the vocabulary of the page
 * does not know is therefore read in English.
 */
function inEnglish(options: DateShortcutsOptions): DateShortcuts {
  const plain = { ...options, shortcuts: undefined, min: undefined, max: undefined };
  const weekStart = options.weekStart ?? engineFor(plain).locale.weekStart;
  return engineFor({ ...plain, locale: 'en', weekStart });
}

/** An ISO value, which is the same in every language. */
const ISO = /^\s*[+-]?\d{4,}-\d\d-\d\d/;

/** The time in an ISO text, with the offset that tells the two of an hour apart that comes twice a year. */
const TIMES = /T[\d:.]+(?:Z|[+-]\d\d:?\d\d)?/g;

function isInEnglish({ locale }: DateShortcutsOptions): boolean {
  return /^en\b/i.test((typeof locale === 'string' ? locale : locale?.tag) ?? '');
}

type Wanted = 'min' | 'max' | DateShortcutInputMode;

const MAX_TRANSLATIONS = 200;
const translations = new Map<string, (() => string) | null>();

/**
 * Turns an English text into a function that returns its current date, or null if it says nothing in English either.
 * It is the same function for the same text, so that fields with the same options still share an engine.
 */
function translate(text: string, wanted: Wanted, options: DateShortcutsOptions): (() => string) | null {
  const key = keyOf(options);
  if (key === null) return translationOf(text, wanted, options);
  const name = `${wanted} ${text} ${key}`;
  let result = translations.get(name);
  if (result === undefined) {
    result = translationOf(text, wanted, options);
    if (translations.size >= MAX_TRANSLATIONS) translations.clear();
    translations.set(name, result);
  }
  return result;
}

function translationOf(text: string, wanted: Wanted, options: DateShortcutsOptions): (() => string) | null {
  const english = inEnglish({ ...options, allowTime: true });
  if (wanted.startsWith('date') && !wanted.endsWith('range') && english.safeParse(text).ok) return () => english.parse(text).iso;
  if (!english.safeParseRange(text).ok) return null;
  return () => {
    const range = english.parseRange(text);
    return (wanted === 'min' ? range.start : wanted === 'max' ? range.end : range).iso;
  };
}

/**
 * True for "mar 15" and "+2h" on a French or Turkish page: both languages know them, but mean something else. A field
 * that follows the language of the page reads what a developer wrote in English then.
 */
function isAmbiguous(text: string, options: DateShortcutsOptions): boolean {
  if (ISO.test(text) || !/\p{L}/u.test(text)) return false;
  const plain = { ...options, shortcuts: undefined, min: undefined, max: undefined, allowTime: true, defaultTime: undefined };
  const [own, english] = [engineFor(plain), inEnglish(plain)].map((dates) => dates.safeParseRange(text));
  return Boolean(own?.ok && english?.ok && own.value.iso !== english.value.iso);
}

const wrappers = new WeakMap<object, Map<string, () => string>>();

/** What a function returns is read in English as well, like the texts in the options. */
function translateFunction<T extends unknown[]>(get: (...args: T) => string, wanted: Wanted, options: DateShortcutsOptions, isPageLocale: boolean): (...args: T) => string {
  const key = keyOf(options);
  const known = wrappers.get(get) ?? new Map<string, () => string>();
  const name = `${wanted} ${isPageLocale} ${key}`;
  const result = key === null ? undefined : (known.get(name) as ((...args: T) => string) | undefined);
  if (result) return result;
  const plain = { ...options, min: undefined, max: undefined, allowTime: true, defaultTime: undefined };
  const wrapper = (...args: T): string => {
    const text = get(...args);
    if (!text) return text;
    const isKnown = engineFor({ ...plain, shortcuts: undefined }).safeParseRange(text).ok && !(isPageLocale && isAmbiguous(text, plain));
    return isKnown ? text : (translate(text, wanted, options)?.() ?? text);
  };
  wrappers.set(get, known.set(name, wrapper as () => string));
  return wrapper;
}

/** The text of a label without the parts that are hidden from screen readers. The label itself may be hidden. */
function visibleText(element: Element, ofLabel = getComputedStyle(element).visibility): string {
  const name = element.getAttribute('aria-label')?.trim() || (element.localName === 'img' && element.getAttribute('alt'));
  if (name) return name;
  const isShown = ['visible', ofLabel].includes(getComputedStyle(element).visibility);
  return [...element.childNodes].map((node) => {
    if (node instanceof Text) return isShown ? node.data : '';
    if (!(node instanceof Element) || node.matches('[hidden], [aria-hidden="true"]')) return '';
    const { display } = getComputedStyle(node);
    if (display === 'none') return '';
    const text = visibleText(node, ofLabel);
    // Two paragraphs are not one word.
    return display.startsWith('inline') && node.localName !== 'br' ? text : ` ${text} `;
  }).join('');
}

/** After a tap, the pointer is gone before the field loses the focus, which happens between the events of the mouse. */
const PRESSES: readonly string[] = ['pointerdown', 'mousedown'];
const POINTER_EVENTS = [...PRESSES, 'pointerup', 'pointercancel', 'mouseup'];

// Lets the module load where there is no DOM, as in server-side rendering.
const BaseElement = (globalThis.HTMLElement ?? class {}) as typeof HTMLElement;

const sheets = new WeakMap<Document, CSSStyleSheet>();

/** A document only takes style sheets that were made for it. */
function addStyles(root: ShadowRoot): void {
  const { ownerDocument } = root;
  const { defaultView } = ownerDocument;
  // Nothing shows a document without a window.
  if (!defaultView) return;
  let sheet = sheets.get(ownerDocument);
  if (!sheet) {
    sheet = new defaultView.CSSStyleSheet();
    sheet.replaceSync(styles);
    sheets.set(ownerDocument, sheet);
  }
  root.adoptedStyleSheets = [sheet];
}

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

/** Leaves a text alone that is there already, so that the page need not be laid out again. */
function write(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

export class DateShortcutInputElement extends BaseElement {
  static readonly formAssociated = true;

  static get observedAttributes(): string[] {
    return [
      'locale', 'mode', 'time-zone', 'prefer', 'default-time', 'min', 'max', 'value', 'placeholder', 'required',
      'readonly', 'aria-label', 'aria-labelledby', 'aria-describedby', 'title', 'lang', ...Object.keys(FOR_THE_BROWSER),
      ...Object.values(WITHOUT_HYPHEN),
    ];
  }

  /** All fields on the page, which follow its language together. */
  static readonly #connected = new Set<DateShortcutInputElement>();
  static #languages: MutationObserver | undefined;
  static readonly #languageOptions = { subtree: true, attributes: true, attributeFilter: ['lang'] };

  /** On a page that was left open overnight, `min="today"` is another day. */
  static readonly #onReturn = (): void => {
    for (const element of DateShortcutInputElement.#connected) {
      if (!element.#result) continue;
      element.#validate();
      // "in 2 days" is "tomorrow" by now.
      element.#render();
    }
  };

  /** `min="now"` moves on as well, and a form is checked right after a click or a key. */
  static readonly #onAction = (): void => {
    for (const element of DateShortcutInputElement.#connected) element.#checkLimits();
  };

  #checkedAt = 0;

  /** Whether the date is still allowed, if a minute has begun since it was checked. */
  #checkLimits(): void {
    const minute = Math.floor(Date.now() / 60_000);
    if (minute === this.#checkedAt) return;
    this.#checkedAt = minute;
    if (this.#result && !this.#isEditing && (this.#used.min || this.#used.max)) this.#validate();
  }

  /** Changes in a shadow tree do not reach the document. */
  #watchHosts(): void {
    for (let root = this.getRootNode(); root instanceof ShadowRoot; root = root.host.getRootNode()) {
      DateShortcutInputElement.#languages?.observe(root, DateShortcutInputElement.#languageOptions);
    }
  }

  static #watchLanguage(): void {
    if (this.#connected.size === 0) {
      this.#languages?.disconnect();
      this.#languages = undefined;
      window.removeEventListener('focus', this.#onReturn);
      for (const type of ['click', 'keydown']) window.removeEventListener(type, this.#onAction, true);
    } else if (!this.#languages) {
      this.#languages = new MutationObserver(() => {
        for (const element of this.#connected) element.#languageChanged();
      });
      this.#languages.observe(document, this.#languageOptions);
      window.addEventListener('focus', this.#onReturn);
      for (const type of ['click', 'keydown']) window.addEventListener(type, this.#onAction, true);
    }
  }

  declare locale: string;
  declare timeZone: string;
  declare prefer: NonNullable<DateShortcutsOptions['prefer']> | '';
  declare min: string;
  declare max: string;
  declare defaultTime: string;
  declare placeholder: string;
  declare autocomplete: string;

  readonly #internals: ElementInternals;
  readonly #input: HTMLInputElement;
  readonly #field: HTMLElement;
  readonly #ghost: HTMLElement;
  readonly #ghostTyped = document.createElement('span');
  readonly #ghostRest = document.createElement('span');
  readonly #hint: HTMLElement;
  readonly #list: HTMLElement;
  readonly #message: HTMLElement;
  readonly #description: HTMLElement;
  readonly #status: HTMLElement;

  #options: DateShortcutsOptions = {};
  /** A copy of them, which tells whether anything is new when they are set again. */
  #known: unknown = {};
  #dates: DateShortcuts | undefined;
  /** The same engine for values that a script or the page gives, and without a check of the weekday. */
  #english: DateShortcuts | undefined;
  #lenient: DateShortcuts | undefined;
  #yearly: { year: number; readers: readonly DateShortcuts[] } | undefined;
  /** The options that both are made of, which may be fewer than those given. */
  #used: DateShortcutsOptions = {};
  #result: Result | null = null;
  /** The last value, which Escape brings back after a text that is no date. */
  #last: Result | null = null;
  /** Text that was entered but is not a date. */
  #rejected: DateShortcutError | null = null;
  /** What the text says while it is being typed. */
  #draft: Result | DateShortcutError | null = null;
  #suggestions: Suggestion[] = [];
  #active = -1;
  /** True if the highlighted suggestion was picked with the arrow keys. */
  #isChosen = false;
  #preview: Suggestion | null = null;
  #isOpen = false;
  /** True while the text differs from the last committed value. */
  #isEditing = false;
  /** True once the value was set by the user or a script, after which the attribute no longer matters. */
  #isDirty = false;
  /** The text of a value that could not be read. It is tried again when the options change. */
  #source = '';
  /** The language of the page, if the field follows it. */
  #language: string | undefined;
  /**
   * The last value from a page that keeps it in a state of its own: such a page gives back what was entered. That is what
   * the field returns to when the form is reset, as React does after every action.
   */
  #bound: string | null = null;
  /** True if the value was entered by the user. */
  #isEntered = false;
  /** The value that a script set last, and whether that was before the element had all of its other options. */
  #given: string | null = null;
  #isEarly = false;
  /** True between `connectedCallback` and `disconnectedCallback`. The parser sets attributes in between already. */
  #isReady = false;
  /** True while several things change at once, after which `preview` is sent only once. */
  #isBusy = false;
  #placedAt = '';
  #frame = 0;
  #resizes: ResizeObserver | undefined;
  #names: MutationObserver | undefined;
  #sight: IntersectionObserver | undefined;
  #form: HTMLFormElement | null = null;
  /** The message of `setCustomValidity`. */
  #customError = '';
  /** What the label says. */
  #name = '';
  /** True once the field was left, after which mistakes in it may be pointed out. */
  #isTouched = false;
  #isPointerDown = false;
  #isDisabled = false;

  constructor() {
    super();
    this.#internals = this.attachInternals();
    const root = this.attachShadow({ mode: 'open', delegatesFocus: true });
    addStyles(root);

    this.#field = part('div', 'field');
    this.#ghost = part('div', 'ghost', { 'aria-hidden': 'true' });
    this.#ghostTyped.className = 'typed';
    this.#ghost.append(this.#ghostTyped, this.#ghostRest);
    this.#input = part('input', 'input', {
      type: 'text',
      role: 'combobox',
      'aria-autocomplete': 'list',
      'aria-expanded': 'false',
      'aria-controls': 'list',
      'aria-describedby': 'message description',
      autocomplete: 'off',
      autocapitalize: 'none',
      autocorrect: 'off',
      spellcheck: 'false',
      enterkeyhint: 'done',
    });
    this.#hint = part('span', 'hint', { 'aria-hidden': 'true' });
    this.#field.append(this.#ghost, this.#input, this.#hint);
    // Browsers let Tab stop at everything that scrolls, unless it has a tabindex.
    this.#list = part('div', 'list', { id: 'list', role: 'listbox', popover: 'manual', tabindex: '-1', hidden: '' });
    this.#message = part('div', 'message', { id: 'message', hidden: '' });
    this.#status = part('div', 'status', { role: 'status', class: 'visually-hidden' });
    this.#description = part('div', 'description', { id: 'description', hidden: '' });
    const width = document.createElement('div');
    width.className = 'width';
    root.append(this.#field, this.#message, this.#description, this.#list, this.#status, width);

    this.#input.addEventListener('input', (event) => {
      // The host sends its own event when its value changes.
      event.stopPropagation();
      this.#isEditing = true;
      this.#isDirty = true;
      this.#clearError();
      // The browser fills in fields that nobody is in, and that nobody leaves afterwards.
      if (!this.#hasFocus) {
        this.#commitText();
        return;
      }
      this.#update();
      this.#open();
    });
    this.#input.addEventListener('change', (event) => event.stopPropagation());
    this.#input.addEventListener('keydown', (event) => this.#onKeyDown(event));
    // The hint takes some of the room of the field.
    this.#field.addEventListener('click', () => {
      if (this.#isOpen || !this.#isEditable) return;
      this.#update();
      this.#open();
    });
    this.#input.addEventListener('focus', () => {
      for (const type of POINTER_EVENTS) window.addEventListener(type, this.#onPointer, true);
      this.#updateLabel();
      // A committed date is replaced as a whole, not edited letter by letter.
      if (!this.#isEditing) this.#input.select();
    });
    this.#input.addEventListener('mousedown', ({ detail }) => {
      // The first click selected everything, and a double click only finds a word where nothing is selected.
      const { selectionStart, selectionEnd, value } = this.#input;
      if (detail === 2 && selectionStart === 0 && selectionEnd === value.length) this.#input.setSelectionRange(0, 0);
    });
    this.#input.addEventListener('blur', ({ relatedTarget }) => {
      // Switching to another window is no reason to finish.
      if (root.activeElement === this.#input) return;
      for (const type of PRESSES) window.removeEventListener(type, this.#onPointer, true);
      this.#isTouched = true;
      // A framework that moves or removes the field takes the focus away, and hears nothing until it is done.
      this.#commitText(!relatedTarget);
      this.#close();
      if (!this.#isPointerDown) this.#stopWatching();
    });
    // Keeps the focus in the field when the list is used with a pointer.
    this.#list.addEventListener('pointerdown', (event) => event.preventDefault());
    this.#list.addEventListener('mousedown', (event) => event.preventDefault());
    this.#list.addEventListener('click', (event) => {
      const suggestion = this.#suggestions[this.#optionAt(event)];
      if (suggestion) this.#commit(suggestion.result);
    });
    this.addEventListener('invalid', () => {
      // Checking a new form should not cover it with messages. The browser shows its own when a form is sent.
      // Neither should a page that checks its form with every key.
      if (this.#isTouched && !this.#isEditing) this.#showError();
    });
  }

  connectedCallback(): void {
    // Properties may have been set before the element was defined; run them through the setters.
    const reflected = Object.keys(REFLECTED) as (keyof typeof REFLECTED)[];
    for (const name of ['options', 'mode', 'name', 'disabled', 'required', 'readOnly', 'form', ...reflected, 'defaultValue', 'value'] as const) {
      if (Object.prototype.hasOwnProperty.call(this, name)) {
        const value = (this as Record<string, unknown>)[name];
        delete (this as Record<string, unknown>)[name];
        (this as Record<string, unknown>)[name] = value;
      }
    }
    this.#isReady = true;
    this.#dates = undefined;
    if (this.#isEarly) this.#setFrom(this.#source);
    else if (!this.#isEditing) this.#reload();
    this.#isEarly = false;
    this.#updateLabel();
    // Browsers look for this before the element is there.
    if (this.autofocus && document.activeElement === document.body) this.#input.focus();
    // The hint depends on the room there is, which may be none yet.
    this.#resizes ??= globalThis.ResizeObserver && new ResizeObserver(() => this.#render());
    this.#resizes?.observe(this.#field);
    DateShortcutInputElement.#connected.add(this);
    DateShortcutInputElement.#watchLanguage();
    this.#watchHosts();
  }

  /** Called by `moveBefore`, which keeps the focus, so the list can stay open. */
  connectedMoveCallback(): void {
    this.#updateLabel();
    this.#watchHosts();
    this.#languageChanged();
  }

  adoptedCallback(): void {
    addStyles(this.shadowRoot!);
  }

  disconnectedCallback(): void {
    this.#isReady = false;
    this.#resizes?.disconnect();
    this.#names?.disconnect();
    DateShortcutInputElement.#connected.delete(this);
    DateShortcutInputElement.#watchLanguage();
    this.#close();
    this.#stopWatching();
  }

  /** Reads the value again after the options changed. */
  #reload(): void {
    if (this.#rejected) {
      // What was a mistake may be fine now, and the other way around.
      const result = this.#read(this.#input.value);
      if (result instanceof DateShortcutError) {
        this.#rejected = result;
        this.#validate();
        if (this.#last) this.#last = this.#readValue(this.#inThisMode(this.#last.iso));
        if (!this.#message.hidden) this.#showError();
      } else {
        this.#setFrom(result.iso);
        // The user entered this date, so the page has to hear of it, but not in the middle of what it is doing.
        queueMicrotask(() => {
          if (this.isConnected && this.value === result.iso) this.#notify('');
        });
      }
    } else if (this.#result) {
      // A time or an end that this mode has no room for is there again in the next one: `value` may be set before `mode`.
      const source = ISO.test(this.#source) ? this.#source : this.#result.iso;
      const isEntered = this.#isEntered;
      this.#setFrom(this.#inThisMode(source));
      this.#source = source;
      this.#isEntered = isEntered;
    } else {
      this.#setFrom(this.#isDirty ? this.#source : this.defaultValue);
    }
  }

  /**
   * The text of a value for the current options, with as much of it as there is room for in the current mode.
   * "tomorrow" was resolved once and for all, so it is neither read in another language nor on another day.
   */
  #inThisMode(iso: string): string {
    if (this.#readValue(iso)) return iso;
    // Nothing is left of a value that no mode can read, such as a range that ends before it starts.
    if (!this.dates.with({ allowTime: true, min: undefined, max: undefined }).safeParseRange(iso).ok) return iso;
    const [start = ''] = iso.split('/');
    return [iso.replace(TIMES, ''), start, start.slice(0, 10)].find((text) => this.#readValue(text)) ?? iso;
  }

  #languageChanged(): void {
    if (this.#language !== undefined && this.#language !== this.#pageLanguage()) this.#optionsChanged();
  }

  attributeChangedCallback(name: string, previous: string | null, value: string | null): void {
    if (previous === value) return;
    if (name === 'placeholder') this.#input.placeholder = value ?? '';
    else if (name in FOR_THE_BROWSER) {
      const written = value ?? FOR_THE_BROWSER[name];
      if (written === null || written === undefined) this.#input.removeAttribute(name);
      else this.#input.setAttribute(name, written);
    } else if (name === 'readonly') {
      this.#input.readOnly = value !== null;
      if (value !== null) this.#close();
    } else if (name === 'aria-label' || name === 'aria-labelledby' || name === 'aria-describedby' || name === 'title') this.#updateLabel();
    else if (name === 'lang') this.#languageChanged();
    else if (name === 'value' || name === WITHOUT_HYPHEN.value) {
      if (!this.#isDirty && this.#isReady) this.#setFrom(this.defaultValue);
    } else if (name === 'required') {
      if (value === null) this.#input.removeAttribute('aria-required');
      else this.#input.setAttribute('aria-required', 'true');
      if (this.#isReady) this.#validate();
    } else {
      this.#optionsChanged();
    }
  }

  #optionsChanged(): void {
    this.#dates = undefined;
    if (!this.#isReady) return;
    // Someone may be choosing right now, and frameworks like to set options again and again.
    const [wasOpen, active, isChosen] = [this.#isOpen, this.#suggestions[this.#active], this.#isChosen];
    const { value, selectionStart, selectionEnd } = this.#input;
    const hasMessage = !this.#message.hidden;
    this.#isBusy = true;
    if (!this.#isEditing) {
      this.#reload();
      // What the user sees and does stays as it is, unless the options changed that.
      if (this.#hasFocus && this.#input.value === value) this.#input.setSelectionRange(selectionStart, selectionEnd);
      if (hasMessage) this.#showError();
    } else {
      // Escape goes back to a value that fits.
      if (this.#result) this.#result = this.#readValue(this.#inThisMode(this.#result.iso));
      if (this.#last) this.#last = this.#readValue(this.#inThisMode(this.#last.iso));
    }
    if (wasOpen || this.#isEditing) this.#update();
    if (wasOpen) {
      this.#open();
      const index = this.#suggestions.findIndex(({ text, result }) => text === active?.text && result.iso === active.result.iso);
      if (index >= 0) {
        this.#isChosen = isChosen;
        this.#activate(index);
      }
    }
    this.#isBusy = false;
    this.#render();
  }

  formAssociatedCallback(form: HTMLFormElement | null): void {
    this.#form?.removeEventListener('submit', this.#onSubmit, true);
    this.#form = form;
    form?.addEventListener('submit', this.#onSubmit, true);
  }

  /** A script or a shortcut key can send the form while the field still has the focus. */
  readonly #onSubmit = (): void => this.#commitText();

  formDisabledCallback(isDisabled: boolean): void {
    this.#isDisabled = isDisabled;
    this.#input.disabled = isDisabled;
    if (isDisabled) this.#close();
  }

  formResetCallback(): void {
    this.#isDirty = this.#bound !== null;
    this.#isTouched = false;
    this.#setFrom(this.#bound ?? this.defaultValue);
  }

  formStateRestoreCallback(state: string | File | FormData | null): void {
    if (typeof state !== 'string') return;
    if (!state.startsWith(REJECTED)) {
      this.value = state;
      return;
    }
    this.#input.value = state.slice(REJECTED.length);
    this.#isEditing = true;
    this.#commitText();
  }

  /** The value in ISO form: "2024-05-17", "2024-05-17T17:00", or "2024-05-13/2024-05-17" for ranges. */
  get value(): string {
    return this.#result?.iso ?? '';
  }

  /** Takes an ISO value or any other shortcut, such as "today", in the language of the field or in English. */
  set value(value: string) {
    const text = String(value ?? '');
    // A page with a state of its own creates the field with a value, or gives back what was entered.
    const isBound = this.#isReady ? this.#isEntered && text === this.value : !this.hasAttribute('value') && !this.hasAttribute('defaultvalue');
    if (isBound || this.#bound !== null) this.#bound = text;
    // Frameworks set the value they already have whenever they render, which must not disturb someone who is typing or
    // choosing, nor take away a text that is no date before it can be corrected.
    if ((this.#isEditing || this.#isOpen) && text === this.#given) return;
    this.#given = text;
    if (this.#isReady && (text === this.value || (this.#result && this.#readGiven(text)?.iso === this.value))) {
      this.#isDirty = true;
      // There may be more of it than this mode has room for.
      if (text !== this.value && ISO.test(text)) this.#source = text;
      return;
    }
    this.#isDirty = true;
    this.#isEarly = !this.#isReady;
    this.#setFrom(text);
  }

  /** The value of the attribute `value`, to which the field returns when its form is reset. */
  get defaultValue(): string {
    return this.getAttribute('value') ?? this.getAttribute('defaultvalue') ?? '';
  }

  set defaultValue(value: string) {
    this.#bound = null;
    this.setAttribute('value', String(value ?? ''));
  }

  /** Selects the text in the field. */
  select(): void {
    this.#input.select();
  }

  /** Empties the field, including a text that is no date. */
  clear(): void {
    this.#given = '';
    if (this.#bound !== null) this.#bound = '';
    this.#isDirty = true;
    this.#setFrom('');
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
    // `options={{ weekStart: 1 }}` is a new object whenever a component renders.
    if (isEqual(this.#options, this.#known)) return;
    this.#known = copyOf(this.#options);
    this.#optionsChanged();
  }

  /** The engine behind the field. */
  get dates(): DateShortcuts {
    if (!this.#dates) {
      this.#dates = this.#createEngine();
      this.#english = this.#lenient = this.#yearly = undefined;
      // Screen readers and hyphenation go by the language of the words, which may not be that of the page.
      const { tag } = this.#dates.locale;
      const dir = isRightToLeft(tag) ? 'rtl' : 'ltr';
      for (const element of [this.#field, this.#message, this.#list, this.#status]) Object.assign(element, { lang: tag, dir });
    }
    return this.#dates;
  }

  get mode(): DateShortcutInputMode {
    const mode = this.getAttribute('mode')?.toLowerCase();
    return mode === 'datetime' || mode === 'range' || mode === 'datetime-range' ? mode : 'date';
  }

  set mode(mode: DateShortcutInputMode) {
    if (mode === null || mode === undefined) this.removeAttribute('mode');
    else this.setAttribute('mode', mode);
  }

  get name(): string {
    return this.getAttribute('name') ?? '';
  }

  set name(name: string) {
    // Frameworks have null where nothing is set.
    if (name === null || name === undefined) this.removeAttribute('name');
    else this.setAttribute('name', name);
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

  /** The id of a form elsewhere on the page. Frameworks set the property of a custom element where it has one. */
  set form(id: string | HTMLFormElement | null | undefined) {
    const name = typeof id === 'string' ? id : id?.getAttribute('id');
    // A form around the field may have no id.
    if (name || id === '') this.setAttribute('form', name ?? '');
    else this.removeAttribute('form');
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
    this.#checkLimits();
    return this.#internals.checkValidity();
  }

  reportValidity(): boolean {
    this.#checkLimits();
    return this.#internals.reportValidity();
  }

  /** Marks the field as invalid for a reason of your own, until it is called again with an empty text. */
  setCustomValidity(message: string): void {
    this.#customError = String(message);
    this.#validate();
  }

  get #isRange(): boolean {
    return this.mode.endsWith('range');
  }

  get #hasFocus(): boolean {
    return this.shadowRoot!.activeElement === this.#input;
  }

  get #isEditable(): boolean {
    return !this.#isDisabled && !this.readOnly;
  }

  #createEngine(): DateShortcuts {
    const { mode } = this;
    const wanted = this.getAttribute('mode');
    if (wanted && wanted.toLowerCase() !== mode) console.error(`<${this.localName}>`, `mode: "${wanted}" is none of date, datetime, range and datetime-range.`);
    const attribute = (name: string) => this.getAttribute(name) || this.getAttribute(WITHOUT_HYPHEN[name] ?? name) || undefined;
    const options: DateShortcutsOptions = { ...this.#options, allowTime: mode.startsWith('datetime') };
    const given: DateShortcutsOptions = {
      locale: attribute('locale') ?? options.locale,
      timeZone: attribute('time-zone') ?? options.timeZone,
      prefer: (attribute('prefer') as DateShortcutsOptions['prefer']) ?? options.prefer,
      min: attribute('min') ?? options.min,
      max: attribute('max') ?? options.max,
      // A date and time field always has a time, so that its value always has the same form.
      defaultTime: mode === 'datetime' ? (attribute('default-time') ?? options.defaultTime ?? '00:00') : undefined,
    };
    // Follow the language of the page as far as there is a vocabulary for it.
    const isPageLocale = given.locale === undefined;
    if (isPageLocale) given.locale = this.#pageLanguage();
    this.#language = isPageLocale ? (given.locale as string) : undefined;
    const merged = { ...options, ...given };
    if (isPageLocale) this.#preferEnglish(merged);
    this.#translateFunctions(merged, isPageLocale);
    for (;;) {
      try {
        this.#used = merged;
        return engineFor(merged);
      } catch (error) {
        // A mistake in one option should be loud for the developer, but not leave users with a dead field.
        const [, option = '', detail = ''] = /^(\w+)[:.] ?(?:"([^"]*)")?/.exec((error as Error).message) ?? [];
        const name = option as keyof DateShortcutsOptions;
        const text = name === 'min' || name === 'max' ? merged[name] : name === 'shortcuts' && merged.shortcuts?.[detail];
        const translated = typeof text === 'string' && translate(text, name === 'shortcuts' ? mode : (name as 'min' | 'max'), merged);
        if (translated) {
          if (name === 'shortcuts') merged.shortcuts = { ...merged.shortcuts, [detail]: translated };
          else merged[name as 'min' | 'max'] = translated;
          continue;
        }
        if (!(isPageLocale && name === 'locale')) console.error(`<${this.localName}>`, error);
        if (name === 'shortcuts' && detail && merged.shortcuts && detail in merged.shortcuts) {
          // The other shortcuts still work.
          merged.shortcuts = Object.fromEntries(Object.entries(merged.shortcuts).filter(([key]) => key !== detail));
        } else if (merged[name] !== undefined && merged[name] !== '00:00') {
          delete merged[name];
          if (name === 'defaultTime' && mode === 'datetime') merged[name] = '00:00';
        } else {
          const { allowTime, defaultTime } = merged;
          this.#used = { allowTime, defaultTime };
          return engineFor(this.#used);
        }
      }
    }
  }

  #preferEnglish(options: DateShortcutsOptions): void {
    if (isInEnglish(options)) return;
    const read = (text: unknown, wanted: Wanted) => {
      try {
        return typeof text === 'string' && isAmbiguous(text, options) ? translate(text, wanted, options) : null;
      } catch {
        // There is no vocabulary for the language of the page, or another option is wrong. Both come up later.
        return null;
      }
    };
    for (const name of ['min', 'max'] as const) options[name] = read(options[name], name) ?? options[name];
    if (options.shortcuts) {
      options.shortcuts = Object.fromEntries(Object.entries(options.shortcuts).map(([name, text]) => [name, read(text, this.mode) ?? text]));
    }
  }

  /** What a function returns is read in English as well, like the texts in the options. */
  #translateFunctions(options: DateShortcutsOptions, isPageLocale: boolean): void {
    if (isInEnglish(options)) return;
    const given = { ...options };
    const wrap = <T extends unknown[]>(get: (...args: T) => string, wanted: Wanted) => translateFunction(get, wanted, given, isPageLocale);
    for (const name of ['min', 'max'] as const) {
      const limit = options[name];
      if (typeof limit === 'function') options[name] = wrap(limit, name);
    }
    if (options.shortcuts) {
      options.shortcuts = Object.fromEntries(
        Object.entries(options.shortcuts).map(([name, text]) => [name, typeof text === 'function' ? wrap(text, this.mode) : text]),
      );
    }
  }

  /** The closest `lang` attribute, also outside of the shadow tree that the element is in. */
  #pageLanguage(): string {
    for (let element: Element | null = this; element; ) {
      const lang = element.closest('[lang]')?.getAttribute('lang');
      if (lang) return lang.replace(/_/g, '-');
      const root = element.getRootNode();
      element = root instanceof ShadowRoot ? root.host : null;
    }
    return 'en';
  }

  #readWith(dates: DateShortcuts, text: string): Result | DateShortcutError {
    const parsed = this.#isRange ? dates.safeParseRange(text) : dates.safeParse(text);
    return parsed.ok ? parsed.value : parsed.error;
  }

  /** Reads what was typed. */
  #read(text: string): Result | DateShortcutError {
    // What the field wrote itself says less than the value does: which of two hours at the end of summer time it is, or which century.
    if (this.#last && text === this.dates.format(this.#last) && !(this.#readWith(this.dates, this.#last.iso) instanceof DateShortcutError)) return this.#last;
    const result = this.#readEdited(text) ?? this.#readWith(this.#readerFor(text), text);
    return this.#hasMovedStart(text, result) ? new DateShortcutError('reversed_range', 'The range ends before it starts.', text) : result;
  }

  /**
   * True if someone changed "Mon, May 20 – Fri, May 24, 2024" to end on May 17, which only makes sense if the start is
   * a year earlier or the end a year later. Nobody asked for that.
   */
  #hasMovedStart(text: string, result: Result | DateShortcutError): boolean {
    const last = this.#last;
    if (last?.kind !== 'range' || result instanceof DateShortcutError || result.kind !== 'range') return false;
    const [start = ''] = /^.*?\s[-–—]\s/.exec(this.dates.format(last)) ?? [];
    if (start === '' || !text.startsWith(start) || result.start.year === result.end.year) return false;
    const length = ({ start: from, end }: RangeResult) => end.date.getTime() - from.date.getTime();
    const isStretched = length(result) > 330 * DAY_MS && length(last) < 330 * DAY_MS && !/\d{4}/.test(text);
    return result.end.iso < last.start.iso || isStretched;
  }

  /**
   * What is left of a text that the field wrote: "Fri, May 23" where it was "Fri, May 24, 2024". The weekdays say nothing
   * anymore, and the year is still the same. Null for everything else, and where that year makes no sense.
   */
  #readEdited(text: string): Result | DateShortcutError | null {
    const last = this.#last;
    if (!last || !this.#keepsWeekdays(text)) return null;
    // Only what does not depend on the day of the year is a date without its year, unlike "next week".
    const [result, other] = this.#readersIn((last.kind === 'range' ? last.start : last).year).map((dates) => this.#readWith(dates, text));
    if (!result || !other || result instanceof DateShortcutError || other instanceof DateShortcutError || result.iso !== other.iso) return null;
    const { now = Date.now, prefer = 'future' } = this.#used;
    const today = Number(typeof now === 'function' ? now() : now);
    const isOver = (value: Result) => (value.kind === 'range' ? value.end : value).date.getTime() + DAY_MS <= today;
    const isAhead = (value: Result) => (value.kind === 'range' ? value.start : value).date.getTime() > today;
    // From December to "Jan 3" is a step into the next year.
    if (prefer === 'future' && isOver(result) && !isOver(last)) return null;
    if (prefer === 'past' && isAhead(result) && !isAhead(last)) return null;
    return this.#readWith(this.dates, result.iso);
  }

  /** Two engines that take a date without a year for one of this year, whatever today is. */
  #readersIn(year: number): readonly DateShortcuts[] {
    const { dates } = this;
    if (this.#yearly?.year !== year) {
      const readers = [1, 7].map((month) => {
        const now = new Date(Date.UTC(2000, month, 15, 12));
        now.setUTCFullYear(year);
        return dates.with({ now, prefer: 'current', checkWeekday: false, min: undefined, max: undefined });
      });
      this.#yearly = { year, readers };
    }
    return this.#yearly.readers;
  }

  /**
   * What reads a text: without a look at the weekdays if the field wrote them. They would not only be wrong, but could
   * also be right in another year: "Thu, Dec 25 – Mon, Dec 28, 2026" is not about the Christmas of 2025.
   */
  #readerFor(text: string): DateShortcuts {
    if (!this.#last || !this.#keepsWeekdays(text) || text === this.dates.format(this.#last)) return this.dates;
    // Where both refuse it, "The earliest date is ..." says more than a weekday that nobody typed.
    const result = this.#readWith(this.#withoutWeekdays, text);
    return result instanceof DateShortcutError && UNFINISHED.has(result.code) ? this.dates : this.#withoutWeekdays;
  }

  get #withoutWeekdays(): DateShortcuts {
    const { dates } = this;
    return (this.#lenient ??= dates.with({ checkWeekday: false }));
  }

  /**
   * True if someone changed "Fri, May 24, 2024" to "Fri, May 25, 2024". They did not write the weekday, the field
   * did, so it is no reason to complain.
   */
  #keepsWeekdays(text: string): boolean {
    if (!this.#last) return false;
    const { weekdays, months } = this.dates.locale;
    const [names, others] = [weekdays, months].map((lists) => new Set(lists.flat().map(fold))) as [Set<string>, Set<string>];
    // With the comma or the period that the field puts after it: "Fri, " is what is left of its own text, "fri" is not.
    const list = (value: string) => [...value.matchAll(/([\p{L}\p{M}]+)[^\p{L}\p{M}\d\s]*/gu)].flatMap(([word, name = ''], i, words) => {
      // The Italian "mar" is March as well as Tuesday: "mar 5 mar 2024".
      const isMonth = others.has(fold(name)) && /\d\.?\s+(?:de\s+)?$/.test(value.slice(0, words[i]!.index));
      return names.has(fold(name)) && !isMonth ? [word] : [];
    });
    const own = list(this.dates.format(this.#last));
    const typed = list(text);
    return typed.length > 0 && typed.every((word) => own.includes(word) && own.splice(0, own.indexOf(word) + 1).length > 0);
  }

  #suggest(text: string): Suggestion[] {
    // Next to a wrong weekday, the date itself is still worth an offer.
    const dates = text && isMismatch(this.#readWith(this.dates, text)) ? this.#withoutWeekdays : this.#readerFor(text);
    const found: Suggestion[] = this.#isRange ? dates.suggestRange(text) : dates.suggest(text);
    const edited = this.#readEdited(text);
    if (edited && !(edited instanceof DateShortcutError)) found.unshift({ text, completion: '', label: '', hint: '', result: edited });
    const seen = new Set<string>();
    return found.flatMap((suggestion) => {
      const result = edited && this.#readEdited(suggestion.text);
      if (result instanceof DateShortcutError) return [];
      if (result) suggestion = { ...suggestion, label: dates.format(result), hint: dates.hint(result), result };
      if (seen.has(suggestion.result.iso) || this.#hasMovedStart(suggestion.text, suggestion.result)) return [];
      seen.add(suggestion.result.iso);
      return [suggestion];
    });
  }

  /** Sets the value from a script, without events. */
  #setFrom(text: string): void {
    this.#rejected = null;
    this.#source = text;
    this.#result = text.trim() ? this.#readGiven(text) : null;
    if (text.trim() && !this.#result && this.#isReady) console.warn(`<${this.localName}> value: "${text}" is not a ${this.#isRange ? 'range' : 'date'}.`);
    this.#last = this.#result;
    this.#isEntered = false;
    this.#isEditing = false;
    this.#input.value = this.#result ? this.dates.format(this.#result) : '';
    if (this.#hasFocus) this.#input.select();
    this.#clearError();
    this.#status.textContent = '';
    this.#afterChange();
    this.#close();
  }

  /** Reads a value from a script, and as much of a range or a time as there is room for. */
  #readGiven(text: string): Result | null {
    return this.#readValue(ISO.test(text) ? this.#inThisMode(text) : text);
  }

  #readValue(text: string): Result | null {
    const { dates } = this;
    if (this.#language !== undefined && !isInEnglish(dates) && isAmbiguous(text, this.#used)) return this.#readInEnglish(text);
    // Like the built-in fields, accept a value outside of the limits and call it invalid.
    let own = this.#readWith(dates, text);
    if (own instanceof DateShortcutError && own.limit) own = this.#readWith(dates.with({ min: undefined, max: undefined }), text);
    if (own instanceof DateShortcutError && own.code === 'time_not_allowed') {
      // A date from a record with a time is still a date.
      const exact = this.#readWith(dates.with({ allowTime: true, min: undefined, max: undefined }), text);
      if (!(exact instanceof DateShortcutError)) return this.#readValue(exact.iso.replace(TIMES, ''));
    }
    return own instanceof DateShortcutError ? this.#readInEnglish(text) : own;
  }

  #readInEnglish(text: string): Result | null {
    this.#english ??= inEnglish(this.#used);
    const result = this.#readWith(this.#english, text);
    return result instanceof DateShortcutError ? null : result;
  }

  #commit(result: Result | null, isLater = false): void {
    const previous = this.value;
    this.#isTouched = true;
    this.#isEntered = true;
    this.#rejected = null;
    // From now on, the page gives something else if it gives the value from before.
    this.#given = result?.iso ?? '';
    this.#result = result;
    this.#last = result;
    this.#source = result?.iso ?? '';
    this.#isDirty = true;
    this.#isEditing = false;
    this.#input.value = result ? this.dates.format(result) : '';
    this.#clearError();
    // The page hears of the value before it hears that there is nothing to preview anymore.
    this.#isBusy = true;
    this.#afterChange();
    this.#close();
    this.#isBusy = false;
    this.#status.textContent = this.#input.value;
    // Whatever is typed next replaces the date.
    if (this.#hasFocus) this.#input.select();
    this.#notify(previous, isLater);
    this.#render();
  }

  /** Takes over what was typed, or the suggestion that was picked with the arrow keys. */
  #commitText(isLater = false): void {
    const chosen = this.#isOpen && this.#isChosen ? this.#suggestions[this.#active] : undefined;
    if (!this.#isEditing && !chosen) return;
    const text = this.#input.value.trim();
    if (!text && !chosen) {
      this.#commit(null, isLater);
      return;
    }
    const result = chosen?.result ?? this.#read(text);
    if (!(result instanceof DateShortcutError)) {
      this.#commit(result, isLater);
      return;
    }
    const previous = this.value;
    // Keep the text, so that a mistake can be corrected instead of typed again.
    this.#rejected = result;
    this.#isEntered = true;
    this.#result = null;
    this.#given = '';
    this.#source = '';
    this.#isDirty = true;
    this.#isEditing = false;
    this.#isBusy = true;
    this.#afterChange();
    this.#close();
    this.#isBusy = false;
    // The message moves what is below it. Something that is being clicked has to stay in its place.
    if (!this.#isPointerDown) this.#showError();
    this.#notify(previous, isLater);
    this.#render();
  }

  #notify(previous: string, isLater = false): void {
    if (this.value === previous) return;
    if (isLater) {
      queueMicrotask(() => this.#notify(previous));
      return;
    }
    this.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    this.dispatchEvent(new Event('change', { bubbles: true }));
  }

  #afterChange(): void {
    this.#suggestions = [];
    this.#active = -1;
    this.#isChosen = false;
    this.#validate();
    this.#render();
  }

  /** Tells the form about the value, or about what the text says so far while it is typed. */
  #validate(): void {
    const result = this.#isEditing ? this.#draft : this.#result;
    const value = result instanceof DateShortcutError ? '' : (result?.iso ?? '');
    // The browser brings the second one back when someone returns to the page.
    this.#internals.setFormValue(value, this.#rejected && !this.#isEditing ? REJECTED + this.#input.value : value);
    const { messages } = this.dates.locale;
    // As in the built-in fields, a message of the page's own comes first.
    const custom = this.#customError;
    const fail = (flags: ValidityStateFlags, message: string) =>
      this.#internals.setValidity(custom ? { ...flags, customError: true } : flags, custom || message, this.#input);
    const { invalid, required } = this.#isRange ? { invalid: messages.invalidRange, required: messages.requiredRange } : messages;
    // The value may have been set by a script, or the limits may have moved since.
    const error = this.#isEditing ? this.#draft : (this.#rejected ?? (this.#result ? this.#read(this.value) : null));
    if (error instanceof DateShortcutError) {
      const limit = error.limit ?? '';
      if (error.code === 'too_early') fail({ rangeUnderflow: true }, messages.tooEarly.replace('{limit}', limit));
      else if (error.code === 'too_late') fail({ rangeOverflow: true }, messages.tooLate.replace('{limit}', limit));
      else if (isMismatch(error)) fail({ badInput: true }, messages.wrongWeekday);
      else if (error.code === 'time_not_allowed') fail({ badInput: true }, messages.noTime);
      else if (error.code === 'unexpected_range') fail({ badInput: true }, messages.noRange);
      else if (error.code === 'reversed_range') fail({ badInput: true }, messages.reversed);
      else fail({ badInput: true }, UNFINISHED.has(error.code) ? invalid : messages.impossible);
    } else if (this.required && !result) {
      fail({ valueMissing: true }, required);
    } else if (custom) {
      fail({}, custom);
    } else {
      this.#internals.setValidity({});
      this.#clearError();
    }
    if (!this.#message.hidden && this.#message.textContent !== this.validationMessage) this.#showError();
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
    if (!this.#message.hidden) this.#status.textContent = '';
    this.#message.hidden = true;
    this.#message.textContent = '';
  }

  /** Follows the pointer while the field has the focus, and until it is released after that. */
  readonly #onPointer = (event: Event): void => {
    // The menu of the right button swallows the release.
    const isPress = PRESSES.includes(event.type);
    if (isPress && (event as MouseEvent).button !== 0) return;
    this.#isPointerDown = isPress;
    if (this.#isPointerDown || this.#hasFocus) return;
    this.#stopWatching();
    // The click comes after the release.
    setTimeout(() => {
      if (this.#rejected && !this.#isEditing) this.#showError();
    });
  };

  #stopWatching(): void {
    this.#isPointerDown = false;
    for (const type of POINTER_EVENTS) window.removeEventListener(type, this.#onPointer, true);
  }

  /** The elements that an attribute refers to. The shadow tree cannot refer to them itself. */
  #referenced(attribute: string): Element[] {
    const root = this.getRootNode() as Document | ShadowRoot;
    const ids = this.getAttribute(attribute)?.split(/\s+/) ?? [];
    return ids.map((id) => (id && root.getElementById?.(id)) || null).filter((element) => element !== null);
  }

  /** The list has the name of the field, but only while it is there: "Due" should not find two elements. */
  #updateListLabel(): void {
    if (this.#isOpen && this.#name) this.#list.setAttribute('aria-label', this.#name);
    else this.#list.removeAttribute('aria-label');
  }

  #updateLabel(): void {
    const textOf = (elements: readonly Element[]) => elements.map((element) => visibleText(element).replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ');
    const descriptions = this.#referenced('aria-describedby');
    const names = this.#referenced('aria-labelledby');
    // A label that wraps the field contains nothing of its text, which lives in the shadow tree.
    const labels = [...(this.#internals.labels ?? [])] as HTMLElement[];
    const own = textOf(names) || (this.getAttribute('aria-label')?.trim() || textOf(labels));
    const name = this.#name = own || this.title;
    // As in the built-in fields, a title that is not needed as the name says more about the field.
    write(this.#description, textOf(descriptions) || (own ? this.title : ''));
    if (name) this.#input.setAttribute('aria-label', name);
    else this.#input.removeAttribute('aria-label');
    this.#updateListLabel();
    // A page that is translated changes its labels.
    this.#names?.disconnect();
    const texts = [...descriptions, ...names, ...labels];
    // A label can come after its field.
    const isUnnamed = !name && this.id !== '';
    this.#names = new MutationObserver((changes) => {
      const isChanged = changes.some(({ target }) => texts.some((element) => element.contains(target)));
      const referenced = [...this.#referenced('aria-describedby'), ...this.#referenced('aria-labelledby')];
      if (isChanged || (isUnnamed && this.#internals.labels.length > 0) || referenced.length !== texts.length - labels.length || referenced.some((element, i) => element !== texts[i])) this.#updateLabel();
    });
    for (const element of texts) this.#names.observe(element, { subtree: true, childList: true, characterData: true, attributeFilter: ['aria-label', 'alt'] });
    // The message of a form comes and goes.
    if (isUnnamed || this.hasAttribute('aria-describedby') || this.hasAttribute('aria-labelledby')) this.#names.observe(this.getRootNode(), { subtree: true, childList: true });
  }

  /** Reads the current text and offers completions for it. */
  #update(): void {
    const text = this.#input.value;
    this.#suggestions = this.#suggest(this.#isEditing || this.#rejected ? text : '');
    this.#isChosen = false;
    if (this.#isEditing) {
      this.#draft = text.trim() ? this.#read(text) : null;
      this.#validate();
    }
    this.#active = this.#isEditing && this.#isMeant() ? 0 : -1;
    this.#list.replaceChildren(
      ...this.#suggestions.map((suggestion, i) => {
        const option = part('div', 'option', { role: 'option', id: `option-${i}`, 'aria-selected': 'false' });
        const text = part('span', 'option-text', { dir: 'auto' });
        const { completion } = suggestion;
        const typed = part('span', 'option-typed');
        typed.textContent = completion ? suggestion.text.slice(0, -completion.length) : suggestion.text;
        text.append(typed, completion);
        const label = part('span', 'option-label', { dir: 'auto' });
        label.textContent = suggestion.label;
        const hint = part('span', 'option-hint', { dir: 'auto' });
        hint.textContent = suggestion.hint;
        // Spaces keep the three columns apart for screen readers.
        option.append(text, ' ', label, ' ', hint);
        return option;
      }),
    );
    this.#activate(this.#active);
  }

  /**
   * Whether the first suggestion can be highlighted right away: it has to be what was typed, or continue it. Anything
   * else is a guess, and so is every suggestion next to a date that is complete but wrong.
   */
  #isMeant(): boolean {
    const [first] = this.#suggestions;
    const literal = this.#draft;
    if (!first || !literal) return false;
    if (!(literal instanceof DateShortcutError)) return first.result.iso === literal.iso || first.completion !== '';
    return first.completion !== '' && UNFINISHED.has(literal.code);
  }

  /** Highlights a suggestion because the user moved there. */
  #choose(index: number): void {
    this.#isChosen = true;
    this.#activate(index);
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
    write(this.#ghostTyped, this.#input.value);
    write(this.#ghostRest, active && this.#field.dir !== 'rtl' && this.#continues(active) ? active.completion : '');
    const result = active?.result ?? (this.#isEditing ? null : this.#result);
    write(this.#hint, result ? (active?.hint ?? this.dates.hint(result)) : '');
    if (this.#hasFocus) DateShortcutInputElement.#fit([this]);
    else this.#fitLater();

    if (this.#isBusy) return;
    const previous = this.#preview;
    this.#preview = (this.#isOpen && this.#suggestions[this.#active]) || null;
    const isSame = this.#preview?.text === previous?.text && this.#preview?.result.iso === previous?.result.iso;
    if (!isSame) this.dispatchEvent(new Event('preview'));
  }

  /** Fields that need another look at their width, which costs little if it is done for all of them at once. */
  static readonly #unfitted = new Set<DateShortcutInputElement>();

  #fitLater(): void {
    const waiting = DateShortcutInputElement.#unfitted;
    if (waiting.size === 0) {
      queueMicrotask(() => {
        const elements = [...waiting];
        waiting.clear();
        DateShortcutInputElement.#fit(elements);
      });
    }
    waiting.add(this);
  }

  /** In a narrow field, the hint makes room for the text. */
  static #fit(elements: readonly DateShortcutInputElement[]): void {
    for (const element of elements) element.#alignGhost();
    const sizes = elements.map((element) => {
      const { paddingInlineStart, paddingInlineEnd } = getComputedStyle(element.#input);
      return {
        room: element.#field.clientWidth,
        typed: element.#ghostTyped.offsetWidth + parseFloat(paddingInlineStart) + parseFloat(paddingInlineEnd),
        rest: element.#ghostRest.offsetWidth,
        hint: element.#hint.offsetWidth,
      };
    });
    elements.forEach((element, i) => {
      const { room, typed, rest, hint } = sizes[i]!;
      // Nothing has a width while the field is not on display.
      element.#hint.classList.toggle('cut', room > 0 && typed + rest + hint > room);
      if (room > 0 && typed > room) write(element.#ghostRest, '');
    });
  }

  /** The completion looks like the text that it continues, also if a page has styled only `::part(input)`. */
  #alignGhost(): void {
    const [wanted, own] = [getComputedStyle(this.#input), getComputedStyle(this.#ghost)];
    for (const name of GHOST_STYLES) if (own[name] !== wanted[name]) this.#ghost.style[name] = wanted[name];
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
      this.#updateListLabel();
      this.#frame = requestAnimationFrame(this.#follow);
      // The list is above everything else, so it has to go when the field is scrolled out of sight.
      this.#sight ??= globalThis.IntersectionObserver && new IntersectionObserver((entries) => {
        this.#list.style.visibility = entries.at(-1)!.isIntersecting ? '' : 'hidden';
      });
      this.#sight?.observe(this.#field);
    }
    this.#place();
    this.#activate(this.#active);
  }

  #close(): void {
    if (!this.#isOpen) return;
    this.#isOpen = false;
    cancelAnimationFrame(this.#frame);
    this.#sight?.disconnect();
    this.#list.style.visibility = '';
    if (this.#list.isConnected) this.#list.hidePopover?.();
    this.#list.hidden = true;
    this.#input.setAttribute('aria-expanded', 'false');
    this.#input.removeAttribute('aria-activedescendant');
    this.#updateListLabel();
    this.#render();
  }

  /** Does what Enter does in a built-in field: presses the submit button of the form. */
  #submit(): void {
    const { form } = this;
    if (!form) return;
    const root = form.getRootNode() as Document | ShadowRoot;
    // `form.elements` leaves out image buttons.
    const buttons = root.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input[type=submit], input[type=image]');
    const button = [...buttons].find((element) => element.form === form && (element.type === 'submit' || element.type === 'image'));
    if (button) button.click();
    else if (![...form.elements].some((element) => element !== this && (element.localName === this.localName || element.matches(TEXT_FIELDS)))) {
      form.requestSubmit();
    }
  }

  /** Moves the list along with the field. Scrolling, zooming or a message above can move it at any time. */
  readonly #follow = (): void => {
    if (this.#position() !== this.#placedAt) this.#place();
    this.#frame = requestAnimationFrame(this.#follow);
  };

  #position(): string {
    const { left, top, width, height } = this.#field.getBoundingClientRect();
    return [left, top, width, height, window.innerWidth, ...this.#visible()].join(' ');
  }

  /** The part of the window that is not behind an on-screen keyboard, from top to bottom. */
  #visible(): [number, number] {
    const { offsetTop = 0, height = window.innerHeight } = window.visualViewport ?? {};
    return [offsetTop, offsetTop + height];
  }

  /** Puts the list below the field, or above it if there is more room. */
  #place(): void {
    this.#placedAt = this.#position();
    const list = this.#list;
    const { style, scrollTop } = list;
    const gap = 4;
    // With `zoom`, the positions on the page are in other pixels than the styles of the list.
    const zoom = (list as { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    const box = this.#field.getBoundingClientRect();
    const field = { left: box.left / zoom, right: box.right / zoom, top: box.top / zoom, bottom: box.bottom / zoom, width: box.width / zoom };
    const [top, bottom] = this.#visible().map((y) => y / zoom) as [number, number];
    // Measured at the edge of the window, so that the last position does not limit the size.
    Object.assign(style, { left: '0', top: '0', minWidth: `${field.width}px`, maxHeight: '', width: '100%', maxWidth: 'none' });
    // Without the scrollbar, unlike the width of the window.
    const windowWidth = list.offsetWidth;
    style.width = 'max-content';
    list.classList.remove('narrow');
    list.classList.toggle('narrow', list.offsetWidth > windowWidth - 2 * gap);
    Object.assign(style, { width: '', maxWidth: '' });
    const below = bottom - field.bottom - 2 * gap;
    const above = field.top - top - 2 * gap;
    const isAbove = list.offsetHeight > below && above > below;
    style.maxHeight = `${Math.max(isAbove ? above : below, 80)}px`;
    const start = getComputedStyle(this).direction === 'rtl' ? field.right - list.offsetWidth : field.left;
    style.left = `${Math.max(Math.min(start, windowWidth - list.offsetWidth - gap), gap)}px`;
    style.top = `${isAbove ? field.top - gap - list.offsetHeight : field.bottom + gap}px`;
    list.scrollTop = scrollTop;
  }

  #optionAt(event: Event): number {
    const option = event.composedPath().find((node) => node instanceof Element && node.matches('[role=option]'));
    return option ? [...this.#list.children].indexOf(option as Element) : -1;
  }

  #onKeyDown(event: KeyboardEvent): void {
    // Safari ends a composition before it tells of the key that did so, with this code.
    if (event.isComposing || event.keyCode === 229) return;
    if (!this.#isEditable) {
      if (event.key === 'Enter') this.#submit();
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (event.shiftKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        if (event.altKey && this.#isOpen) {
          if (event.key === 'ArrowUp') this.#close();
          return;
        }
        if (!this.#isOpen) {
          this.#update();
          this.#open();
          // Having a look at the list is no wish to replace the date.
          if (event.altKey || (this.#result && !this.#isEditing)) return;
          if (this.#active < 0 && this.#isOpen) this.#choose(event.key === 'ArrowDown' ? 0 : this.#suggestions.length - 1);
          return;
        }
        const count = this.#suggestions.length;
        const step = event.key === 'ArrowDown' ? 1 : -1;
        this.#choose(this.#active < 0 ? (step > 0 ? 0 : count - 1) : (this.#active + step + count) % count);
        return;
      }
      case 'ArrowRight':
      case 'End': {
        const ghost = this.#ghostRest.textContent;
        const { selectionStart, selectionEnd, value } = this.#input;
        if (!ghost || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
        if (selectionStart !== value.length || selectionEnd !== value.length) return;
        event.preventDefault();
        // Can be undone, unlike a new value, and is an input like any other. There is nothing else that can do this.
        if (document.execCommand?.('insertText', false, ghost) && this.#input.value === value + ghost) return;
        this.#input.value = value + ghost;
        this.#update();
        this.#open();
        return;
      }
      case 'Enter':
        // Holding the key must not run through all that Enter can do.
        if (event.repeat) event.preventDefault();
        else if (this.#isOpen && this.#active >= 0) {
          event.preventDefault();
          this.#commit(this.#suggestions[this.#active]!.result);
        } else if (this.#isEditing) {
          event.preventDefault();
          // Nothing was understood, but something similar was found. A second Enter takes it, and nothing else does.
          const isTypo = this.#draft instanceof DateShortcutError && UNFINISHED.has(this.#draft.code);
          if (this.#isOpen && isTypo) this.#activate(0);
          else this.#commitText();
        } else {
          this.#close();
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
        } else if (!this.#result && this.#last) {
          // The text took the place of a date.
          this.#commit(this.#last);
        } else if (this.#isEditing || this.#rejected) {
          this.#rejected = null;
          this.#isEditing = false;
          this.#input.value = this.#result ? this.dates.format(this.#result) : '';
          this.#input.select();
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

for (const [property, attribute] of Object.entries(REFLECTED)) {
  Object.defineProperty(DateShortcutInputElement.prototype, property, {
    configurable: true,
    enumerable: true,
    get(this: HTMLElement) {
      return this.getAttribute(attribute) ?? this.getAttribute(WITHOUT_HYPHEN[attribute] ?? attribute) ?? '';
    },
    set(this: HTMLElement, value: unknown) {
      const written = WITHOUT_HYPHEN[attribute];
      if (written) this.removeAttribute(written);
      if (value === null || value === undefined) this.removeAttribute(attribute);
      else this.setAttribute(attribute, String(value));
    },
  });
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
