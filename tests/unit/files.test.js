import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBackup, readBackup, makeChecksFile, readChecksFile, sessionToMarkdown, containsKey } from '../../public/js/files.js';
import { assertValid } from '../helpers/schema.js';
import { makeSettings, makePrompt, makeCanon, makeCheck, makeSession, makeRun, modelDraft, ownDraft, richSession, T0 } from '../helpers/store-records.js';

const KEY_SENTENCE = "This file would contain one of your API keys, so it wasn't saved. Remove the key from the text it appears in, then try again.";
const NOT_JSON = "This file isn't a Write Me or Fight Me file (it isn't JSON). Pick the .json file the app saved.";
const WRONG_BACKUP = "This isn't a Write Me or Fight Me backup. Pick the right file.";
const WRONG_CHECKS = "This isn't a Write Me or Fight Me checks file. Pick the right file.";
const NEWER = 'This file was made by a newer version of the app. Update the app, then import it.';
const KEYS = {
  anthropic: 'sk-ant-api03-SECRETanthropic77',
  openai: 'sk-proj-SECRETopenai88',
  gemini: 'AIzaSECRETgemini99',
  xai: 'xai-SECRETxai00',
};
const NOW = '2026-11-29T15:30:00.000Z';
const now = () => NOW;
const IMPORT = 'S11-files.schema.json#/$defs/importResult';
// The plan doesn't say whether existingIds / existingNames is an array or a Set, so the tests pass
// an array that also answers .has().
const list = (arr) => Object.assign([...arr], { has: (x) => arr.includes(x) });

function records() {
  return [
    makeSettings(),
    makePrompt({ text: 'Write the scene.', ownDraft: 'half typed' }),
    makeCanon({ id: 'canonOne01', text: 'Canon “text” with Unicode — and\nlines.' }),
    makeCheck({ id: 'checkOne01' }),
    makeCheck({ id: 'starter-flattening', name: 'Flattening', starter: true, starterId: 'flattening' }),
    richSession(),
  ];
}

function thrownMessage(fn) {
  let err;
  let threw = false;
  try {
    fn();
  } catch (e) {
    threw = true;
    err = e;
  }
  assert.ok(threw, 'expected it to refuse (throw)');
  return typeof err === 'string' ? err : err && err.message;
}

test('P-files-1: a backup read back gives the same records', () => {
  const recs = records();
  const text = makeBackup(recs, KEYS, now);
  assert.equal(typeof text, 'string');
  const obj = JSON.parse(text);
  assert.equal(text, JSON.stringify(obj, null, 2), 'JSON with 2-space indent');
  assertValid(assert, 'S11-files.schema.json#/$defs/backup', obj);
  assert.equal(obj.exportedAt, NOW);
  const back = readBackup(text, list([]));
  assertValid(assert, IMPORT, back);
  assert.equal(back.ok, true);
  assert.deepEqual(back.records, recs);
  assert.equal(back.added, recs.length);
  assert.equal(back.replaced, 0);
  assert.deepEqual(back.replacingIds, []);
});

test("P-files-2: if any saved key's value is inside the output, makeBackup, makeChecksFile and sessionToMarkdown refuse with a plain sentence", () => {
  // controls: no key inside, no refusal
  assert.equal(typeof makeBackup(records(), KEYS, now), 'string');
  assert.equal(typeof makeChecksFile([makeCheck()], KEYS), 'string');
  assert.equal(typeof sessionToMarkdown(richSession(), KEYS), 'string');

  const leakyCanon = makeCanon({ id: 'canonLeak1', text: `I pasted my key here: ${KEYS.openai} by mistake.` });
  assert.equal(thrownMessage(() => makeBackup([...records(), leakyCanon], KEYS, now)), KEY_SENTENCE);

  const leakyCheck = makeCheck({ instructions: `Use ${KEYS.gemini} to look things up.` });
  assert.equal(thrownMessage(() => makeChecksFile([makeCheck({ id: 'checkTwo02' }), leakyCheck], KEYS)), KEY_SENTENCE);

  const s = richSession();
  s.drafts[1].text = `My draft. ${KEYS.xai}`;
  assert.equal(thrownMessage(() => sessionToMarkdown(s, KEYS)), KEY_SENTENCE);

  const s2 = richSession();
  s2.drafts[0].critiques[0].text = `Critique quoting ${KEYS.anthropic}`;
  assert.equal(thrownMessage(() => sessionToMarkdown(s2, KEYS)), KEY_SENTENCE);

  // containsKey: keys shorter than 8 characters are ignored
  assert.equal(containsKey(`x ${KEYS.openai} y`, KEYS), true);
  assert.equal(containsKey('nothing secret here', KEYS), false);
  assert.equal(containsKey('the word abc appears', { xai: 'abc' }), false);
  assert.equal(containsKey('has 1234567 in it', { openai: '1234567' }), false);
  assert.equal(containsKey('has 12345678 in it', { openai: '12345678' }), true);
  assert.equal(containsKey('anything', {}), false);
  // a short key never causes a refusal
  assert.equal(typeof makeBackup([makeCanon({ text: 'abc' })], { xai: 'abc' }, now), 'string');
});

