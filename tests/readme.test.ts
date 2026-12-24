import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { engine, read, readRange } from './helpers';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

/** Rows such as "| `fri`, `friday` | 2024-05-17 |". */
const rows = [...readme.matchAll(/^\| (`.+`) \| (\d{4}-\d{2}-\d{2}\S*) \|$/gm)].flatMap(([, inputs, result]) =>
  [...inputs!.matchAll(/`([^`]+)`/g)].map(([, input]) => [input!, result!] as const),
);

describe('the README', () => {
  it('has examples', () => expect(rows.length).toBeGreaterThan(70));

  it.each(rows)('says that %s is %s', (input, result) => {
    expect((result.includes('/') ? readRange : read)(engine(), input)).toBe(result);
  });

  it('names the right errors', () => {
    const section = readme.slice(readme.indexOf('| Code | Example |'), readme.indexOf('Messages of errors'));
    const code = (input: string) => read(engine(), input);
    expect(['next fryday', 'today tomorrow', 'next', '2/30', '25:00', 'Mon, May 17, 2024', '+9999y', 'last 7 days'].map((input) => {
      expect(section).toContain(input);
      return code(input);
    })).toEqual([
      'unknown_word', 'syntax', 'syntax', 'invalid_date', 'invalid_time', 'weekday_mismatch', 'out_of_range', 'unexpected_range',
    ]);
    expect(readRange(engine(), 'today - yesterday')).toBe('reversed_range');
    expect(code('17/5')).toBe('invalid_date');
    expect(code('1/31 +1m')).toBe('2025-02-28');
  });
});
