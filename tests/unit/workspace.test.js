import test from 'node:test';
import assert from 'node:assert/strict';
import { openWorkspace } from '../../public/js/store/workspace.js';
import { createFakeIndexedDB, quotaError } from '../helpers/fake-idb.js';
import { makeSettings, makePrompt, makeCanon, makeCheck, makeSession, makeRun, modelDraft, ownDraft, richSession, T0, T1 } from '../helpers/store-records.js';

const OPEN_FAIL = "The browser won't let this page save. Turn off private browsing or allow site data, then reload.";
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const msgOf = (e) => (typeof e === 'string' ? e : e && e.message);

function everyKind() {
  return [
    makeSettings(),
    makePrompt({ text: 'A scene request.' }),
    makeCanon({ id: 'canonOne01', name: 'Book one', text: 'Chapter 1.\n\nIt began.' }),
    makeCheck({ id: 'checkOne01' }),
    makeCheck({ id: 'starter-wtf', name: 'WTF does that mean?', starter: true, starterId: 'wtf' }),
    makeSession({ id: 'sessionA01', title: 'First' }),
    richSession({ id: 'sessionB01' }),
  ];
}

test('P-workspace-1: a record put, then the database closed and reopened, comes back equal', async () => {
  const idb = createFakeIndexedDB();
  const ws = await openWorkspace(idb);
  const rec = richSession();
  const copy = structuredClone(rec);
  await ws.put(rec);
  ws.close();

  const info = idb.inspect('write-me-or-fight-me');
  assert.ok(info, 'database is named write-me-or-fight-me');
  assert.equal(info.version, 1);
  assert.ok(info.stores.records, 'store "records" exists');
  assert.equal(info.stores.records.keyPath, 'id');
  assert.ok('kind' in info.stores.records.indexes, 'index "kind" exists');

  const ws2 = await openWorkspace(idb);
  assert.deepEqual(await ws2.get(rec.id), copy);
  ws2.close();
});

test('P-workspace-2: all("session") returns only sessions', async () => {
  const ws = await openWorkspace(createFakeIndexedDB());
  for (const r of everyKind()) await ws.put(r);
  const sessions = await ws.all('session');
  assert.equal(sessions.length, 2);
  assert.ok(sessions.every((s) => s.kind === 'session'));
  assert.deepEqual([...sessions].sort(byId), everyKind().filter((r) => r.kind === 'session').sort(byId));
  const checks = await ws.all('check');
  assert.equal(checks.length, 2);
  assert.ok(checks.every((c) => c.kind === 'check'));
  ws.close();
});

test('P-workspace-3: a record containing a key property anywhere is rejected and nothing is stored', async () => {
  const ws = await openWorkspace(createFakeIndexedDB());
  await ws.put(makeCanon({ id: 'canonKeep1', text: 'The key to the door was under the mat.' }));
  const before = await ws.all();
  assert.equal(before.length, 1, 'a record that only mentions the word "key" in its text is stored');

  const bad = [
    { ...makeCanon({ id: 'canonBad01' }), key: 'sk-ant-xxxxxxxx' },
    { ...makeSettings(), apiKey: 'sk-xxxxxxxx' },
    makeSession({ id: 'sessionBad', drafts: [{ ...ownDraft({ id: 'draftBad01', label: 'A', text: 'x' }), meta: { deep: [{ keys: { openai: 'sk-1' } }] } }] }),
    makeSession({ id: 'sessionBd2', drafts: [modelDraft({ id: 'draftBad02', label: 'A', run: { ...makeRun(), extra: [{ nested: { key: 'k' } }] } })] }),
  ];
  for (const rec of bad) {
    await assert.rejects(() => Promise.resolve().then(() => ws.put(rec)), `put should reject ${rec.id}`);
    assert.ok(!(await ws.get(rec.id)), `${rec.id} must not be stored`);
  }
  const settingsStored = await ws.get('settings');
  assert.ok(!settingsStored, 'the settings record with apiKey was not stored');
  assert.deepEqual(await ws.all(), before);
  ws.close();
});