test("P-files-3: makeBackup's parsed output has exactly the keys app, kind, version, exportedAt, records, and records deep-equals the records given", () => {
  for (const saved of [KEYS, {}]) {
    const recs = records();
    const obj = JSON.parse(makeBackup(recs, saved, now));
    assert.deepEqual(Object.keys(obj).sort(), ['app', 'exportedAt', 'kind', 'records', 'version']);
    assert.deepEqual(obj.records, recs);
    assert.deepEqual(recs, records(), 'the records given are left unchanged');
  }
  assert.deepEqual(JSON.parse(makeBackup([], {}, now)).records, []);
});

test('P-files-4: wrong app, wrong kind, newer version, broken JSON each give ok:false with a sentence, and no records', () => {
  const good = JSON.parse(makeBackup(records(), {}, now));
  const goodChecks = { app: 'write-me-or-fight-me', kind: 'checks', version: 1, checks: [{ name: 'A', instructions: 'Look for A.' }] };
  const backupCases = [
    [JSON.stringify({ ...good, app: 'some-other-app' }), WRONG_BACKUP],
    [JSON.stringify({ ...good, kind: 'checks' }), WRONG_BACKUP],
    [JSON.stringify(goodChecks), WRONG_BACKUP],
    [JSON.stringify({ ...good, version: 2 }), NEWER],
    ['{"app": "write-me-or-fight-me", "kind": "backup", ', NOT_JSON],
    ['not json at all', NOT_JSON],
  ];
  for (const [text, sentence] of backupCases) {
    const r = readBackup(text, list([]));
    assertValid(assert, IMPORT, r);
    assert.deepEqual(r, { ok: false, error: sentence });
  }
  const checksCases = [
    [JSON.stringify({ ...goodChecks, app: 'other' }), WRONG_CHECKS],
    [JSON.stringify({ ...goodChecks, kind: 'backup' }), WRONG_CHECKS],
    [JSON.stringify(good), WRONG_CHECKS],
    [JSON.stringify({ ...goodChecks, version: 7 }), NEWER],
    ['[{"name": ', NOT_JSON],
  ];
  for (const [text, sentence] of checksCases) {
    const r = readChecksFile(text, list([]), now);
    assertValid(assert, IMPORT, r);
    assert.deepEqual(r, { ok: false, error: sentence });
  }
  // a damaged record: nothing imported. <n> counts from 1; <what is missing> is "no <field>" for the
  // first missing required field (S4's required order: id, kind, name, ... for a canon doc).
  const damagedCases = [
    [[good.records[0], { id: 'canonX0001', kind: 'canon' }], 'Item 2 in this file is damaged (no name), so nothing was imported.'],
    [[{ ...good.records[3], id: undefined }, good.records[0]], 'Item 1 in this file is damaged (no id), so nothing was imported.'],
  ];
  for (const [recs, sentence] of damagedCases) {
    const r = readBackup(JSON.stringify({ ...good, records: recs }), list([]));
    assertValid(assert, IMPORT, r);
    assert.deepEqual(r, { ok: false, error: sentence });
  }
});

