import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../public/js/session.js';
import { assertValid } from '../helpers/schema.js';
import { richSession } from '../helpers/store-records.js';

const SESSION = 'S4-workspace.schema.json#/$defs/session';
const RUN = 'S4-workspace.schema.json#/$defs/run';
const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'contracts', 'fixtures');
const STREAMS = JSON.parse(fs.readFileSync(path.join(FIX, 'streams.json'), 'utf8')).expect;
const T = (m) => `2026-11-29T10:${String(m).padStart(2, '0')}:00.000Z`;
const now0 = () => T(0);

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

// Text pieces of an Anthropic fixture, in order (text_delta only).
function anthropicPieces(name) {
  const raw = fs.readFileSync(path.join(FIX, `${name}.sse`), 'utf8');
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    try {
      const d = JSON.parse(line.slice(5));
      if (d.type === 'content_block_delta' && d.delta && d.delta.type === 'text_delta') out.push(d.delta.text);
    } catch {}
  }
  return out;
}

const ev = {
  queued: (id) => ({ type: 'queued', callId: id }),
  started: (id) => ({ type: 'started', callId: id }),
  text: (id, text) => ({ type: 'text', callId: id, text }),
  retrying: (id, message) => ({
    type: 'retrying',
    callId: id,
    inSeconds: 3,
    result: { kind: 'rate_limit', provider: 'anthropic', status: 429, message, action: "Wait a minute and press Run again, or lower 'calls at once' in Settings.", detail: '', retryable: true },
  }),
  done: (id, result) => ({ type: 'done', callId: id, result }),
};

const CANON_SENT = [{ id: 'canonDoc01', name: 'Book one', chars: 1200 }];

// A session built only with session.js functions: two model drafts, my own draft, a critique, a check and a compare.
function buildSession() {
  let s = S.newSession('Write the gift-card scene.', now0);
  const rA = S.newRun('anthropic', 'claude-opus-5-5', now0, CANON_SENT);
  let r = S.addModelDraft(s, rA);
  s = r.session;
  const a = r.draft;
  r = S.addModelDraft(s, S.newRun('openai', 'gpt-6-astra', now0, []));
  s = r.session;
  const b = r.draft;
  r = S.addOwnDraft(s, 'My own version.');
  s = r.session;
  const me = r.draft;
  const crit = S.newRun('gemini', 'gemini-pro-latest', now0, []);
  s = S.addCritique(s, a.id, crit);
  const chkRun = S.newRun('xai', 'grok-4.7', now0, []);
  s = S.addCheck(s, a.id, { id: 'checkAbc01', kind: 'check', name: 'Flattening', instructions: 'Find flattening.', starter: false, createdAt: T(0), updatedAt: T(0) }, chkRun);
  const cmp = S.newRun('anthropic', 'claude-opus-5-5', now0, []);
  s = S.addCompare(s, [a.id, b.id, me.id], true, cmp);
  return { s, a, b, me, rA, crit, chkRun, cmp };
}

test('P-session-1: labels go A, B, C… and are not reused after a draft is deleted', () => {
  let s = S.newSession('Prompt', now0);
  const labels = [];
  const ids = [];
  for (let i = 0; i < 3; i++) {
    const r = S.addModelDraft(s, S.newRun('anthropic', 'claude-opus-5-5', now0, []));
    s = r.session;
    labels.push(r.draft.label);
    ids.push(r.draft.id);
  }
  assert.deepEqual(labels, ['A', 'B', 'C']);
  assert.deepEqual(s.drafts.map((d) => d.label), ['A', 'B', 'C']);
  assert.equal(s.nextLabelIndex, 3);
  s = S.removeDraft(s, ids[2]);
  const r = S.addOwnDraft(s, 'Mine');
  assert.equal(r.draft.label, 'D');
  s = r.session;
  assert.equal(s.nextLabelIndex, 4);
  s = S.removeDraft(s, ids[0]);
  const r2 = S.addModelDraft(s, S.newRun('openai', 'gpt-6-astra', now0, []));
  assert.equal(r2.draft.label, 'E');
  assert.deepEqual(r2.session.drafts.map((d) => d.label), ['B', 'D', 'E']);
  // labels after Z
  let big = S.newSession('Prompt', now0);
  let last;
  for (let i = 0; i < 28; i++) {
    const x = S.addOwnDraft(big, `Draft ${i}`);
    big = x.session;
    last = x.draft.label;
  }
  assert.equal(last, 'AB');
});

