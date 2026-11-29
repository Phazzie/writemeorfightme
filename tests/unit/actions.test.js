import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, within, checkReply, KEYS } from '../helpers/store-actions.js';
import { quotaError } from '../helpers/fake-idb.js';
import { assertValid } from '../helpers/schema.js';
import { formatCanon } from '../../public/js/prompts/canon.js';
import { makeSettings, makePrompt, makeCanon, makeCheck, makeSession, makeRun, modelDraft, ALL_PROVIDERS, T0, T1 } from '../helpers/store-records.js';

const SESSION = 'S4-workspace.schema.json#/$defs/session';
const PROMPT_REC = 'S4-workspace.schema.json#/$defs/promptDraft';
const CALL_REQUEST = 'S2-model-caller.schema.json#/$defs/callRequest';
const SAVE_FAIL = "Couldn't save: Disk is full. Your latest changes aren't saved yet. Free up disk space, or download a backup from Settings.";
const STOP_FIRST = 'Stop the running calls first.';
const CHECK = makeCheck({ id: 'checkFlat01', name: 'Flattening', instructions: 'Find every flattened mechanism.' });
const OPTS = { timeout: 8000 };

async function setup(opts = {}) {
  const env = await makeEnv({ ...opts, records: [CHECK, ...(opts.records || [])] });
  await within(env.actions.load(), 1500, 'load');
  return env;
}

const act = (env, name, ...args) => within(env.actions[name](...args), 1500, name);

async function ok(env, name, ...args) {
  const r = await act(env, name, ...args);
  assert.ok(r && r.ok === true, `${name} should succeed: ${JSON.stringify(r)}`);
  return r;
}

const last = (env) => env.caller.calls[env.caller.calls.length - 1];

// Generate drafts (new session) with the given providers and finish each with the given text.
async function sessionWithDrafts(env, texts = { anthropic: 'Draft A text about the gift card.', openai: 'Draft B text about the gift card.' }, prompt = 'Write the gift-card scene.') {
  await ok(env, 'setPrompt', prompt);
  const before = env.caller.calls.length;
  await ok(env, 'draft', Object.keys(texts), { newSession: true });
  for (const c of env.caller.calls.slice(before)) c.complete(texts[c.request.provider]);
  await env.settle();
  return env.session();
}

const draftByProvider = (s, p) => s.drafts.find((d) => d.author.type === 'model' && d.author.provider === p);

function allRuns(state) {
  const out = [];
  for (const r of state.prompt?.improvements || []) out.push(r);
  const s = state.session;
  if (s) {
    for (const d of s.drafts) {
      if (d.run) out.push(d.run);
      out.push(...d.critiques);
      for (const c of d.checks) out.push(c.run);
    }
    for (const c of s.compares) out.push(c.run);
  }
  return out;
}
const runIn = (state, id) => allRuns(state).find((r) => r.id === id) || null;

function serverError(provider, label) {
  return { kind: 'server', provider, status: 500, message: `${label} had a problem on its side (error 500).`, action: 'Press Run again. If it keeps happening, try later.', detail: '', retryable: true };
}

test('P-actions-1: drafting with 4 providers starts 4 calls without waiting for any to finish, and one provider failing still leaves the other three complete', OPTS, async () => {
  const env = await setup();
  await ok(env, 'setPrompt', 'Write the gift-card scene.');
  await ok(env, 'draft', ALL_PROVIDERS, { newSession: true });
  assert.equal(env.caller.calls.length, 4);
  assert.ok(env.caller.calls.every((c) => !c.done));
  assert.deepEqual(env.caller.calls.map((c) => c.request.provider).sort(), [...ALL_PROVIDERS].sort());
  for (const c of env.caller.calls) {
    if (c.request.provider === 'openai') {
      c.sendText('Partial');
      c.finish({ status: 'error', text: 'Partial', error: serverError('openai', 'OpenAI'), stopReason: null, servedModel: null });
    } else c.complete(`Text from ${c.request.provider}.`);
  }
  await env.settle();
  const s = env.session();
  assert.equal(s.drafts.length, 4);
  for (const p of ALL_PROVIDERS) {
    const d = draftByProvider(s, p);
    if (p === 'openai') {
      assert.equal(d.run.status, 'error');
      assert.deepEqual(d.run.error, serverError('openai', 'OpenAI'));
    } else {
      assert.equal(d.run.status, 'complete');
      assert.equal(d.text, `Text from ${p}.`);
    }
  }
  const saved = await env.workspace.get(s.id);
  assert.deepEqual(saved.drafts.map((d) => d.run.status).sort(), ['complete', 'complete', 'complete', 'error']);
});