test('P-workspace-4: recoverInterrupted turns running and queued runs (in sessions and in prompt improvements) into stopped with the warning and keeps their text; other runs are untouched', async () => {
  const idb = createFakeIndexedDB();
  const ws = await openWorkspace(idb);
  const s = richSession({ id: 'sessionInt1' });
  // a running draft run with text, a queued critique, a running check run, a queued compare
  s.drafts[0].run = { ...s.drafts[0].run, status: 'running', text: 'Half a scene', usage: undefined, ms: undefined, servedModel: null, stopReason: null };
  delete s.drafts[0].run.usage;
  delete s.drafts[0].run.ms;
  s.drafts[0].text = 'Half a scene';
  s.drafts[0].critiques.push(makeRun({ id: 'runCritQ01', provider: 'xai', status: 'queued', text: '' }));
  s.drafts[0].checks[0].run = { ...s.drafts[0].checks[0].run, status: 'running', text: '{"verdict":' };
  s.drafts[0].checks[0].parsed = null;
  delete s.drafts[0].checks[0].located;
  s.compares[0].run = { ...s.compares[0].run, status: 'queued', text: '' };
  s.compares.push({ blind: false, draftIds: ['draftA0001', 'draftB0001'], run: makeRun({ id: 'runCompar2', provider: 'gemini', status: 'cut_off', warning: 'Cut off: this hit the length limit, so it isn\'t finished. Raise \'max length\' in Settings and run again.', text: 'Partly' }) });
  const untouchedSession = richSession({ id: 'sessionOk01' });
  const prompt = makePrompt({
    text: 'Request',
    improvements: [
      makeRun({ id: 'runImpRun1', status: 'running', text: 'Better req' }),
      makeRun({ id: 'runImpDone', status: 'complete', text: 'Done req' }),
      makeRun({ id: 'runImpErr1', status: 'error', text: '', error: { kind: 'network', provider: 'anthropic', status: 0, message: "Couldn't reach Claude.", action: 'Check your internet connection, then press Run again.', detail: '', retryable: true } }),
    ],
  });
  await ws.put(s);
  await ws.put(untouchedSession);
  await ws.put(prompt);
  await ws.recoverInterrupted();

  const got = await ws.get('sessionInt1');
  const stoppedOk = (run, text) => {
    assert.equal(run.status, 'stopped');
    assert.equal(run.warning, 'Closed while running');
    assert.equal(run.text, text);
  };
  stoppedOk(got.drafts[0].run, 'Half a scene');
  stoppedOk(got.drafts[0].critiques[1], '');
  stoppedOk(got.drafts[0].checks[0].run, '{"verdict":');
  stoppedOk(got.compares[0].run, '');
  // untouched runs
  assert.deepEqual(got.drafts[0].critiques[0], s.drafts[0].critiques[0]);
  assert.deepEqual(got.compares[1].run, s.compares[1].run);
  assert.equal(got.drafts[0].text, 'Half a scene');
  assert.deepEqual(await ws.get('sessionOk01'), untouchedSession);

  const p = await ws.get('prompt');
  stoppedOk(p.improvements[0], 'Better req');
  assert.deepEqual(p.improvements[1], prompt.improvements[1]);
  assert.deepEqual(p.improvements[2], prompt.improvements[2]);
  ws.close();

  // still that way after reopening
  const ws2 = await openWorkspace(idb);
  assert.equal((await ws2.get('sessionInt1')).drafts[0].run.status, 'stopped');
  ws2.close();
});

test('P-workspace-8: all() with no kind returns every record; after close() a new openWorkspace sees the same data', async () => {
  const idb = createFakeIndexedDB();
  const ws = await openWorkspace(idb);
  const recs = everyKind();
  for (const r of recs) await ws.put(r);
  const all = await ws.all();
  assert.deepEqual([...all].sort(byId), [...recs].sort(byId));
  await ws.remove('sessionA01');
  const afterRemove = await ws.all();
  assert.equal(afterRemove.length, recs.length - 1);
  ws.close();

  const ws2 = await openWorkspace(idb);
  assert.deepEqual([...(await ws2.all())].sort(byId), [...afterRemove].sort(byId));
  await ws2.clear();
  assert.deepEqual(await ws2.all(), []);
  ws2.close();
  const ws3 = await openWorkspace(idb);
  assert.deepEqual(await ws3.all(), []);
  ws3.close();
});