test('P-session-2: every function returns a new object and leaves its input unchanged', () => {
  const { s, a, crit, chkRun, cmp } = buildSession();
  const frozen = deepFreeze(structuredClone(s));
  const snapshot = structuredClone(s);
  const run = deepFreeze(S.newRun('openai', 'gpt-6-astra', now0, []));
  const runSnap = structuredClone(run);
  const check = deepFreeze({ id: 'checkAbc02', kind: 'check', name: 'Voice', instructions: 'Find voice problems.', starter: false, createdAt: T(0), updatedAt: T(0) });
  const checkResultId = frozen.drafts[0].checks[0].id;
  const calls = {
    addModelDraft: () => S.addModelDraft(frozen, run).session,
    addOwnDraft: () => S.addOwnDraft(frozen, 'text').session,
    addRevision: () => S.addRevision(frozen, a.id, [crit.id, checkResultId], run).session,
    removeDraft: () => S.removeDraft(frozen, a.id),
    addCritique: () => S.addCritique(frozen, a.id, run),
    addCheck: () => S.addCheck(frozen, a.id, check, run),
    addCompare: () => S.addCompare(frozen, [frozen.drafts[0].id, frozen.drafts[1].id], false, run),
    updateRun: () => S.updateRun(frozen, a.run.id, ev.text(a.run.id, 'more'), () => T(9)),
    updateRunCritique: () => S.updateRun(frozen, crit.id, ev.started(crit.id), () => T(9)),
    setCheckParsed: () => S.setCheckParsed(frozen, chkRun.id, { ok: true, verdict: 'pass', summary: 'Fine.', findings: [] }, []),
  };
  for (const [name, fn] of Object.entries(calls)) {
    let out;
    assert.doesNotThrow(() => {
      out = fn();
    }, `${name} changed its input`);
    assert.ok(out && typeof out === 'object', `${name} returns an object`);
    assert.notEqual(out, frozen, `${name} returned its input`);
    assert.deepEqual(frozen, snapshot, `${name} changed its input`);
  }
  const r2 = S.applyRunEvent(run, ev.text(run.id, 'hello'));
  assert.notEqual(r2, run);
  assert.equal(r2.text, run.text + 'hello');
  assert.deepEqual(run, runSnap);
  assert.doesNotThrow(() => S.findRun(frozen, cmp.id));
  assert.doesNotThrow(() => S.feedbackFor(frozen, [crit.id]));
  assert.deepEqual(frozen, snapshot);
});

test('P-session-3: addRevision never changes the original draft and sets revisedFrom with the used ids', () => {
  const { s, a, crit } = buildSession();
  const checkResultId = s.drafts[0].checks[0].id;
  const original = structuredClone(s.drafts.find((d) => d.id === a.id));
  const run = S.newRun('anthropic', 'claude-opus-5-5', () => T(5), CANON_SENT);
  const { session, draft } = S.addRevision(s, a.id, [crit.id, checkResultId], run);
  assert.deepEqual(draft.revisedFrom, { draftId: a.id, usedIds: [crit.id, checkResultId] });
  assert.notEqual(draft.id, a.id);
  assert.equal(draft.label, 'D');
  assert.deepEqual(draft.author, { type: 'model', provider: 'anthropic', model: 'claude-opus-5-5' });
  assert.equal(draft.run.id, run.id);
  assert.equal(session.drafts.length, s.drafts.length + 1);
  assert.deepEqual(session.drafts.find((d) => d.id === a.id), original);
  // streaming into the revision leaves the original alone too
  let s2 = session;
  for (const e of [ev.queued(run.id), ev.started(run.id), ev.text(run.id, 'Revised text.')]) s2 = S.updateRun(s2, run.id, e, () => T(6));
  assert.deepEqual(s2.drafts.find((d) => d.id === a.id), original);
  assert.equal(s2.drafts.find((d) => d.id === draft.id).text, 'Revised text.');
  assertValid(assert, SESSION, s2);
});

