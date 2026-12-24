/** Styles of the input element. System colors follow the color scheme of the page. */
export const styles = /* css */ `
  :host {
    --_accent: var(--date-shortcut-accent, #0b57d0);
    --_accent-text: var(--date-shortcut-accent-text, #fff);
    --_background: var(--date-shortcut-background, Field);
    --_text: var(--date-shortcut-text, FieldText);
    --_muted: var(--date-shortcut-muted, color-mix(in srgb, var(--_text) 62%, var(--_background)));
    --_border: var(--date-shortcut-border, color-mix(in srgb, var(--_text) 45%, var(--_background)));
    --_error: var(--date-shortcut-error, #c5221f);
    --_radius: var(--date-shortcut-radius, 6px);
    /* As wide as .width where nothing else is said, but able to shrink, also in a fieldset or a grid. */
    display: inline-grid;
    /* Keeps what is only for screen readers from making the page longer. */
    position: relative;
    /* For a page that says "display: flex". */
    flex-direction: column;
    grid-template-columns: minmax(0, auto);
    align-content: start;
    max-inline-size: 100%;
    color: var(--_text);
    font: inherit;
  }
  .width { inline-size: 20em; max-inline-size: 100%; }
  :host([mode=range i]) .width, :host([mode^=datetime i]) .width { inline-size: 25em; }
  :host([mode=datetime-range i]) .width { inline-size: 31em; }
  :host([hidden]) { display: none; }
  @supports (color: light-dark(red, red)) {
    :host {
      --_accent: var(--date-shortcut-accent, light-dark(#0b57d0, #a8c7fa));
      --_accent-text: var(--date-shortcut-accent-text, light-dark(#fff, #062e6f));
      --_error: var(--date-shortcut-error, light-dark(#b3261e, #ffb4ab));
    }
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  .visually-hidden {
    position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
  }
  [part=field] {
    position: relative;
    display: flex;
    align-items: center;
    background: var(--_background);
    border: 1px solid var(--_border);
    border-radius: var(--_radius);
  }
  [part=field]:focus-within { outline: 2px solid var(--_accent); outline-offset: -1px; }
  [part=field]:has(input[aria-invalid]) { border-color: var(--_error); }
  [part=field]:has(input:disabled) { opacity: 0.6; }
  [part=input], [part=ghost] {
    font: inherit; letter-spacing: inherit; word-spacing: inherit; text-transform: none; text-indent: 0;
    text-align: start; padding: 0.5em 0.65em; border: 0; margin: 0; white-space: pre;
  }
  [part=input] {
    position: relative; flex: 1; min-inline-size: 0; inline-size: 100%; background: none; color: inherit; outline: none;
  }
  [part=input]::placeholder { color: var(--_muted); opacity: 1; }
  [part=ghost] {
    position: absolute; inset: 0; overflow: hidden; pointer-events: none; color: var(--_muted);
    display: flex; align-items: center;
  }
  [part=ghost] .typed { visibility: hidden; }
  [part=hint] {
    flex: none; padding-inline-end: 0.75em; color: var(--_muted); font-size: 0.85em; white-space: nowrap;
    pointer-events: none;
  }
  [part=hint]:empty { display: none; }
  /* Still has a width, which tells when there is room for it again. */
  [part=hint].cut { position: absolute; inset-inline-end: 0; visibility: hidden; }
  [part=message] { margin-block-start: 0.3em; color: var(--_error); font-size: 0.85em; white-space: normal; }
  [part=list] {
    display: grid; grid-template-columns: 1fr auto auto; align-content: start; column-gap: 1em;
    position: fixed; inset: auto; margin: 0; padding: 4px; overflow: auto; overscroll-behavior: contain;
    max-inline-size: calc(100vw - 8px); text-align: start; text-indent: 0; text-transform: none;
    background: var(--_background); color: var(--_text);
    border: 1px solid var(--_border); border-radius: var(--_radius);
    box-shadow: 0 6px 24px rgb(0 0 0 / 0.2);
    z-index: 1000;
  }
  [part=option] {
    display: grid; grid-template-columns: subgrid; grid-column: 1 / -1; align-items: baseline;
    padding: 0.45em 0.6em; border-radius: calc(var(--_radius) - 2px); cursor: default; white-space: nowrap;
  }
  [part=option]:hover { background: color-mix(in srgb, var(--_text) 9%, var(--_background)); }
  [part=option]:hover [part=option-hint] { color: color-mix(in srgb, var(--_text) 72%, var(--_background)); }
  [part=option][aria-selected=true] { background: var(--_accent); color: var(--_accent-text); }
  [part=option-text] { min-inline-size: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 600; white-space: pre; }
  [part=option-typed] { font-weight: 400; }
  [part=option-label] { font-variant-numeric: tabular-nums; }
  [part=option-hint] { color: var(--_muted); font-size: 0.85em; text-align: end; }
  [part=option][aria-selected=true] [part=option-hint] { color: inherit !important; }
  /* Too narrow for three columns: the date goes below the text. */
  .narrow {
    grid-template-columns: minmax(0, 1fr) auto;
    [part=option-text] { white-space: pre-wrap; }
    [part=option-label] { grid-row: 2; grid-column: 1 / -1; color: var(--_muted); font-size: 0.9em; white-space: normal; }
    [part=option]:hover [part=option-label] { color: color-mix(in srgb, var(--_text) 72%, var(--_background)); }
    [part=option][aria-selected=true] [part=option-label] { color: inherit; }
    [part=option-hint] { grid-column: 2; }
  }
  @media (forced-colors: active) {
    [part=ghost] { color: GrayText; }
    [part=option][aria-selected=true] { background: Highlight; color: HighlightText; forced-color-adjust: none; }
  }
`;