test('P-workspace-9: when put fails (e.g. storage full), whether by throwing or through an error/abort event, it rejects with an error whose message is "Couldn\'t save: <browser\'s reason>." and whose reason is the browser\'s reason alone', async () => {
  const cases = [
    // reported later through the request's error event and the transaction's abort event
    [quotaError('Disk is full'), {}, 'Disk is full'],
    // a trailing full stop in the browser's message is not doubled
    [quotaError('The quota has been exceeded.'), {}, 'The quota has been exceeded'],
    // an empty message falls back on the error's name
    [quotaError(''), {}, 'QuotaExceededError'],
    // thrown synchronously from put() itself
    [new DOMException('The object could not be cloned.', 'DataCloneError'), { sync: true }, 'The object could not be cloned'],
    [quotaError('Disk is full'), { sync: true }, 'Disk is full'],
  ];
  for (const [browserError, how, reason] of cases) {
    const why = `${browserError.name} "${browserError.message}" ${how.sync ? 'thrown' : 'by event'}`;
    const idb = createFakeIndexedDB();
    const ws = await openWorkspace(idb);
    await ws.put(makeCanon({ id: 'canonFirst' }));
    idb.setPutFailure(browserError, how);
    let err;
    let threwSync = false;
    try {
      let pending;
      try {
        pending = ws.put(makeCanon({ id: 'canonSecnd' }));
      } catch (e) {
        threwSync = true;
        throw e;
      }
      await pending;
    } catch (e) {
      err = e;
    }
    assert.equal(threwSync, false, `${why}: put returns a rejected promise, it does not throw`);
    assert.ok(err, `${why}: put must reject`);
    assert.equal(err.message, `Couldn't save: ${reason}.`, why);
    assert.equal(err.reason, reason, why);
    idb.setPutFailure(null);
    assert.ok(!(await ws.get('canonSecnd')), `${why}: nothing stored`);
    await ws.put(makeCanon({ id: 'canonThird' }));
    assert.ok(await ws.get('canonThird'), `${why}: a later put works again`);
    ws.close();
  }
});

test('P-workspace-5: when opening fails, the error is the plain sentence', async () => {
  for (const idb of [createFakeIndexedDB({ failOpen: true }), createFakeIndexedDB({ throwOnOpen: true }), undefined]) {
    let err;
    try {
      await openWorkspace(idb);
    } catch (e) {
      err = e;
    }
    assert.ok(err !== undefined, 'openWorkspace must reject');
    assert.equal(msgOf(err), OPEN_FAIL);
  }
});

test('P-workspace-6: all("canon") returns docs sorted by order, then addedAt', async () => {
  const ws = await openWorkspace(createFakeIndexedDB());
  const docs = [
    makeCanon({ id: 'aaaCanon01', name: 'Third', order: 2, addedAt: T0 }),
    makeCanon({ id: 'bbbCanon02', name: 'Second', order: 0, addedAt: T1 }),
    makeCanon({ id: 'cccCanon03', name: 'Fourth', order: 3, addedAt: T0 }),
    makeCanon({ id: 'dddCanon04', name: 'First', order: 0, addedAt: T0 }),
    makeCanon({ id: 'eeeCanon05', name: 'Middle', order: 1, addedAt: '2026-11-29T12:00:00.000Z' }),
  ];
  for (const d of [docs[2], docs[0], docs[4], docs[1], docs[3]]) await ws.put(d);
  await ws.put(makeSession());
  const got = await ws.all('canon');
  assert.deepEqual(
    got.map((d) => d.name),
    ['First', 'Second', 'Middle', 'Third', 'Fourth'],
  );
  ws.close();
});

test('P-workspace-7: persist is called once when given, and opening works when it is missing or throws', async () => {
  let calls = 0;
  const ws = await openWorkspace(createFakeIndexedDB(), {
    persist: () => {
      calls++;
      return Promise.resolve(true);
    },
  });
  assert.equal(calls, 1);
  await ws.put(makeCanon());
  assert.equal(calls, 1);
  ws.close();

  const ws2 = await openWorkspace(createFakeIndexedDB());
  await ws2.put(makeCanon());
  assert.ok(await ws2.get('canonDoc01'));
  ws2.close();

  const ws3 = await openWorkspace(createFakeIndexedDB(), {
    persist: () => {
      throw new Error('not allowed');
    },
  });
  await ws3.put(makeCanon());
  assert.ok(await ws3.get('canonDoc01'));
  ws3.close();

  const ws4 = await openWorkspace(createFakeIndexedDB(), { persist: () => Promise.resolve(false) });
  await ws4.put(makeCanon());
  assert.ok(await ws4.get('canonDoc01'));
  ws4.close();
});