test("P-session-4: applyRunEvent over a whole fixture's events gives the final run with the full text", () => {
  // complete
  const pieces = anthropicPieces('anthropic.complete');
  const full = STREAMS['anthropic.complete'].text;
  assert.equal(pieces.join(''), full, 'fixture pieces add up to the index text');
  const start = S.newRun('anthropic', 'claude-opus-5-5', now0, CANON_SENT);
  let run = start;
  run = S.applyRunEvent(run, ev.queued(start.id));
  assert.equal(run.status, 'queued');
  run = S.applyRunEvent(run, ev.started(start.id));
  assert.equal(run.status, 'running');
  run = S.applyRunEvent(run, ev.retrying(start.id, 'Claude says too many requests right now.'));
  assert.equal(run.status, 'running');
  assert.equal(run.warning, 'Retrying: Claude says too many requests right now.');
  let soFar = '';
  for (const t of pieces) {
    run = S.applyRunEvent(run, ev.text(start.id, t));
    soFar += t;
    assert.equal(run.text, soFar);
  }
  const result = { status: 'complete', text: full, usage: STREAMS['anthropic.complete'].usage, stopReason: 'end_turn', servedModel: 'claude-opus-5-5', ms: 4210, warning: null };
  run = S.applyRunEvent(run, ev.done(start.id, result));
  assert.equal(run.status, 'complete');
  assert.equal(run.text, full);
  assert.deepEqual(run.usage, result.usage);
  assert.equal(run.stopReason, 'end_turn');
  assert.equal(run.servedModel, 'claude-opus-5-5');
  assert.equal(run.ms, 4210);
  assert.equal(run.warning, null);
  assert.ok(!('error' in run));
  assert.equal(run.id, start.id);
  assert.equal(run.provider, 'anthropic');
  assert.equal(run.model, 'claude-opus-5-5');
  assert.equal(run.startedAt, start.startedAt);
  assert.deepEqual(run.canonSent, CANON_SENT);
  assertValid(assert, RUN, run);

  // cut off: keeps the text and the warning
  const cutPieces = anthropicPieces('anthropic.cut_off');
  let cut = S.newRun('anthropic', 'claude-opus-5-5', now0, []);
  for (const e of [ev.queued(cut.id), ev.started(cut.id), ...cutPieces.map((t) => ev.text(cut.id, t))]) cut = S.applyRunEvent(cut, e);
  const warn = "Cut off: this hit the length limit, so it isn't finished. Raise 'max length' in Settings and run again.";
  cut = S.applyRunEvent(cut, ev.done(cut.id, { status: 'cut_off', text: STREAMS['anthropic.cut_off'].text, usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }, stopReason: 'max_tokens', servedModel: 'claude-opus-5-5', ms: 900, warning: warn }));
  assert.equal(cut.status, 'cut_off');
  assert.equal(cut.text, STREAMS['anthropic.cut_off'].text);
  assert.equal(cut.warning, warn);
  assertValid(assert, RUN, cut);

  // error: the error is copied
  const brokenPieces = anthropicPieces('anthropic.broken');
  let broken = S.newRun('anthropic', 'claude-opus-5-5', now0, []);
  for (const e of [ev.queued(broken.id), ev.started(broken.id), ...brokenPieces.map((t) => ev.text(broken.id, t))]) broken = S.applyRunEvent(broken, e);
  const error = { kind: 'stream_broken', provider: 'anthropic', status: 0, message: 'The reply from Claude stopped before it was finished.', action: 'Press Run again. The text so far is kept below.', detail: '', retryable: false };
  broken = S.applyRunEvent(broken, ev.done(broken.id, { status: 'error', text: STREAMS['anthropic.broken'].text, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, stopReason: null, servedModel: null, ms: 50, warning: null, error }));
  assert.equal(broken.status, 'error');
  assert.equal(broken.text, STREAMS['anthropic.broken'].text);
  assert.deepEqual(broken.error, error);
  assertValid(assert, RUN, broken);
});

test('P-session-5: every session produced matches the S4 session schema', () => {
  const s0 = S.newSession('Write the gift-card scene.', now0);
  assertValid(assert, SESSION, s0);
  assert.equal(s0.kind, 'session');
  assert.equal(s0.prompt, 'Write the gift-card scene.');
  assert.equal(s0.title, 'Write the gift-card scene.');
  assert.equal(s0.createdAt, T(0));
  assert.deepEqual(s0.drafts, []);
  assert.equal(s0.nextLabelIndex, 0);
  const empty = S.newSession('', now0);
  assertValid(assert, SESSION, empty);
  assert.equal(empty.title, 'Untitled session');
  // only one line break falls inside the first 60 characters, so slicing and replacing agree in either order
  const long = 'Line one of a long request\nline two goes on and on and on and on and on\r\nthird line';
  const titled = S.newSession(long, now0);
  assertValid(assert, SESSION, titled);
  assert.equal(titled.title, 'Line one of a long request line two goes on and on and on an');
  assert.equal(titled.title.length, 60);

  const { s, a, b, crit, chkRun, cmp } = buildSession();
  assertValid(assert, SESSION, s);
  let cur = s;
  const step = (x) => {
    cur = x;
    assertValid(assert, SESSION, cur);
  };
  for (const id of [a.run.id, b.run.id, crit.id, chkRun.id, cmp.id]) {
    step(S.updateRun(cur, id, ev.queued(id), () => T(1)));
    step(S.updateRun(cur, id, ev.started(id), () => T(1)));
    step(S.updateRun(cur, id, ev.text(id, 'Some '), () => T(2)));
    step(S.updateRun(cur, id, ev.text(id, 'text.'), () => T(2)));
    step(S.updateRun(cur, id, ev.done(id, { status: 'complete', text: 'Some text.', usage: { input: 5, output: 6, cacheRead: 0, cacheWrite: 0 }, stopReason: 'stop', servedModel: 'm-1', ms: 10, warning: null }), () => T(3)));
  }
  step(S.setCheckParsed(cur, chkRun.id, { ok: true, verdict: 'minor', summary: 'One.', findings: [{ quote: 'Some text.', issue: 'Plain.', fix: 'Fix it.', severity: 'low' }] }, [{ found: true, start: 0, end: 10, exact: true, count: 1 }]));
  const rev = S.addRevision(cur, a.id, [crit.id], S.newRun('anthropic', 'claude-opus-5-5', () => T(4), []));
  step(rev.session);
  step(S.addOwnDraft(cur, 'Another of mine.').session);
  step(S.removeDraft(cur, b.id));
  step(S.setCheckParsed(cur, chkRun.id, { ok: false, error: "The model didn't reply in the findings format, so its findings can't be shown. Its reply is below; press Run again to retry." }, []));
});

