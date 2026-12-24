import { createFactory } from './core';
import { de, en, es, fr, it, nl, pt, tr } from './locales';
import type { DateShortcuts, DateShortcutsOptions } from './types';

/**
 * Creates an engine that turns shortcuts into dates and completes them while they are typed.
 *
 * ```ts
 * const dates = createDateShortcuts({ locale: 'en-GB', timeZone: 'Europe/London' });
 * dates.parse('next fri 5pm').date;
 * dates.suggest('tom');
 * ```
 */
export const createDateShortcuts: (options?: DateShortcutsOptions) => DateShortcuts = createFactory(
  en, de, es, fr, it, nl, pt, tr,
);

export * from './public';
export { de, en, es, fr, it, nl, pt, tr };