test('P-actions-2: every call gets the full canon block of the active docs, in S4 order, and the run records which docs went with their sizes', OPTS, async () => {
  const docA = makeCanon({ id: 'zzCanonA01', name: 'Doc A', text: 'Alpha canon text.\nWith “quotes” and </document> inside.', order: 0, addedAt: T1 });
  const docB = makeCanon({ id: 'aaCanonB01', name: 'Doc "B"', text: 'Beta canon text.', order: 1, addedAt: T0 });
  const docA2 = makeCanon({ id: 'bbCanonA02', name: 'Doc A2', text: 'Alpha-two canon text.', order: 0, addedAt: '2026-11-29T11:00:00.000Z' });
  const docC = makeCanon({ id: 'mmCanonC01', name: 'Doc C', text: 'Gamma text that is switched off.', order: 0, on: false });
  const env = await setup({ records: [docB, docC, docA2, docA] });
  const block = formatCanon([docA, docA2, docB]);
  const sent = [docA, docA2, docB].map((d) => ({ id: d.id, name: d.name, chars: d.text.length }));
  await ok(env, 'setPrompt', 'Write the gift-card scene.');
  await ok(env, 'draft', ['anthropic', 'gemini'], { newSession: true });
  for (const c of env.caller.calls) {
    assert.equal(c.request.canon, block);
    assert.ok(!c.request.canon.includes('Gamma'));
  }
  for (const d of env.session().drafts) assert.deepEqual(d.run.canonSent, sent);
  for (const c of env.caller.calls) c.complete('Draft text.');
  await env.settle();
  const a = env.session().drafts[0];
  await ok(env, 'critique', [a.id], ['xai']);
  assert.equal(last(env).request.canon, block);
  assert.deepEqual(env.session().drafts[0].critiques[0].canonSent, sent);
});

test('P-actions-3: a missing key starts no calls and returns the plain sentence', OPTS, async () => {
  const env = await setup({ keys: { anthropic: KEYS.anthropic } });
  await ok(env, 'setPrompt', 'Write the gift-card scene.');
  assert.deepEqual(await act(env, 'draft', ['anthropic', 'gemini', 'openai'], { newSession: true }), { ok: false, error: 'Add a Gemini key in Settings first.' });
  assert.deepEqual(await act(env, 'improve', ['openai', 'anthropic']), { ok: false, error: 'Add a OpenAI key in Settings first.' });
  assert.equal(env.caller.calls.length, 0);
  assert.equal(env.actions.state().sessions.length, 0);
  await env.settle();
  assert.equal((await env.workspace.all('session')).length, 0);
});

test('P-actions-4: after each done, the saved session matches S4 and holds the final text; with four runs finishing at the same moment, all four final texts are in the saved session', OPTS, async () => {
  const env = await setup();
  await ok(env, 'setPrompt', 'Write the gift-card scene.');
  await ok(env, 'draft', ALL_PROVIDERS, { newSession: true });
  const id = env.session().id;
  const calls = env.caller.calls;
  for (const c of calls) c.sendText(`Start ${c.request.provider}. `);
  await env.settle();
  calls[0].complete(`Final ${calls[0].request.provider}.`);
  await env.settle();
  let saved = await env.workspace.get(id);
  assertValid(assert, SESSION, saved);
  const first = saved.drafts.find((d) => d.run.id === calls[0].request.callId);
  assert.equal(first.text, `Start ${calls[0].request.provider}. Final ${calls[0].request.provider}.`);
  assert.equal(first.run.status, 'complete');
  // the other three finish in the same moment
  for (const c of calls.slice(1)) c.complete(`Final ${c.request.provider}.`);
  await env.settle();
  saved = await env.workspace.get(id);
  assertValid(assert, SESSION, saved);
  for (const c of calls) {
    const d = saved.drafts.find((x) => x.run.id === c.request.callId);
    assert.equal(d.run.status, 'complete');
    assert.equal(d.text, `Start ${c.request.provider}. Final ${c.request.provider}.`);
    assert.equal(d.run.text, d.text);
  }
  const json = JSON.stringify(await env.workspace.all());
  for (const k of Object.values(KEYS)) assert.ok(!json.includes(k), 'a key was saved in the workspace');
});

test('P-actions-5: a check result holds the parsed findings and a location for each; a quote not in the draft is located as not found', OPTS, async () => {
  const env = await setup();
  const s = await sessionWithDrafts(env, { anthropic: 'The cat sat on the mat. Rain fell on the roof.' });
  const a = s.drafts[0];
  await ok(env, 'check', [a.id], [CHECK.id], ['gemini']);
  const call = last(env);
  assert.equal(call.request.provider, 'gemini');
  call.complete(
    checkReply([
      { quote: 'The cat sat on the mat.', issue: 'Too plain.', fix: 'Add a detail.', severity: 'low' },
      { quote: 'A dog barked twice.', issue: 'Invented.', fix: 'Remove it.', severity: 'high' },
    ]),
  );
  await env.settle();
  const cr = env.session().drafts[0].checks[0];
  assert.equal(cr.checkId, CHECK.id);
  assert.equal(cr.checkName, CHECK.name);
  assert.equal(cr.checkInstructions, CHECK.instructions);
  assert.equal(cr.run.id, call.request.callId);
  assert.equal(cr.parsed.ok, true);
  assert.equal(cr.parsed.verdict, 'minor');
  assert.deepEqual(cr.parsed.findings.map((f) => f.quote), ['The cat sat on the mat.', 'A dog barked twice.']);
  assert.deepEqual(cr.located, [{ found: true, start: 0, end: 23, exact: true, count: 1 }, { found: false }]);
  const saved = await env.workspace.get(s.id);
  assertValid(assert, SESSION, saved);
  assert.deepEqual(saved.drafts[0].checks[0].parsed, cr.parsed);
  assert.deepEqual(saved.drafts[0].checks[0].located, cr.located);
});

