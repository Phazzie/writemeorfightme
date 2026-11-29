import test from 'node:test';
import assert from 'node:assert/strict';
import { STARTER_CHECKS } from '../../public/js/prompts/starter-checks.js';
import { wording } from '../helpers/prompts-wording.js';

const W = wording();
const NAMES = ['WTF does that mean?', 'AI writing failure modes', 'Canon fidelity', 'Flattening', 'Dialogue and voice', 'POV and knowledge leaks'];

test('P-starter-1: exactly six, with names "WTF does that mean?", "AI writing failure modes", "Canon fidelity", "Flattening", "Dialogue and voice", "POV and knowledge leaks"', () => {
  assert.ok(Array.isArray(STARTER_CHECKS));
  assert.equal(STARTER_CHECKS.length, 6);
  // The wording file lists them in this order, with their starterId in brackets.
  assert.deepEqual(W.STARTERS.map((s) => s.name), NAMES, 'the wording file agrees with the promise');
  assert.deepEqual(STARTER_CHECKS.map((c) => c.name), NAMES);
  assert.deepEqual(STARTER_CHECKS.map((c) => c.starterId), W.STARTERS.map((s) => s.starterId));
});

test('P-starter-2: each instruction equals its 06c-wording.md text exactly', () => {
  assert.equal(STARTER_CHECKS.length, W.STARTERS.length);
  for (const s of W.STARTERS) {
    const c = STARTER_CHECKS.find((x) => x.name === s.name);
    assert.ok(c, `starter check "${s.name}" exists`);
    assert.equal(c.instructions, s.instructions, `"${s.name}" instructions`);
  }
});
