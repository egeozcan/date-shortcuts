/**
 * The engine without built-in languages, for bundles that should contain only what they use:
 *
 * ```ts
 * import { createFactory } from 'date-shortcut-parser/core';
 * import { de } from 'date-shortcut-parser/locales/de';
 *
 * const createDateShortcuts = createFactory(de);
 * ```
 */

export { createFactory } from './core';
export * from './public';