test("P-actions-6: revise adds a new draft, uses the original draft's own provider and model, and never changes the original", OPTS, async () => {
  const env = await setup();
  const s = await sessionWithDrafts(env);
  const a = draftByProvider(s, 'anthropic');
  await ok(env, 'critique', [a.id], ['openai']);
  last(env).complete('Make the ending sharper.');
  await env.settle();
  const critId = draftByProvider(env.session(), 'anthropic').critiques[0].id;
  env.updateSettings((x) => {
    x.providers.anthropic.model = 'claude-other-9';
    return x;
  });
  const original = structuredClone(draftByProvider(env.session(), 'anthropic'));
  const count = env.session().drafts.length;
  await ok(env, 'revise', a.id, [critId], 'gemini');
  const call = last(env);
  assert.equal(call.request.provider, 'anthropic');
  assert.equal(call.request.model, 'claude-opus-5-5');
  assert.ok(call.request.user.includes('Draft A text about the gift card.'));
  assert.ok(call.request.user.includes('Make the ending sharper.'));
  let cur = env.session();
  assert.equal(cur.drafts.length, count + 1);
  const rev = cur.drafts.find((d) => d.run && d.run.id === call.request.callId);
  assert.deepEqual(rev.revisedFrom, { draftId: a.id, usedIds: [critId] });
  assert.deepEqual(rev.author, { type: 'model', provider: 'anthropic', model: 'claude-opus-5-5' });
  call.complete('Revised draft text.');
  await env.settle();
  cur = env.session();
  assert.deepEqual(cur.drafts.find((d) => d.id === a.id), original);
  assert.equal(cur.drafts.find((d) => d.id === rev.id).text, 'Revised draft text.');
  const saved = await env.workspace.get(s.id);
  assert.deepEqual(saved.drafts.find((d) => d.id === a.id), original);

  // my own draft is revised by the provider passed in
  await ok(env, 'ownDraft', 'My own draft text.');
  const me = env.session().drafts.find((d) => d.author.type === 'me');
  await ok(env, 'critique', [me.id], ['openai']);
  last(env).complete('Cut the first line.');
  await env.settle();
  const meCrit = env.session().drafts.find((d) => d.id === me.id).critiques[0].id;
  await ok(env, 'revise', me.id, [meCrit], 'xai');
  assert.equal(last(env).request.provider, 'xai');
  assert.equal(last(env).request.model, 'grok-4.7');
});

test('P-actions-7: no function calls the caller unless it was called itself (nothing runs on create or on load)', OPTS, async () => {
  const old = makeSession({
    id: 'sessionOld1',
    title: 'Old one',
    drafts: [modelDraft({ id: 'draftOld01', label: 'A', run: makeRun({ id: 'runOld0001', status: 'stopped', warning: 'Closed while running', text: 'Half' }) })],
    nextLabelIndex: 1,
  });
  const env = await makeEnv({ records: [CHECK, old], settings: makeSettings({ studio: { openSessionId: 'sessionOld1' } }), prompt: makePrompt({ text: 'A request.' }) });
  const untouched = () => {
    assert.equal(env.caller.calls.length, 0);
    assert.equal(env.caller.log.listModels, 0);
    assert.equal(env.caller.stops.length, 0);
    assert.equal(env.caller.log.stopAll, 0);
  };
  await env.settle();
  untouched();
  await within(env.actions.load());
  await env.settle();
  untouched();
  assert.equal(env.actions.state().session.id, 'sessionOld1');
  env.actions.state();
  env.actions.liveCount();
  await act(env, 'setPrompt', 'Another request.');
  await act(env, 'setOwnDraftBox', 'typing...');
  await act(env, 'openSession', 'sessionOld1');
  await act(env, 'renameSession', 'sessionOld1', 'Renamed');
  await env.settle();
  untouched();
});

test('P-actions-8: compare with blind true sends a prompt with no model names', OPTS, async () => {
  const env = await setup();
  const s = await sessionWithDrafts(env, { anthropic: 'First draft about the cards.', openai: 'Second draft about the cards.' });
  await ok(env, 'ownDraft', 'My draft about the cards.');
  const ids = env.session().drafts.map((d) => d.id);
  assert.equal(ids.length, 3);
  await ok(env, 'compare', ids, ['xai'], true);
  const req = last(env).request;
  const text = `${req.system}\n${req.canon}\n${req.user}`.toLowerCase();
  for (const name of ['claude', 'anthropic', 'openai', 'gpt', 'gemini', 'google', 'grok', 'xai', 'opus', 'astra']) assert.ok(!text.includes(name), `blind compare mentions ${name}`);
  for (const t of ['First draft about the cards.', 'Second draft about the cards.', 'My draft about the cards.']) assert.ok(req.user.includes(t));
  const cmp = env.session().compares[0];
  assert.equal(cmp.blind, true);
  assert.deepEqual(cmp.draftIds, ids);
  // not blind: author names are given (S7: '<Label> (<model>)' or 'Me')
  await ok(env, 'compare', ids.slice(0, 2), ['xai'], false);
  const open = last(env).request.user;
  assert.ok(open.includes('Claude (claude-opus-5-5)'));
  assert.ok(open.includes('OpenAI (gpt-6-astra)'));
  assert.equal(s.id, env.session().id);
});