test('P-files-5: readBackup reports which ids already exist, so the app can ask before replacing', () => {
  const recs = records();
  const text = makeBackup(recs, {}, now);
  const r = readBackup(text, list(['settings', 'checkOne01', 'someOtherId']));
  assertValid(assert, IMPORT, r);
  assert.equal(r.ok, true);
  assert.deepEqual([...r.replacingIds].sort(), ['checkOne01', 'settings']);
  assert.equal(r.replaced, 2);
  assert.equal(r.added, recs.length - 2);
  assert.deepEqual(r.records, recs);
});

test('P-files-6: imported checks get new names with " (2)" when the name is taken', () => {
  const file = {
    app: 'write-me-or-fight-me',
    kind: 'checks',
    version: 1,
    checks: [
      { name: 'Flattening', instructions: 'Find flattening.' },
      { name: 'Mine', instructions: 'Find mine.' },
      { name: 'Fresh', instructions: 'Find fresh things.' },
    ],
  };
  const r = readChecksFile(JSON.stringify(file), list(['Flattening', 'Mine', 'Mine (2)', 'Other']), now);
  assertValid(assert, IMPORT, r);
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.records.map((c) => c.name),
    ['Flattening (2)', 'Mine (3)', 'Fresh'],
  );
  assert.deepEqual(
    r.records.map((c) => c.instructions),
    ['Find flattening.', 'Find mine.', 'Find fresh things.'],
  );
  for (const c of r.records) {
    assertValid(assert, 'S4-workspace.schema.json#/$defs/check', c);
    assert.equal(c.starter, false);
    assert.equal(c.kind, 'check');
    assert.equal(c.createdAt, NOW);
    assert.equal(c.updatedAt, NOW);
    assert.ok(!('starterId' in c), 'imported checks have no starterId (files.js Details)');
  }
  assert.equal(new Set(r.records.map((c) => c.id)).size, 3, 'new ids');
  assert.equal(r.added, 3);
  assert.equal(r.replaced, 0);
  assert.deepEqual(r.replacingIds, []);

  // round trip through makeChecksFile
  const text = makeChecksFile([makeCheck({ id: 'checkOne01', name: 'Mine' }), makeCheck({ id: 'starter-wtf', name: 'WTF does that mean?', starter: true, starterId: 'wtf' })], {});
  const obj = JSON.parse(text);
  assertValid(assert, 'S11-files.schema.json#/$defs/checksFile', obj);
  assert.deepEqual(obj.checks, [
    { name: 'Mine', instructions: makeCheck().instructions },
    { name: 'WTF does that mean?', instructions: makeCheck().instructions },
  ]);
  const back = readChecksFile(text, list(['Mine']), now);
  assert.deepEqual(
    back.records.map((c) => c.name),
    ['Mine (2)', 'WTF does that mean?'],
  );
  assert.ok(back.records.every((c) => c.id !== 'checkOne01' && c.id !== 'starter-wtf' && c.starter === false));
});

test('P-files-7: session Markdown has the sections in S11 order, draft and critique text unchanged, and "(not found in draft)" next to findings S9 couldn\'t find, "(about something missing)" for empty quotes', () => {
  const s = richSession();
  s.drafts[0].text = s.drafts[0].run.text = 'The cat sat on the mat. Rain fell on the roof.\n\n*Not* a heading # really\n\n- a dash line';
  const md = sessionToMarkdown(s, KEYS);
  const at = (needle, from = 0) => {
    const i = md.indexOf(needle, from);
    assert.ok(i >= 0, `missing: ${needle}`);
    return i;
  };
  const order = [
    '# The Gift-Card Scene',
    '## Prompt',
    'Write the gift-card scene.',
    '## Draft A: Claude (claude-opus-5-5)',
    s.drafts[0].text,
    '### Critique by OpenAI (gpt-6-astra)',
    s.drafts[0].critiques[0].text,
    '### Check: Flattening (Gemini)',
    'Two problems and a gap.',
    'The cat sat on the mat.',
    'A dog barked twice.',
    '(not found in draft)',
    '(about something missing)',
    'No weather.',
    '## Draft B: Me',
    'My own version of the scene.',
    '## Comparisons',
    'Draft A is stronger.',
  ];
  let last = -1;
  for (const needle of order) {
    const i = at(needle, last + 1);
    assert.ok(i > last, `"${needle}" is out of order`);
    last = i;
  }
  assert.ok(md.startsWith('# The Gift-Card Scene'));
  const lines = md.split('\n');
  assert.ok(lines.includes('# The Gift-Card Scene'));
  assert.ok(lines.includes('## Prompt'));
  assert.ok(lines.includes('## Draft A: Claude (claude-opus-5-5)'));
  assert.ok(lines.includes('### Critique by OpenAI (gpt-6-astra)'));
  assert.ok(lines.includes('### Check: Flattening (Gemini)'));
  assert.ok(lines.includes('## Draft B: Me'));
  assert.ok(lines.includes('## Comparisons'));
  // exactly one of each tag, and the found finding gets neither
  assert.equal(md.split('(not found in draft)').length - 1, 1);
  assert.equal(md.split('(about something missing)').length - 1, 1);
  const tooPlain = at('Too plain.');
  assert.ok(at('(not found in draft)') > tooPlain, 'the found finding has no "not found" tag');
  assert.ok(at('(not found in draft)') > at('A dog barked twice.'));
  assert.ok(at('(not found in draft)') < at('No weather.'));
  // complete runs get no status line
  assert.ok(!md.includes('**Status:'));
});

