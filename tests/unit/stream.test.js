import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, readEvent, finish } from '../../public/js/providers/stream.js';
import { streamsIndex, sseText, parseSSEText, LABELS } from '../helpers/providers-fixtures.js';

const providerOf = (name) => name.split('.')[0];
const MIDSTREAM = ['anthropic.midstream_error', 'openai.failed'];

function run(name) {
  const provider = providerOf(name);
  const state = newState();
  const texts = [];
  let error = null;
  let errorEvent = null;
  for (const ev of parseSSEText(sseText(name))) {
    const r = readEvent(provider, ev, state) || {};
    if (typeof r.text === 'string' && r.text !== '') texts.push(r.text);
    if (r.error) {
      error = r.error;
      errorEvent = ev;
      break;
    }
  }
  return { provider, state, texts, text: texts.join(''), error, errorEvent };
}

const CUT_OFF = "Cut off: this hit the length limit, so it isn't finished. Raise 'max length' in Settings and run again.";
const blocked = (p, reason) => `${LABELS[p]} stopped early for a safety or policy reason (${reason}). Rephrase the request, or try another model.`;
const unusual = (p, reason) => `${LABELS[p]} stopped for an unusual reason (${reason}), so this may not be finished. Run again, or try another model.`;

test('P-stream-1: every fixture in streams.json gives the indexed text and status (broken -> stream_broken, mid-stream errors -> { error })', () => {
  const names = Object.keys(streamsIndex);
  assert.equal(names.length, 21);
  for (const name of names) {
    const want = streamsIndex[name];
    const r = run(name);
    assert.equal(r.text, want.text, `${name} text`);
    if (MIDSTREAM.includes(name)) {
      assert.ok(r.error, `${name} gives { error }`);
      assert.deepEqual(r.error, JSON.parse(r.errorEvent.data), `${name} error is the event's own JSON`);
      continue;
    }
    assert.equal(r.error, null, `${name} has no in-stream error`);
    const f = finish(r.provider, r.state);
    if (want.status === 'error') {
      assert.equal(f.status, 'error', `${name} status`);
      assert.equal(f.errorKind, 'stream_broken', `${name} errorKind`);
    } else {
      assert.equal(f.status, want.status, `${name} status`);
    }
  }
});

test('P-stream-2: "SECRET THINKING" never appears in any text from any fixture', () => {
  for (const name of Object.keys(streamsIndex)) {
    const r = run(name);
    assert.ok(r.texts.length > 0 || streamsIndex[name].text === '', `${name} produced text`);
    for (const t of r.texts) assert.ok(!t.includes('SECRET THINKING'), `${name}: ${t}`);
    assert.ok(!r.text.includes('SECRET'), name);
  }
});

test('P-stream-3: usage for each *.complete fixture equals streams.json', () => {
  for (const name of ['anthropic.complete', 'openai.complete', 'gemini.complete', 'xai.complete']) {
    const r = run(name);
    const f = finish(r.provider, r.state);
    assert.deepEqual(f.usage, streamsIndex[name].usage, name);
  }
});

test('P-stream-4: every cut_off and blocked outcome has a non-empty warning; complete has warning: null', () => {
  const exact = {
    'anthropic.cut_off': CUT_OFF,
    'openai.cut_off': CUT_OFF,
    'gemini.cut_off': CUT_OFF,
    'xai.cut_off': CUT_OFF,
    'anthropic.refusal': blocked('anthropic', 'refusal'),
    'openai.content_filter': blocked('openai', 'content_filter'),
    'gemini.safety': blocked('gemini', 'SAFETY'),
    'gemini.prompt_blocked': blocked('gemini', 'PROHIBITED_CONTENT'),
    'xai.content_filter': blocked('xai', 'content_filter'),
    'gemini.other': unusual('gemini', 'OTHER'),
  };
  let seen = 0;
  for (const [name, want] of Object.entries(streamsIndex)) {
    if (want.status === 'error') continue;
    const r = run(name);
    const f = finish(r.provider, r.state);
    if (want.status === 'complete') {
      assert.equal(f.warning, null, `${name} warning`);
    } else {
      assert.equal(typeof f.warning, 'string', `${name} warning`);
      assert.ok(f.warning.length > 0, `${name} warning`);
      if (exact[name]) assert.equal(f.warning, exact[name], `${name} warning wording`);
      else {
        // openai.refusal: the reason in brackets is not named by the plan.
        assert.ok(f.warning.startsWith('OpenAI stopped early for a safety or policy reason ('), `${name}: ${f.warning}`);
        assert.ok(f.warning.endsWith('). Rephrase the request, or try another model.'), `${name}: ${f.warning}`);
      }
    }
    seen++;
  }
  assert.equal(seen, 15);
});

test('P-stream-5: OpenAI refusal text counts as blocked, and the refusal text is kept as the text', () => {
  const r = run('openai.refusal');
  assert.equal(r.text, 'I can’t help with that.');
  const f = finish('openai', r.state);
  assert.equal(f.status, 'blocked');
});

test('P-stream-6: Gemini promptFeedback.blockReason with no candidates gives blocked with a warning naming the reason', () => {
  const r = run('gemini.prompt_blocked');
  const f = finish('gemini', r.state);
  assert.equal(f.status, 'blocked');
  assert.equal(typeof f.warning, 'string');
  assert.ok(f.warning.includes('PROHIBITED_CONTENT'), f.warning);
  assert.equal(r.text, '');
});