test("P-actions-9: a model, effort, max length or temperature changed in settings between two calls is used by the second call's request", OPTS, async () => {
  const env = await setup();
  await ok(env, 'setPrompt', 'Write the gift-card scene.');
  await ok(env, 'draft', ['openai', 'anthropic'], { newSession: true });
  const first = Object.fromEntries(env.caller.calls.map((c) => [c.request.provider, c.request]));
  for (const r of Object.values(first)) assertValid(assert, CALL_REQUEST, r);
  assert.equal(first.openai.model, 'gpt-6-astra');
  assert.equal(first.openai.effort, '');
  assert.equal(first.openai.maxTokens, 32000);
  assert.equal(first.openai.temperature, null);
  assert.equal(first.openai.key, KEYS.openai);
  assert.equal(first.anthropic.model, 'claude-opus-5-5');
  assert.equal(first.anthropic.key, KEYS.anthropic);
  for (const c of env.caller.calls) assert.ok(runIn(env.actions.state(), c.request.callId), 'callId is the run id');
  env.updateSettings((x) => {
    x.providers.openai = { ...x.providers.openai, model: 'gpt-6-mini', effort: 'high', maxTokens: 4000, temperature: 0.7 };
    x.providers.anthropic = { ...x.providers.anthropic, model: 'claude-sonnet-5', effort: 'max', maxTokens: 9000 };
    return x;
  });
  const before = env.caller.calls.length;
  await ok(env, 'draft', ['openai', 'anthropic'], { newSession: false });
  const second = Object.fromEntries(env.caller.calls.slice(before).map((c) => [c.request.provider, c.request]));
  for (const r of Object.values(second)) assertValid(assert, CALL_REQUEST, r);
  assert.equal(second.openai.model, 'gpt-6-mini');
  assert.equal(second.openai.effort, 'high');
  assert.equal(second.openai.maxTokens, 4000);
  assert.equal(second.openai.temperature, 0.7);
  assert.equal(second.anthropic.model, 'claude-sonnet-5');
  assert.equal(second.anthropic.effort, 'max');
  assert.equal(second.anthropic.maxTokens, 9000);
});

test('P-actions-10: canon text edited and saved is what the next call sends; a doc switched off is not sent', OPTS, async () => {
  const docA = makeCanon({ id: 'canonAAA01', name: 'Doc A', text: 'Old canon text A.', order: 0 });
  const docB = makeCanon({ id: 'canonBBB01', name: 'Doc B', text: 'Canon text B.', order: 1 });
  const env = await setup({ records: [docA, docB] });
  await ok(env, 'setPrompt', 'Write the gift-card scene.');
  await ok(env, 'draft', ['anthropic'], { newSession: true });
  assert.equal(last(env).request.canon, formatCanon([docA, docB]));
  last(env).complete('Draft.');
  await env.settle();
  const editedA = { ...docA, text: 'New canon text A, edited.', updatedAt: T1 };
  await env.workspace.put(editedA);
  await env.workspace.put({ ...docB, on: false, updatedAt: T1 });
  await ok(env, 'draft', ['anthropic'], { newSession: false });
  const canon = last(env).request.canon;
  assert.equal(canon, formatCanon([editedA]));
  assert.ok(canon.includes('New canon text A, edited.'));
  assert.ok(!canon.includes('Old canon text A.'));
  assert.ok(!canon.includes('Canon text B.'));
  const run = runIn(env.actions.state(), last(env).request.callId);
  assert.deepEqual(run.canonSent, [{ id: 'canonAAA01', name: 'Doc A', chars: editedA.text.length }]);
});