test('P-session-6: updateRun reaches runs in all four places, and keeps draft.text equal to its run\'s text after every event', () => {
  const { s, a, crit, chkRun, cmp } = buildSession();
  let cur = s;
  const places = [
    [a.run.id, (x) => x.drafts.find((d) => d.id === a.id).run],
    [crit.id, (x) => x.drafts.find((d) => d.id === a.id).critiques.find((c) => c.id === crit.id)],
    [chkRun.id, (x) => x.drafts.find((d) => d.id === a.id).checks.find((c) => c.run.id === chkRun.id).run],
    [cmp.id, (x) => x.compares.find((c) => c.run.id === cmp.id).run],
  ];
  let minute = 10;
  for (const [id, get] of places) {
    const events = [ev.queued(id), ev.started(id), ev.text(id, 'Alpha '), ev.text(id, 'beta.'), ev.done(id, { status: 'complete', text: 'Alpha beta.', usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }, stopReason: 'end_turn', servedModel: 'x', ms: 7, warning: null })];
    const expect = [
      ['queued', ''],
      ['running', ''],
      ['running', 'Alpha '],
      ['running', 'Alpha beta.'],
      ['complete', 'Alpha beta.'],
    ];
    events.forEach((e, i) => {
      const t = T(minute++);
      cur = S.updateRun(cur, id, e, () => t);
      const r = get(cur);
      assert.equal(r.status, expect[i][0], `${id} after ${e.type}`);
      assert.equal(r.text, expect[i][1], `${id} after ${e.type}`);
      assert.deepEqual(S.findRun(cur, id), r);
      assert.equal(cur.updatedAt, t);
      const draftA = cur.drafts.find((d) => d.id === a.id);
      assert.equal(draftA.text, draftA.run.text, 'draft text follows its run');
    });
  }
  assert.equal(S.findRun(cur, 'noSuchRun01'), null);
});

test('P-session-7: feedbackFor leaves out findings located as not found, and keeps empty-quote findings', () => {
  const s = richSession();
  const critId = s.drafts[0].critiques[0].id;
  const checkResultId = s.drafts[0].checks[0].id;
  const critique = { source: 'Critique by OpenAI (gpt-6-astra)', text: '**Strong** opening.\n\n- Fix the ending.' };
  const check = {
    source: 'Check: Flattening (Gemini)',
    text: 'Quote: The cat sat on the mat.\nProblem: Too plain.\nFix: Add a detail.\n\nQuote: (about something missing)\nProblem: No weather.\nFix: Mention the storm.',
  };
  assert.deepEqual(S.feedbackFor(s, [critId, checkResultId]), [critique, check]);
  assert.deepEqual(S.feedbackFor(s, [checkResultId, critId]), [check, critique]);
  assert.deepEqual(S.feedbackFor(s, [checkResultId]), [check]);
});

test('P-session-8: removeDraft removes the draft and its results; the next draft still gets a new label', () => {
  const s = richSession();
  const a = s.drafts[0];
  const out = S.removeDraft(s, a.id);
  assert.deepEqual(out.drafts.map((d) => d.id), ['draftB0001']);
  assert.equal(S.findRun(out, a.run.id), null);
  assert.equal(S.findRun(out, a.critiques[0].id), null);
  assert.equal(S.findRun(out, a.checks[0].run.id), null);
  assertValid(assert, SESSION, out);
  const r = S.addOwnDraft(out, 'Fresh draft.');
  assert.equal(r.draft.label, 'C');
  assert.equal(r.session.nextLabelIndex, 3);
  const r2 = S.addModelDraft(r.session, S.newRun('xai', 'grok-4.7', now0, []));
  assert.equal(r2.draft.label, 'D');
});
