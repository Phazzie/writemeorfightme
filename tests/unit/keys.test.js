import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeyStore } from '../../public/js/store/keys.js';
import { createFakeStorage } from '../helpers/fake-storage.js';
import { assertValid } from '../helpers/schema.js';

const ITEM = 'wmofm.keys';
const REMEMBER = 'wmofm.rememberKeys';
const K = {
  anthropic: 'sk-ant-api03-AAAAbbbbCCCC1111',
  openai: 'sk-proj-ZZZZyyyyXXXX2222',
  gemini: 'AIzaSyQQQQrrrrSSSS3333',
  xai: 'xai-MMMMnnnnOOOO4444',
};

function stores(local = {}, session = {}) {
  return { local: createFakeStorage(local), session: createFakeStorage(session) };
}

function itemKeys(storage) {
  const raw = storage.getItem(ITEM);
  return raw === null ? null : JSON.parse(raw);
}

function noKeyIn(storage, keys = Object.values(K)) {
  const all = JSON.stringify(storage.dump());
  for (const k of keys) assert.ok(!all.includes(k), `local storage holds a key: ${all}`);
  assert.equal(storage.getItem(ITEM), null, 'local storage still has a wmofm.keys item');
}

test('P-keys-1: set then get returns the trimmed key; empty set clears it', () => {
  const s = stores();
  const ks = createKeyStore(s);
  ks.set('anthropic', `  ${K.anthropic} \n`);
  assert.equal(ks.get('anthropic'), K.anthropic);
  ks.set('openai', `\t${K.openai}\r\n`);
  assert.equal(ks.get('openai'), K.openai);
  assert.deepEqual(ks.getAll(), { anthropic: K.anthropic, openai: K.openai });
  // saved trimmed (S5: "Saved keys are trimmed of spaces and line breaks")
  assert.deepEqual(itemKeys(s.local), { anthropic: K.anthropic, openai: K.openai });

  ks.set('anthropic', '   ');
  assert.ok(!ks.get('anthropic'), 'an empty set must clear the key');
  assert.deepEqual(ks.getAll(), { openai: K.openai });
  ks.set('openai', '');
  assert.ok(!ks.get('openai'));
  assert.deepEqual(ks.getAll(), {});

  // a fresh store over the same storage sees the same thing
  ks.set('gemini', K.gemini);
  const again = createKeyStore(s);
  assert.equal(again.get('gemini'), K.gemini);
  assert.deepEqual(again.getAll(), { gemini: K.gemini });
});

test('P-keys-2: with remember off, local storage holds no key at all after any sequence of calls', () => {
  // Starts remembered with keys in local storage; switching off must remove them from local.
  const s = stores({ [ITEM]: JSON.stringify({ anthropic: K.anthropic, openai: K.openai }) });
  const ks = createKeyStore(s);
  assert.equal(ks.get('anthropic'), K.anthropic);
  ks.setRemember(false);
  assert.equal(ks.remember(), false);
  assert.equal(s.local.getItem(REMEMBER), 'false');
  noKeyIn(s.local);

  const steps = [
    () => ks.set('gemini', K.gemini),
    () => ks.set('xai', ` ${K.xai} `),
    () => ks.clear('openai'),
    () => ks.set('openai', K.openai),
    () => ks.set('anthropic', ''),
    () => ks.setRemember(false),
    () => ks.getAll(),
    () => ks.get('xai'),
    () => ks.set('anthropic', K.anthropic),
  ];
  for (const step of steps) {
    step();
    noKeyIn(s.local);
  }
  assert.deepEqual(ks.getAll(), { anthropic: K.anthropic, openai: K.openai, gemini: K.gemini, xai: K.xai });

  // A new store over the same storages still remembers "off" and still keeps local clean.
  const again = createKeyStore(s);
  assert.equal(again.remember(), false);
  assert.equal(again.get('xai'), K.xai);
  again.set('xai', 'xai-REPLACEMENT-5555');
  noKeyIn(s.local, [...Object.values(K), 'xai-REPLACEMENT-5555']);
  assert.equal(again.get('xai'), 'xai-REPLACEMENT-5555');
});

test('P-keys-3: switching remember on and off keeps the keys and moves them', () => {
  const s = stores();
  const ks = createKeyStore(s);
  assert.equal(ks.remember(), true, 'remember defaults to true');
  ks.set('anthropic', K.anthropic);
  ks.set('gemini', K.gemini);
  const expected = { anthropic: K.anthropic, gemini: K.gemini };
  assert.deepEqual(itemKeys(s.local), expected);
  assertValid(assert, 'S5-keys.schema.json#/$defs/keys', itemKeys(s.local));

  ks.setRemember(false);
  assert.equal(ks.remember(), false);
  assert.deepEqual(ks.getAll(), expected);
  assert.deepEqual(itemKeys(s.session), expected, 'keys moved to session storage');
  assert.equal(s.local.getItem(ITEM), null, 'local item deleted');
  assert.equal(s.local.getItem(REMEMBER), 'false');

  ks.setRemember(true);
  assert.equal(ks.remember(), true);
  assert.deepEqual(ks.getAll(), expected);
  assert.deepEqual(itemKeys(s.local), expected, 'keys moved back to local storage');
  assert.equal(s.local.getItem(REMEMBER), 'true');
  const sessionLeft = JSON.stringify(s.session.dump());
  assert.ok(!sessionLeft.includes(K.anthropic) && !sessionLeft.includes(K.gemini), 'keys were moved, not copied, back to local');

  const again = createKeyStore(s);
  assert.equal(again.remember(), true);
  assert.deepEqual(again.getAll(), expected);
});

test("P-keys-4: absent providers are absent in getAll(), never \"\"", () => {
  const s = stores();
  const ks = createKeyStore(s);
  assert.deepEqual(ks.getAll(), {});
  ks.set('openai', K.openai);
  const all = ks.getAll();
  assert.deepEqual(all, { openai: K.openai });
  for (const p of ['anthropic', 'gemini', 'xai']) assert.ok(!(p in all), `${p} should be absent`);
  ks.set('xai', K.xai);
  ks.clear('xai');
  ks.set('gemini', ' ');
  const after = ks.getAll();
  assert.deepEqual(after, { openai: K.openai });
  assert.ok(!Object.values(after).includes(''));
  const stored = itemKeys(s.local);
  assert.deepEqual(stored, { openai: K.openai });
  assertValid(assert, 'S5-keys.schema.json#/$defs/keys', stored);
});

test('P-keys-5: damaged JSON in storage gives no keys instead of a crash', () => {
  const s = stores({ [ITEM]: '{"anthropic": "sk-ant-' });
  const ks = createKeyStore(s);
  assert.deepEqual(ks.getAll(), {});
  assert.ok(!ks.get('anthropic'));
  ks.set('openai', K.openai);
  assert.equal(ks.get('openai'), K.openai);

  const s2 = stores({ [REMEMBER]: 'false' }, { [ITEM]: 'not json at all' });
  const ks2 = createKeyStore(s2);
  assert.equal(ks2.remember(), false);
  assert.deepEqual(ks2.getAll(), {});
  assert.ok(!ks2.get('gemini'));
});