test('P-actions-11: rerun works for all five run kinds, adds a new run, and leaves the old one unchanged', OPTS, async () => {
  const env = await setup();
  await ok(env, 'setPrompt', 'Write the gift-card scene.');
  await ok(env, 'improve', ['anthropic']);
  last(env).complete('Improved request.');
  await env.settle();
  const s = await sessionWithDrafts(env, { anthropic: 'Draft A text about the gift card.', openai: 'Draft B text about the gift card.' }, 'Write the gift-card scene.');
  const a = draftByProvider(s, 'anthropic');
  const b = draftByProvider(s, 'openai');
  await ok(env, 'critique', [a.id], ['gemini']);
  last(env).complete('Critique of A.');
  await ok(env, 'check', [a.id], [CHECK.id], ['xai']);
  last(env).complete(checkReply([], 'pass', 'Clean.'));
  await ok(env, 'compare', [a.id, b.id], ['anthropic'], true);
  last(env).complete('A beats B.');
  await env.settle();
  const st = env.actions.state();
  const A = st.session.drafts.find((d) => d.id === a.id);
  const ids = {
    draft: A.run.id,
    critique: A.critiques[0].id,
    check: A.checks[0].run.id,
    compare: st.session.compares[0].run.id,
    improvement: st.prompt.improvements[0].id,
  };
  const oldRuns = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, structuredClone(runIn(st, id))]));
  const newIds = {};
  for (const [kind, id] of Object.entries(ids)) {
    const before = env.caller.calls.length;
    await ok(env, 'rerun', id);
    assert.equal(env.caller.calls.length, before + 1, `${kind}: one new call`);
    const neu = env.caller.calls[before];
    const old = env.caller.byId(id);
    assert.notEqual(neu.request.callId, id);
    assert.equal(neu.request.provider, old.request.provider, kind);
    assert.equal(neu.request.system, old.request.system, `${kind}: same task`);
    assert.equal(neu.request.user, old.request.user, `${kind}: same task`);
    assert.equal(neu.request.canon, old.request.canon, `${kind}: same task`);
    newIds[kind] = neu.request.callId;
    neu.complete(`Again: ${kind}.`);
    await env.settle();
  }
  const end = env.actions.state();
  const sess = end.session;
  // draft: a new column with a new label and the same author
  assert.equal(sess.drafts.length, 3);
  const col = sess.drafts.find((d) => d.run && d.run.id === newIds.draft);
  assert.equal(col.label, 'C');
  assert.deepEqual(col.author, A.author);
  assert.equal(col.run.rerunOf, ids.draft);
  const A2 = sess.drafts.find((d) => d.id === a.id);
  assert.equal(A2.critiques.length, 2);
  assert.equal(A2.critiques.find((c) => c.id === newIds.critique).rerunOf, ids.critique);
  assert.equal(A2.checks.length, 2);
  const newCheck = A2.checks.find((c) => c.run.id === newIds.check);
  assert.equal(newCheck.checkId, CHECK.id);
  assert.equal(newCheck.run.rerunOf, ids.check);
  assert.equal(sess.compares.length, 2);
  const newCmp = sess.compares.find((c) => c.run.id === newIds.compare);
  assert.deepEqual(newCmp.draftIds, [a.id, b.id]);
  assert.equal(newCmp.blind, true);
  assert.equal(newCmp.run.rerunOf, ids.compare);
  assert.equal(end.prompt.improvements.length, 2);
  assert.equal(end.prompt.improvements.find((r) => r.id === newIds.improvement).rerunOf, ids.improvement);
  for (const [kind, id] of Object.entries(ids)) assert.deepEqual(runIn(end, id), oldRuns[kind], `${kind}: old run unchanged`);
  assertValid(assert, SESSION, await env.workspace.get(sess.id));
  assertValid(assert, PROMPT_REC, await env.workspace.get('prompt'));
});

test('P-actions-12: stop works on a running critique, check, compare and improvement, not only drafts', OPTS, async () => {
  const env = await setup();
  const s = await sessionWithDrafts(env);
  const [a, b] = s.drafts;
  await ok(env, 'improve', ['gemini']);
  const imp = last(env).request.callId;
  await ok(env, 'critique', [a.id], ['gemini']);
  const crit = last(env).request.callId;
  await ok(env, 'check', [a.id], [CHECK.id], ['xai']);
  const chk = last(env).request.callId;
  await ok(env, 'compare', [a.id, b.id], ['openai'], true);
  const cmp = last(env).request.callId;
  for (const id of [crit, chk, cmp, imp]) env.caller.byId(id).sendText('Partial text ');
  await env.settle();
  for (const id of [crit, chk, cmp, imp]) {
    assert.equal(runIn(env.actions.state(), id).status, 'running');
    await act(env, 'stop', id);
    assert.ok(env.caller.stops.includes(id), `caller.stop got ${id}`);
  }
  await env.settle();
  const st = env.actions.state();
  for (const id of [crit, chk, cmp, imp]) {
    const r = runIn(st, id);
    assert.equal(r.status, 'stopped');
    assert.equal(r.text, 'Partial text ');
  }
  assert.equal(st.session.drafts[0].checks[0].parsed, null);
  assert.equal(env.actions.liveCount(), 0);
});

test('P-actions-13: Generate drafts makes a new session and sets it as open; More drafts adds to the open one with new labels', OPTS, async () => {
  const env = await setup();
  await ok(env, 'setPrompt', 'First request.');
  await ok(env, 'draft', ['anthropic', 'openai'], { newSession: true });
  const s1 = env.session();
  assert.ok(s1);
  assert.equal(env.getSettings().studio.openSessionId, s1.id);
  assert.equal(s1.prompt, 'First request.');
  assert.deepEqual(s1.drafts.map((d) => d.label), ['A', 'B']);
  assert.ok(await env.workspace.get(s1.id), 'the new session is saved');
  for (const c of env.caller.calls) c.complete('Text.');
  await env.settle();
  await ok(env, 'setPrompt', 'Changed box text.');
  await ok(env, 'draft', ['gemini'], { newSession: false });
  assert.equal(env.session().id, s1.id);
  assert.deepEqual(env.session().drafts.map((d) => d.label), ['A', 'B', 'C']);
  assert.ok(last(env).request.user.includes('First request.'), 'More drafts uses the session\'s own prompt');
  assert.ok(!last(env).request.user.includes('Changed box text.'));
  last(env).complete('More.');
  await ok(env, 'draft', ['xai'], { newSession: true });
  const s2 = env.session();
  assert.notEqual(s2.id, s1.id);
  assert.equal(env.getSettings().studio.openSessionId, s2.id);
  assert.equal(s2.prompt, 'Changed box text.');
  assert.deepEqual(s2.drafts.map((d) => d.label), ['A']);
  assert.deepEqual(env.actions.state().sessions.map((x) => x.id).sort(), [s1.id, s2.id].sort());
});

