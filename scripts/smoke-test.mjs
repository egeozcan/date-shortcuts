// Checks the built package from both module systems; runs on every Node version in engines.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const LOCALES = ['de', 'en', 'es', 'fr', 'it', 'nl', 'pt', 'tr'];
const ENTRIES = ['', '/core', '/element', ...LOCALES.map((name) => `/locales/${name}`)];
const options = { now: new Date('2024-05-15T10:00:00Z'), timeZone: 'America/New_York' };

const esm = {};
const cjs = {};
for (const entry of ENTRIES) {
  const name = `date-shortcut-parser${entry}`;
  esm[entry] = await import(name);
  cjs[entry] = require(name);
  // Node 20.19+ can require() ESM too, so check that require really resolves to the CJS build.
  assert.ok(require.resolve(name).endsWith('.cjs'), name);
  assert.notEqual(esm[entry], cjs[entry]);
}

for (const modules of [esm, cjs]) {
  const { createDateShortcuts, DateShortcutError } = modules[''];
  const dates = createDateShortcuts(options);
  assert.equal(dates.parse('tomorrow 5pm').date.toISOString(), '2024-05-16T21:00:00.000Z');
  assert.equal(dates.parseRange('last 7 days').iso, '2024-05-09/2024-05-15');
  assert.equal(dates.suggest('tom')[0].text, 'tomorrow');
  assert.throws(() => dates.parse('nonsense'), DateShortcutError);

  const { createFactory } = modules['/core'];
  assert.equal(modules['/core'].DateShortcutError, DateShortcutError);
  for (const name of LOCALES) {
    const create = createFactory(modules[`/locales/${name}`][name]);
    const own = create(options);
    for (const { text, result } of own.suggest('')) assert.equal(own.parse(text).iso, result.iso);
    assert.equal(own.parse(own.format(own.parse('2024-05-17'))).iso, '2024-05-17');
  }

  // Without a DOM the element cannot be used, but importing it for server-side rendering must work.
  assert.equal(typeof modules['/element'].DateShortcutInputElement, 'function');
}

console.log(`smoke test passed on Node ${process.version}`);
