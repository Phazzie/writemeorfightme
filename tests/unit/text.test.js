import test from 'node:test';
import assert from 'node:assert/strict';
import { uid, nowIso, wordCount, labelFor, slug, lastFour } from '../../public/js/core/text.js';
import { validate, assertValid } from '../helpers/schema.js';

test('P-text-1: uid() matches the S4 id pattern and 1,000 calls give 1,000 different values', () => {
  const seen = new Set();
  for (let i = 0; i < 1000; i++) {
    const id = uid();
    assert.equal(typeof id, 'string');
    assert.equal(id.length, 16, 'uid is 16 characters (plan step 1)');
    assert.match(id, /^[A-Za-z0-9_-]{16}$/);
    // S4 record ids use common.schema.json#/$defs/id; check ids use their own pattern.
    assertValid(assert, 'common.schema.json#/$defs/id', id);
    assert.deepEqual(validate('S4-workspace.schema.json#/$defs/check/properties/id', id), []);
    seen.add(id);
  }
  assert.equal(seen.size, 1000);
});

test('P-text-2: labelFor(0)="A", labelFor(25)="Z", labelFor(26)="AA", labelFor(701)="ZZ"', () => {
  assert.equal(labelFor(0), 'A');
  assert.equal(labelFor(25), 'Z');
  assert.equal(labelFor(26), 'AA');
  assert.equal(labelFor(27), 'AB');
  assert.equal(labelFor(701), 'ZZ');
});

test('P-text-3: wordCount("  one two\\nthree  ")=3, wordCount("")=0', () => {
  assert.equal(wordCount('  one two\nthree  '), 3);
  assert.equal(wordCount(''), 0);
  assert.equal(wordCount('   \n\t  '), 0);
});

test('P-text-4: slug("The Gift-Card Scene!! (v2)")="the-gift-card-scene-v2", slug("!!!")="session"', () => {
  assert.equal(slug('The Gift-Card Scene!! (v2)'), 'the-gift-card-scene-v2');
  assert.equal(slug('!!!'), 'session');
});

test('P-text-5: lastFour("sk-abcdef1234")="…1234" and never contains any other part of the key', () => {
  const key = 'sk-abcdef1234';
  const out = lastFour(key);
  assert.equal(out, '…1234');
  const shown = out.slice(1);
  assert.equal(shown, key.slice(-4));
  for (const part of ['sk', 'sk-', 'abcdef', 'f1234', '-a', 'def1']) {
    assert.ok(!out.includes(part), `must not contain "${part}"`);
  }
  assert.equal(lastFour(''), '');
  assert.equal(lastFour(undefined), '');
  assert.equal(lastFour(null), '');
});

test('P-text-6: nowIso() is a valid ISO 8601 UTC time', () => {
  const before = Date.now();
  const s = nowIso();
  const after = Date.now();
  assert.equal(typeof s, 'string');
  assert.match(s, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
  const t = Date.parse(s);
  assert.ok(!Number.isNaN(t));
  assertValid(assert, 'common.schema.json#/$defs/time', s);
  // It is the current time (allowing for a whole-second format).
  assert.ok(t >= before - 1000 && t <= after + 1000, `${s} is not the current time`);
});