test('P-actions-14: usePrompt then undoPrompt restores the exact old prompt text', OPTS, async () => {
  const env = await setup();
  const OLD = '  Old request,  with  odd spacing\nand a second line. ';
  await ok(env, 'setPrompt', OLD);
  await ok(env, 'improve', ['anthropic', 'openai']);
  for (const c of env.caller.calls) c.complete(c.request.provider === 'openai' ? 'Improved two.' : 'Improved one.');
  await env.settle();
  const imps = env.prompt().improvements;
  assert.equal(imps.length, 2);
  const two = imps.find((r) => r.text === 'Improved two.');
  await ok(env, 'usePrompt', two.id);
  assert.equal(env.prompt().text, 'Improved two.');
  assert.equal(env.prompt().previous, OLD);
  await env.settle();
  let saved = await env.workspace.get('prompt');
  assert.equal(saved.text, 'Improved two.');
  assert.equal(saved.previous, OLD);
  await ok(env, 'undoPrompt');
  assert.equal(env.prompt().text, OLD);
  await env.settle();
  saved = await env.workspace.get('prompt');
  assert.equal(saved.text, OLD);
  assertValid(assert, PROMPT_REC, saved);
});

test("P-actions-15: start drafts in session 1, then Generate drafts again (session 2 opens) before session 1's runs finish: session 1 still gets all its final texts, saved", OPTS, async () => {
  const env = await setup();
  await ok(env, 'setPrompt', 'Session one request.');
  await ok(env, 'draft', ['anthropic', 'openai'], { newSession: true });
  const s1 = env.session().id;
  const s1Calls = [...env.caller.calls];
  for (const c of s1Calls) c.sendText('Begun. ');
  await ok(env, 'setPrompt', 'Session two request.');
  await ok(env, 'draft', ['gemini'], { newSession: true });
  const s2 = env.session().id;
  assert.notEqual(s1, s2);
  for (const c of s1Calls) c.sendText(`More from ${c.request.provider}. `);
  await env.settle();
  for (const c of s1Calls) c.complete(`End ${c.request.provider}.`);
  last(env).complete('Session two text.');
  await env.settle();
  const saved1 = await env.workspace.get(s1);
  assertValid(assert, SESSION, saved1);
  for (const c of s1Calls) {
    const d = saved1.drafts.find((x) => x.run.id === c.request.callId);
    assert.equal(d.run.status, 'complete');
    assert.equal(d.text, `Begun. More from ${c.request.provider}. End ${c.request.provider}.`);
  }
  const saved2 = await env.workspace.get(s2);
  assert.equal(saved2.drafts.length, 1);
  assert.equal(saved2.drafts[0].text, 'Session two text.');
  assert.equal(env.session().id, s2);
});

test('P-actions-16: renaming or deleting a session that holds live runs is not undone by later run events', OPTS, async () => {
  const env = await setup();
  await ok(env, 'setPrompt', 'Session one request.');
  await ok(env, 'draft', ['anthropic', 'openai'], { newSession: true });
  const s1 = env.session().id;
  const s1Calls = [...env.caller.calls];
  await ok(env, 'setPrompt', 'Session two request.');
  await ok(env, 'draft', ['gemini', 'xai'], { newSession: true });
  const s2 = env.session().id;
  const s2Calls = env.caller.calls.slice(2);
  await ok(env, 'renameSession', s1, 'Renamed one');
  await ok(env, 'deleteSession', s2);
  for (const c of s2Calls) assert.ok(env.caller.stops.includes(c.request.callId), 'deleting stops its live runs');
  for (const c of s1Calls) c.sendText('Later text. ');
  await env.settle();
  for (const c of s1Calls) c.complete('Done.');
  await env.settle();
  const saved1 = await env.workspace.get(s1);
  assert.equal(saved1.title, 'Renamed one');
  assert.ok(saved1.drafts.every((d) => d.text === 'Later text. Done.'));
  assert.ok(!(await env.workspace.get(s2)), 'deleted session stays deleted');
  const list = env.actions.state().sessions;
  assert.deepEqual(list.map((x) => x.id), [s1]);
  assert.equal(list[0].title, 'Renamed one');
  // rename the open session while it streams
  await ok(env, 'openSession', s1);
  await ok(env, 'draft', ['gemini'], { newSession: false });
  await ok(env, 'renameSession', s1, 'Renamed twice');
  last(env).sendText('x');
  await env.settle();
  last(env).complete('Final.');
  await env.settle();
  assert.equal((await env.workspace.get(s1)).title, 'Renamed twice');
  assert.equal(env.session().title, 'Renamed twice');
});