test('P-files-8: a cut-off, blocked, stopped or failed draft gets its S11 status line in the Markdown', () => {
  const cutWarn = "Cut off: this hit the length limit, so it isn't finished. Raise 'max length' in Settings and run again.";
  const blockWarn = 'OpenAI stopped early for a safety or policy reason (content_filter). Rephrase the request, or try another model.';
  const err = { kind: 'server', provider: 'xai', status: 500, message: 'Grok had a problem on its side (error 500).', action: 'Press Run again. If it keeps happening, try later.', detail: '', retryable: true };
  const s = makeSession({
    id: 'sessionMd01',
    title: 'Statuses',
    drafts: [
      modelDraft({ id: 'draftA0001', label: 'A', run: makeRun({ id: 'runA000001', provider: 'anthropic', status: 'cut_off', warning: cutWarn, text: 'Cut text', stopReason: 'max_tokens' }) }),
      modelDraft({ id: 'draftB0001', label: 'B', run: makeRun({ id: 'runB000001', provider: 'openai', status: 'blocked', warning: blockWarn, text: 'Blocked text' }) }),
      modelDraft({ id: 'draftC0001', label: 'C', run: makeRun({ id: 'runC000001', provider: 'gemini', status: 'stopped', warning: null, text: 'Stopped text' }) }),
      modelDraft({ id: 'draftD0001', label: 'D', run: makeRun({ id: 'runD000001', provider: 'xai', status: 'error', warning: null, text: '', error: err }) }),
      modelDraft({ id: 'draftE0001', label: 'E', run: makeRun({ id: 'runE000001', provider: 'anthropic', status: 'stopped', warning: 'Closed while running', text: 'Closed text' }) }),
      modelDraft({ id: 'draftF0001', label: 'F', run: makeRun({ id: 'runF000001', provider: 'openai', status: 'complete', text: 'Finished text' }) }),
    ],
    nextLabelIndex: 6,
  });
  const md = sessionToMarkdown(s, KEYS);
  const lines = md.split('\n');
  const lineAfter = (heading) => {
    const i = lines.indexOf(heading);
    assert.ok(i >= 0, `missing heading ${heading}`);
    let j = i + 1;
    while (j < lines.length && lines[j].trim() === '') j++;
    return lines[j];
  };
  assert.equal(lineAfter('## Draft A: Claude (claude-opus-5-5)'), `**Status: cut off** — ${cutWarn}`);
  assert.equal(lineAfter('## Draft B: OpenAI (gpt-6-astra)'), `**Status: blocked** — ${blockWarn}`);
  assert.equal(lineAfter('## Draft C: Gemini (gemini-pro-latest)'), '**Status: stopped** — Stopped before it finished.');
  assert.equal(lineAfter('## Draft D: Grok (grok-4.7)'), `**Status: error** — ${err.message}`);
  assert.equal(lineAfter('## Draft E: Claude (claude-opus-5-5)'), '**Status: stopped** — Closed while running');
  assert.ok(!lineAfter('## Draft F: OpenAI (gpt-6-astra)').startsWith('**Status:'));
  for (const t of ['Cut text', 'Blocked text', 'Stopped text', 'Closed text', 'Finished text']) assert.ok(md.includes(t));
});
