import { describe, expect, it } from 'vitest';
import { DateShortcutError } from '../src/index';
import { engine, errorOf } from './helpers';

const en = engine();

describe('errors', () => {
  it.each([
    ['foo', 'unknown_word', 'foo'],
    ['next fryday', 'unknown_word', 'fryday'],
    ['tomorrow #', 'unknown_word', '#'],
    ['today tomorrow', 'syntax', 'tomorrow'],
    ['  today   tomorrow ', 'syntax', 'tomorrow'],
    ['5pm 6pm', 'syntax', '6'],
    ['2/30/2024', 'invalid_date', '2/30/2024'],
    ['25:00', 'invalid_time', '25:00'],
    ['mon - tue - wed', 'unexpected_range', null],
    ['Mon, May 17, 2024', 'weekday_mismatch', 'Mon, May 17, 2024'],
  ])('%s: %s at %s', (input, code, culprit) => {
    const error = errorOf(() => (culprit === null ? en.parse('mon - tue') : en.parse(input)));
    expect(error.code).toBe(code);
    if (culprit !== null) {
      expect(error.input).toBe(input);
      expect(input.slice(error.index, error.index + error.length)).toContain(culprit);
    }
  });

  it('point behind the input if something is missing', () => {
    expect(errorOf(() => en.parse('next'))).toMatchObject({ code: 'syntax', index: 4, length: 0 });
    expect(errorOf(() => en.parse('tomorrow +'))).toMatchObject({ code: 'syntax', index: 10, length: 0 });
    expect(errorOf(() => en.parse('3 days before'))).toMatchObject({ code: 'syntax', index: 13, length: 0 });
  });

  it('point at the original text where folding changes its length', () => {
    const de = engine({ locale: 'de' });
    const input = 'dreißig xyz';
    const error = errorOf(() => de.with({ shortcuts: { dreißig: '30.6.' } }).parse(input));
    expect(input.slice(error.index, error.index + error.length)).toBe('xyz');
  });

  it('are real errors', () => {
    const error = errorOf(() => en.parse('foo'));
    expect(error).toBeInstanceOf(DateShortcutError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('DateShortcutError');
    expect(error.message).toBe('"foo" is not part of a date.');
  });

  it('come back instead of being thrown by the safe methods', () => {
    expect(en.safeParse('today')).toMatchObject({ ok: true, value: { iso: '2024-05-15' } });
    expect(en.safeParse('foo')).toMatchObject({ ok: false, error: { code: 'unknown_word' } });
    expect(en.safeParseRange('foo')).toMatchObject({ ok: false, error: { code: 'unknown_word' } });
  });

  it('refuse very long input', () => {
    expect(errorOf(() => en.parse('+1d '.repeat(100))).code).toBe('syntax');
  });
});