test('P-actions-17: each input problem in the actions table returns its sentence and starts no calls', OPTS, async () => {
  const env = await setup({ keys: { anthropic: KEYS.anthropic, openai: KEYS.openai, gemini: KEYS.gemini } });
  const expectRefused = async (name, args, sentence) => {
    const before = env.caller.calls.length;
    const r = await act(env, name, ...args);
    assert.deepEqual(r, { ok: false, error: sentence }, `${name}(${JSON.stringify(args)})`);
    assert.equal(env.caller.calls.length, before, `${name} started a call`);
  };
  const NO_SESSION = 'Generate drafts or open a session first.';
  // nothing open yet
  assert.equal(env.session(), null);
  await expectRefused('draft', [['anthropic'], { newSession: false }], NO_SESSION);
  await expectRefused('ownDraft', ['Some text.'], NO_SESSION);
  await expectRefused('critique', [['draftX0001'], ['anthropic']], NO_SESSION);
  await expectRefused('compare', [['draftX0001', 'draftY0001'], ['anthropic'], true], NO_SESSION);
  await expectRefused('check', [['draftX0001'], [CHECK.id], ['anthropic']], NO_SESSION);
  await expectRefused('revise', ['draftX0001', ['runX000001'], 'anthropic'], NO_SESSION);
  // empty prompt
  await ok(env, 'setPrompt', '');
  await expectRefused('draft', [['anthropic'], { newSession: true }], 'Write a scene request first.');
  await expectRefused('improve', [['anthropic']], 'Write a scene request first.');
  // no provider
  await ok(env, 'setPrompt', 'A request.');
  await expectRefused('draft', [[], { newSession: true }], 'Pick at least one model first.');
  await expectRefused('improve', [[]], 'Pick at least one model first.');
  // missing key
  await expectRefused('draft', [['anthropic', 'xai'], { newSession: true }], 'Add a Grok key in Settings first.');
  // with a session open
  const s = await sessionWithDrafts(env, { anthropic: 'Draft A.', openai: 'Draft B.' }, 'A request.');
  const [a, b] = s.drafts;
  await expectRefused('draft', [[], { newSession: false }], 'Pick at least one model first.');
  await expectRefused('ownDraft', [''], 'The draft is empty.');
  await expectRefused('critique', [[], ['anthropic']], 'Pick at least one draft first.');
  await expectRefused('check', [[], [CHECK.id], ['anthropic']], 'Pick at least one draft first.');
  await expectRefused('critique', [[a.id], []], 'Pick at least one model first.');
  await expectRefused('compare', [[a.id], ['anthropic'], true], 'Pick at least two drafts to compare.');
  await expectRefused('compare', [[a.id, b.id], [], true], 'Pick at least one model first.');
  await expectRefused('check', [[a.id], [], ['anthropic']], 'Pick at least one check first.');
  await expectRefused('check', [[a.id], [CHECK.id], []], 'Pick at least one model first.');
  await expectRefused('revise', [a.id, [], 'anthropic'], 'Pick at least one critique or check result to revise from.');
  await expectRefused('critique', [[a.id], ['xai']], 'Add a Grok key in Settings first.');
  // reload while a run is live
  await ok(env, 'critique', [a.id], ['gemini']);
  await expectRefused('reload', [], STOP_FIRST);
  assert.equal(env.actions.liveCount(), 1);
});

test('P-actions-18: a failing save calls onSave({ error }) with the save-failure sentence, and a later successful save calls onSave("saved")', OPTS, async () => {
  const env = await setup();
  await env.settle();
  env.idb.setPutFailure(quotaError('Disk is full'));
  await act(env, 'setPrompt', 'Text that will not save.');
  await env.settle();
  assert.ok(
    env.saves.some((x) => x && typeof x === 'object' && x.error === SAVE_FAIL),
    `onSave got: ${JSON.stringify(env.saves)}`,
  );
  const failedAt = env.saves.length;
  env.idb.setPutFailure(null);
  await act(env, 'setPrompt', 'Text that will save.');
  await env.settle();
  assert.ok(env.saves.length > failedAt);
  assert.equal(env.saves[env.saves.length - 1], 'saved');
  assert.equal((await env.workspace.get('prompt')).text, 'Text that will save.');
});

test('P-actions-19: onChange names the ids of the runs that changed', OPTS, async () => {
  const env = await setup();
  await ok(env, 'setPrompt', 'Write the gift-card scene.');
  await ok(env, 'draft', ['anthropic', 'openai'], { newSession: true });
  await env.settle();
  const [c1, c2] = env.caller.calls;
  env.changes.length = 0;
  c1.sendText('Hello');
  assert.equal(env.changes.length, 0, 'onChange waits for the next frame');
  env.frames.flush();
  assert.ok(env.changes.length >= 1, 'onChange is called after the frame');
  const named = new Set(env.changes.flatMap((ch) => [...(ch.runIds || [])]));
  assert.ok(named.has(c1.request.callId));
  assert.ok(!named.has(c2.request.callId), 'a run that did not change is not named');
  env.changes.length = 0;
  c2.sendText('One');
  c2.sendText('Two');
  c1.complete('');
  env.frames.flush();
  const named2 = new Set(env.changes.flatMap((ch) => [...(ch.runIds || [])]));
  assert.ok(named2.has(c1.request.callId) && named2.has(c2.request.callId));
});

test('P-actions-20: a check run that ends cut off has parsed: null', OPTS, async () => {
  const env = await setup();
  const s = await sessionWithDrafts(env, { anthropic: 'The cat sat on the mat.' });
  await ok(env, 'check', [s.drafts[0].id], [CHECK.id], ['gemini']);
  const warn = "Cut off: this hit the length limit, so it isn't finished. Raise 'max length' in Settings and run again.";
  last(env).sendText(checkReply([{ quote: 'The cat sat on the mat.', issue: 'Plain.', fix: 'Fix.', severity: 'low' }]));
  last(env).finish({ status: 'cut_off', warning: warn, stopReason: 'MAX_TOKENS' });
  await env.settle();
  const cr = env.session().drafts[0].checks[0];
  assert.equal(cr.run.status, 'cut_off');
  assert.equal(cr.parsed, null);
  const saved = await env.workspace.get(s.id);
  assert.equal(saved.drafts[0].checks[0].parsed, null);
  assertValid(assert, SESSION, saved);
});

test('P-actions-21: restore with a live run writes nothing; with none, the restored settings, prompt and sessions are what getSettings() and state() return afterwards', OPTS, async () => {
  const env = await setup();
  await ok(env, 'setPrompt', 'Live request.');
  await ok(env, 'draft', ['anthropic'], { newSession: true });
  await env.settle();
  const r1 = makeSession({ id: 'sessRestore1', title: 'Restored one', prompt: 'Old prompt one.', drafts: [modelDraft({ id: 'draftR0001', label: 'A', run: makeRun({ id: 'runR000001', text: 'Restored draft.' }) })], nextLabelIndex: 1 });
  const r2 = makeSession({ id: 'sessRestore2', title: 'Restored two' });
  const settings = makeSettings({ providers: { anthropic: { model: 'claude-restored-1' } }, studio: { openSessionId: 'sessRestore1', blindCompare: false } });
  const records = [settings, makePrompt({ text: 'Restored prompt.', ownDraft: 'Restored box.' }), r1, r2, makeCanon({ id: 'canonRst01', name: 'Restored canon' }), makeCheck({ id: 'checkRst01', name: 'Restored check' })];
  const before = await env.workspace.all();
  const settingsBefore = structuredClone(env.getSettings());
  assert.deepEqual(await act(env, 'restore', records), { ok: false, error: STOP_FIRST });
  assert.deepEqual(await env.workspace.all(), before);
  assert.deepEqual(env.getSettings(), settingsBefore);
  assert.equal(env.caller.calls.length, 1);

  last(env).complete('Finished.');
  await env.settle();
  assert.equal(env.actions.liveCount(), 0);
  await ok(env, 'restore', records);
  await env.settle();
  assert.deepEqual(env.getSettings(), settings);
  const st = env.actions.state();
  assert.equal(st.prompt.text, 'Restored prompt.');
  assert.equal(st.prompt.ownDraft, 'Restored box.');
  const ids = st.sessions.map((x) => x.id);
  assert.ok(ids.includes('sessRestore1') && ids.includes('sessRestore2'));
  const one = st.sessions.find((x) => x.id === 'sessRestore1');
  assert.equal(one.title, 'Restored one');
  assert.equal(one.drafts, 1);
  assert.equal(st.session.id, 'sessRestore1');
  assert.deepEqual(st.session, r1);
  assert.ok(await env.workspace.get('canonRst01'));
  assert.ok(await env.workspace.get('checkRst01'));
});

test('P-actions-22: every action that starts calls resolves before any of its calls finish', OPTS, async () => {
  const env = await setup();
  const calls = env.caller.calls;
  const startsOpen = async (name, ...args) => {
    const before = calls.length;
    const r = await act(env, name, ...args);
    assert.equal(r.ok, true, `${name}: ${JSON.stringify(r)}`);
    assert.ok(calls.length > before, `${name} started a call`);
    assert.ok(calls.slice(before).every((c) => !c.done), `${name} resolved after a call finished`);
    return calls.slice(before);
  };
  await ok(env, 'setPrompt', 'Write the gift-card scene.');
  for (const c of await startsOpen('improve', ['anthropic', 'openai'])) c.complete('Better.');
  for (const c of await startsOpen('draft', ['anthropic', 'openai'], { newSession: true })) c.complete(`Draft by ${c.request.provider}.`);
  await env.settle();
  const [a, b] = env.session().drafts;
  for (const c of await startsOpen('draft', ['gemini'], { newSession: false })) c.complete('More.');
  const critCalls = await startsOpen('critique', [a.id, b.id], ['gemini', 'xai']);
  assert.equal(critCalls.length, 4, 'one critique per draft per provider');
  for (const c of critCalls) c.complete('Critique.');
  for (const c of await startsOpen('compare', [a.id, b.id], ['anthropic'], true)) c.complete('Compare.');
  const checkCalls = await startsOpen('check', [a.id], [CHECK.id], ['gemini', 'xai']);
  for (const c of checkCalls) c.complete(checkReply([], 'pass', 'Fine.'));
  await env.settle();
  const critId = env.session().drafts.find((d) => d.id === a.id).critiques[0].id;
  for (const c of await startsOpen('revise', a.id, [critId], 'anthropic')) c.complete('Revised.');
  await env.settle();
  for (const c of await startsOpen('rerun', a.run.id)) c.complete('Again.');
  await env.settle();
  assert.equal(env.actions.liveCount(), 0);
});
