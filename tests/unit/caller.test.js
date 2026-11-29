import test from 'node:test';
import assert from 'node:assert/strict';
import { createCaller } from '../../public/js/caller.js';
import { PROVIDERS } from '../../public/js/providers/registry.js';
import { IDS, KEYS, DEFAULT_MODELS, HOSTS, AUTH_HEADER, authValue, streamsIndex, errorSamples, sseText } from '../helpers/providers-fixtures.js';
import { createVirtualTime, createFakeFetch, allFetches, track, sse, bytes, httpError, jsonAnswer, reject, hang, controlled, providerOfUrl } from '../helpers/providers-fakes.js';
import { assertValid } from '../helpers/schema.js';

const T = { timeout: 5000 };
const RESULT = 'common.schema.json#/$defs/callResult';
const EVENT = 'S2-model-caller.schema.json#/$defs/callEvent';
const LIST_RESULT = 'S2-model-caller.schema.json#/$defs/listModelsResult';
const TEXT = streamsIndex['anthropic.complete'].text;

let seq = 0;
function req(provider, over = {}) {
  seq++;
  const r = {
    callId: `call-${provider}-${String(seq).padStart(4, '0')}`,
    provider,
    model: DEFAULT_MODELS[provider],
    key: KEYS[provider],
    system: 'Task instructions.',
    canon: 'Canon text.',
    user: 'Write the scene.',
    maxTokens: 2000,
    effort: '',
    temperature: null,
    ...over,
  };
  assertValid(assert, 'S2-model-caller.schema.json#/$defs/callRequest', r);
  return r;
}

function setup(route, { concurrency = 2, ...opts } = {}) {
  const vt = createVirtualTime();
  const ff = createFakeFetch(vt, (rec, n) => route(rec, n, vt));
  const getConcurrency = typeof concurrency === 'function' ? concurrency : () => concurrency;
  const caller = createCaller({ fetch: ff.fetch, sleep: vt.sleep, clock: vt.clock, setTimer: vt.setTimer, clearTimer: vt.clearTimer, getConcurrency, ...opts });
  return { vt, ff, caller };
}

function start(caller, request) {
  const events = [];
  const promise = caller.call(request, (e) => events.push(e));
  const state = track(promise);
  return {
    request,
    events,
    promise,
    state,
    types: () => events.map((e) => e.type),
    text: () => events.filter((e) => e.type === 'text').map((e) => e.text).join(''),
  };
}

const prov = (rec) => providerOfUrl(rec.url, HOSTS);
const marked = (rec, mark) => String(rec.body ?? '').includes(mark);
const fetchesWith = (ff, mark) => ff.calls.filter((c) => marked(c, mark));
const providerFetches = (ff, p) => ff.calls.filter((c) => prov(c) === p);

function checkEvents(c) {
  for (const e of c.events) {
    assertValid(assert, EVENT, e);
    assert.equal(e.callId, c.request.callId);
  }
  const t = c.types();
  assert.equal(t[0], 'queued', `first event: ${t}`);
  assert.equal(t.filter((x) => x === 'done').length, 1, `one done: ${t}`);
  assert.equal(t[t.length - 1], 'done', `last event: ${t}`);
  const done = c.events[c.events.length - 1];
  assertValid(assert, RESULT, done.result);
  return done.result;
}

// The opening events of the Anthropic fixture, up to (not including) the first visible text.
function anthropicPrelude() {
  const text = sseText('anthropic.complete');
  return text.slice(0, text.indexOf('event: content_block_delta\ndata: {"type": "content_block_delta", "index": 1'));
}

test('P-caller-1: events come in the order queued, started, text..., done, and done.result matches the common callResult schema', T, async () => {
  for (const p of IDS) {
    const { vt, caller } = setup((rec, n, vt) => {
      vt.moveClock(1234);
      return sse(`${p}.complete`, { chunkSize: 5 });
    });
    const c = start(caller, req(p));
    const result = await vt.drive(c.promise);
    const t = c.types();
    assert.equal(t[0], 'queued', p);
    assert.equal(t[1], 'started', p);
    assert.equal(t[t.length - 1], 'done', p);
    const middle = t.slice(2, -1);
    assert.ok(middle.length >= 1 && middle.every((x) => x === 'text'), `${p}: ${t}`);
    const doneResult = checkEvents(c);
    assert.deepEqual(doneResult, result, `${p}: done.result is the returned result`);
    assertValid(assert, RESULT, result);
    assert.equal(result.status, 'complete', p);
    assert.equal(result.text, streamsIndex[`${p}.complete`].text, p);
    assert.equal(c.text(), result.text, p);
    assert.deepEqual(result.usage, streamsIndex[`${p}.complete`].usage, p);
    assert.equal(result.ms, 1234, `${p} ms`);
  }
});

test('P-caller-2: with concurrency 2, a third call to the same provider waits until one finishes, while a call to another provider starts at once', T, async () => {
  const holds = [];
  const { vt, ff, caller } = setup((rec) => {
    if (prov(rec) === 'anthropic') {
      const h = controlled();
      holds.push(h);
      return h;
    }
    return sse(`${prov(rec)}.complete`);
  });
  const a1 = start(caller, req('anthropic'));
  const a2 = start(caller, req('anthropic'));
  const a3 = start(caller, req('anthropic'));
  await vt.flush();
  assert.equal(providerFetches(ff, 'anthropic').length, 2);
  assert.ok(a1.types().includes('started') && a2.types().includes('started'));
  assert.deepEqual(a3.types(), ['queued']);

  const o = start(caller, req('openai'));
  await vt.flush();
  assert.equal(providerFetches(ff, 'openai').length, 1);
  assert.ok(o.types().includes('started'));
  assert.ok(o.state.settled, 'the openai call finished while two anthropic calls were open');
  assert.equal(o.state.value.status, 'complete');
  assert.deepEqual(a3.types(), ['queued']);

  holds[0].pushFixture('anthropic.complete');
  holds[0].close();
  await vt.flush();
  assert.ok(a1.state.settled);
  assert.equal(a1.state.value.status, 'complete');
  assert.ok(a3.types().includes('started'), `a3: ${a3.types()}`);
  assert.equal(providerFetches(ff, 'anthropic').length, 3);

  for (const h of holds.slice(1)) {
    h.pushFixture('anthropic.complete');
    h.close();
  }
  const all = await vt.drive(Promise.all([a2.promise, a3.promise]));
  assert.deepEqual(all.map((r) => r.status), ['complete', 'complete']);
});

test('P-caller-3: a call that hangs forever does not delay calls to other providers or later calls to its own provider beyond its slot', T, async () => {
  const { vt, caller } = setup((rec) => {
    if (marked(rec, 'HANG-FETCH')) return hang();
    if (marked(rec, 'HANG-STREAM')) return sse(`${prov(rec)}.broken`, { hangAfter: true });
    return sse(`${prov(rec)}.complete`);
  });
  const stuck = start(caller, req('anthropic', { user: 'HANG-FETCH' }));
  const stuck2 = start(caller, req('xai', { user: 'HANG-STREAM' }));
  await vt.flush();
  const others = [req('anthropic'), req('openai'), req('gemini'), req('xai')].map((r) => start(caller, r));
  await vt.flush();
  for (const c of others) {
    assert.ok(c.state.settled, `${c.request.provider} was not delayed`);
    assert.equal(c.state.value.status, 'complete');
  }
  for (const p of ['anthropic', 'xai']) {
    for (let i = 0; i < 3; i++) {
      const later = start(caller, req(p));
      await vt.flush();
      assert.ok(later.state.settled, `later ${p} call ${i} ran in the free slot`);
      assert.equal(later.state.value.status, 'complete');
    }
  }
  assert.ok(!stuck.state.settled && !stuck2.state.settled);
  caller.stop(stuck.request.callId);
  caller.stop(stuck2.request.callId);
  await vt.advanceBy(1000);
});

test('P-caller-4: a 429 before any text is retried (twice at most), honouring retry-after; a 401 is not retried', T, async () => {
  const rate = errorSamples.anthropic.rate_limit.body;
  const gaps = (ff) => ff.calls.slice(1).map((c, i) => c.at - ff.calls[i].at);
  const retrying = (c) => c.events.filter((e) => e.type === 'retrying');

  // retry-after honoured, success on the third try
  {
    const { vt, ff, caller } = setup((rec, n) => (n <= 2 ? httpError(429, rate, { 'retry-after': '7' }) : sse('anthropic.complete')));
    const c = start(caller, req('anthropic'));
    const result = await vt.drive(c.promise);
    checkEvents(c);
    assert.equal(ff.calls.length, 3);
    assert.deepEqual(gaps(ff), [7000, 7000]);
    assert.equal(result.status, 'complete');
    assert.equal(result.text, TEXT);
    assert.equal(retrying(c).length, 2);
    for (const e of retrying(c)) {
      assert.equal(e.result.kind, 'rate_limit');
      if (e.inSeconds !== undefined) assert.equal(e.inSeconds, 7);
    }
  }
  // no retry-after: 3 s then 10 s, then give up
  {
    const { vt, ff, caller } = setup(() => httpError(429, rate));
    const c = start(caller, req('anthropic'));
    const result = await vt.drive(c.promise);
    checkEvents(c);
    assert.equal(ff.calls.length, 3, 'two retries at most');
    assert.deepEqual(gaps(ff), [3000, 10000]);
    assert.equal(result.status, 'error');
    assert.equal(result.error.kind, 'rate_limit');
    assert.equal(retrying(c).length, 2);
    await vt.advanceBy(120000);
    assert.equal(ff.calls.length, 3);
  }
  // retry-after over 60 s waits 60 s
  {
    const { vt, ff, caller } = setup((rec, n) => (n === 1 ? httpError(429, rate, { 'retry-after': '120' }) : sse('anthropic.complete')));
    const result = await vt.drive(caller.call(req('anthropic'), () => {}));
    assert.equal(result.status, 'complete');
    assert.deepEqual(gaps(ff), [60000]);
  }
  // 401 is not retried
  {
    const bad = errorSamples.anthropic['messages.bad_key'];
    const { vt, ff, caller } = setup(() => httpError(401, bad.body));
    const c = start(caller, req('anthropic'));
    const result = await vt.drive(c.promise);
    checkEvents(c);
    await vt.advanceBy(120000);
    assert.equal(ff.calls.length, 1);
    assert.equal(result.status, 'error');
    assert.equal(result.error.kind, 'bad_key');
    assert.equal(retrying(c).length, 0);
  }
});

test('P-caller-5: an error after text has arrived is not retried; the text so far is kept in the result', T, async () => {
  // A retryable kind (overloaded) arriving mid-stream.
  {
    const { vt, ff, caller } = setup(() => sse('anthropic.midstream_error'));
    const c = start(caller, req('anthropic'));
    const result = await vt.drive(c.promise);
    await vt.advanceBy(120000);
    checkEvents(c);
    assert.equal(ff.calls.length, 1);
    assert.equal(result.status, 'error');
    assert.equal(result.error.kind, 'overloaded');
    assert.equal(result.text, TEXT);
    assert.equal(c.events.filter((e) => e.type === 'retrying').length, 0);
  }
  // The connection drops after some text.
  {
    const holds = [];
    const { vt, ff, caller } = setup(() => {
      const h = controlled();
      holds.push(h);
      return h;
    });
    const c = start(caller, req('anthropic'));
    await vt.flush();
    holds[0].push(anthropicPrelude());
    holds[0].push('event: content_block_delta\ndata: {"type": "content_block_delta", "index": 1, "delta": {"type": "text_delta", "text": "Death leaned"}}\n\n');
    await vt.flush();
    assert.equal(c.text(), 'Death leaned');
    holds[0].fail(new TypeError('network error'));
    const result = await vt.drive(c.promise);
    await vt.advanceBy(120000);
    checkEvents(c);
    assert.equal(ff.calls.length, 1);
    assert.equal(result.status, 'error');
    assert.equal(result.error.kind, 'stream_broken', 'a connection that drops after text is stream_broken');
    assert.equal(result.text, 'Death leaned');
    assert.equal(c.events.filter((e) => e.type === 'retrying').length, 0);
  }
});

test('P-caller-6: stop resolves the call as stopped within 1 s with the text so far; stopping a queued call means fetch is never called for it', T, async () => {
  {
    const { vt, caller } = setup(() => sse('anthropic.broken', { hangAfter: true }));
    const c = start(caller, req('anthropic'));
    await vt.flush();
    assert.equal(c.text(), TEXT);
    assert.ok(!c.state.settled);
    caller.stop(c.request.callId);
    await vt.advanceBy(1000);
    assert.ok(c.state.settled, 'resolved within 1 s');
    assert.equal(c.state.value.status, 'stopped');
    assert.equal(c.state.value.text, TEXT);
    assert.deepEqual(checkEvents(c), c.state.value);
  }
  {
    const { vt, ff, caller } = setup(() => sse('anthropic.broken', { hangAfter: true }), { concurrency: 1 });
    const x = start(caller, req('anthropic'));
    const y = start(caller, req('anthropic', { user: 'QUEUED-CALL' }));
    await vt.flush();
    assert.deepEqual(y.types(), ['queued']);
    caller.stop(y.request.callId);
    await vt.advanceBy(1000);
    assert.ok(y.state.settled, 'the queued call resolved within 1 s');
    assert.equal(y.state.value.status, 'stopped');
    assert.ok(!y.types().includes('started'));
    checkEvents(y);
    caller.stop(x.request.callId);
    await vt.advanceBy(1000);
    assert.ok(x.state.settled);
    assert.equal(x.state.value.status, 'stopped');
    assert.equal(x.state.value.text, TEXT);
    await vt.advanceBy(60000);
    assert.equal(ff.calls.length, 1);
    assert.equal(fetchesWith(ff, 'QUEUED-CALL').length, 0);
  }
});

test('P-caller-7: a thrown error inside one call (bad JSON, fetch rejection) never stops other calls, and the slot is freed', T, async () => {
  const { vt, ff, caller } = setup(
    (rec) => {
      if (marked(rec, 'MARK-NET')) return reject();
      if (marked(rec, 'MARK-GARBAGE')) return bytes('data: {not json\n\ndata: still {{ not json\n\n');
      if (marked(rec, 'MARK-HTML')) return httpError(400, '<html>oops</html>');
      return sse(`${prov(rec)}.complete`);
    },
    { concurrency: (p) => (p === 'anthropic' ? 1 : 2) },
  );
  const net = start(caller, req('anthropic', { user: 'MARK-NET' }));
  const garbage = start(caller, req('anthropic', { user: 'MARK-GARBAGE' }));
  const html = start(caller, req('anthropic', { user: 'MARK-HTML' }));
  const ok = start(caller, req('anthropic', { user: 'MARK-OK' }));
  const other = start(caller, req('openai'));
  await vt.flush();
  assert.ok(other.state.settled, 'the openai call was not held up');
  assert.equal(other.state.value.status, 'complete');
  const results = await vt.drive(Promise.all([net.promise, garbage.promise, html.promise, ok.promise]));
  for (const c of [net, garbage, html, ok]) checkEvents(c);
  assert.equal(results[0].status, 'error');
  assert.equal(results[0].error.kind, 'network');
  assert.equal(fetchesWith(ff, 'MARK-NET').length, 3);
  assert.equal(results[1].status, 'error');
  assert.equal(results[2].status, 'error');
  assert.equal(results[2].error.kind, 'bad_request');
  assert.equal(results[3].status, 'complete', 'the last call got the freed slot');
  assert.equal(results[3].text, TEXT);
});

test('P-caller-11: after text has started, a stream that sends nothing for idleMs ends as error stream_broken with the text so far, and frees its slot; before any text, it is allowed up to firstTextMs', T, async () => {
  const route = (rec) => {
    if (marked(rec, 'MARK-IDLE')) return sse('anthropic.broken', { hangAfter: true });
    if (marked(rec, 'MARK-SILENT')) return bytes(anthropicPrelude(), { hangAfter: true });
    return sse('anthropic.complete');
  };
  for (const [opts, idle, first] of [
    [{}, 180000, 600000],
    [{ idleMs: 5000, firstTextMs: 20000 }, 5000, 20000],
  ]) {
    // after text: idleMs
    {
      const { vt, caller } = setup(route, { concurrency: 1, ...opts });
      const a = start(caller, req('anthropic', { user: 'MARK-IDLE' }));
      const b = start(caller, req('anthropic'));
      await vt.flush();
      const t0 = vt.now;
      assert.equal(a.text(), TEXT);
      assert.deepEqual(b.types(), ['queued']);
      await vt.advanceTo(t0 + idle - 1000);
      assert.ok(!a.state.settled, `still open just before ${idle} ms`);
      await vt.advanceTo(t0 + idle + 1000);
      assert.ok(a.state.settled, `ended after ${idle} ms of silence`);
      const r = a.state.value;
      assertValid(assert, RESULT, r);
      assert.equal(r.status, 'error');
      assert.equal(r.error.kind, 'stream_broken');
      assert.equal(r.error.message, 'The reply from Claude stopped before it was finished.');
      assert.equal(r.text, TEXT);
      const rb = await vt.drive(b.promise);
      assert.equal(rb.status, 'complete', 'the slot was freed');
    }
    // before text: firstTextMs, even past idleMs
    {
      const { vt, caller } = setup(route, { concurrency: 1, ...opts });
      const a = start(caller, req('anthropic', { user: 'MARK-SILENT' }));
      await vt.flush();
      const t0 = vt.now;
      assert.equal(a.text(), '');
      await vt.advanceTo(t0 + idle + 1000);
      assert.ok(!a.state.settled, 'no text yet: idleMs does not apply');
      await vt.advanceTo(t0 + first - 1000);
      assert.ok(!a.state.settled, `still open just before ${first} ms`);
      await vt.advanceTo(t0 + first + 1000);
      assert.ok(a.state.settled, `ended after ${first} ms with no text`);
      assert.equal(a.state.value.status, 'error');
      assert.equal(a.state.value.error.kind, 'stream_broken');
      assert.equal(a.state.value.text, '');
      assertValid(assert, RESULT, a.state.value);
    }
  }
});

test('P-caller-13: the two mid-stream error fixtures end as status error with kinds overloaded (Anthropic) and server (OpenAI), status 0, keeping the text so far', T, async () => {
  for (const [p, name, kind] of [
    ['anthropic', 'anthropic.midstream_error', 'overloaded'],
    ['openai', 'openai.failed', 'server'],
  ]) {
    const { vt, caller } = setup(() => sse(name, { chunkSize: 3 }));
    const c = start(caller, req(p));
    const r = await vt.drive(c.promise);
    checkEvents(c);
    assertValid(assert, RESULT, r);
    assert.equal(r.status, 'error', name);
    assert.equal(r.error.kind, kind, name);
    assert.equal(r.error.status, 0, name);
    assert.equal(r.error.provider, p, name);
    assert.equal(r.text, streamsIndex[name].text, name);
  }
});

test("P-caller-12: an error result's error carries the request's model in its message where the message table uses <model>", T, async () => {
  const cases = [
    ['anthropic', 'claude-imaginary-9', errorSamples.anthropic.no_model, "Claude doesn't have a model called claude-imaginary-9."],
    ['anthropic', 'claude-imaginary-9', errorSamples.anthropic.too_long, 'The canon plus the request is longer than claude-imaginary-9 can take.'],
    ['openai', 'gpt-imaginary', errorSamples.openai.no_model, "OpenAI doesn't have a model called gpt-imaginary."],
    ['openai', 'gpt-imaginary', { status: 403, body: { error: { message: 'Not allowed', type: 'invalid_request_error', param: null, code: null } } }, "OpenAI says this key isn't allowed to use gpt-imaginary."],
    ['gemini', 'gemini-imaginary', errorSamples.gemini.no_model, "Gemini doesn't have a model called gemini-imaginary."],
    ['xai', 'grok-imaginary', errorSamples.xai.no_model, "Grok doesn't have a model called grok-imaginary."],
  ];
  for (const [p, model, sample, message] of cases) {
    const { vt, caller } = setup(() => httpError(sample.status, sample.body));
    const c = start(caller, req(p, { model }));
    const r = await vt.drive(c.promise);
    checkEvents(c);
    assert.equal(r.status, 'error');
    assert.equal(r.error.message, message);
  }
});

test('P-caller-9: listModels returns sorted ids on success and a callError on a 401 fixture', T, async () => {
  const lists = {
    anthropic: { data: [{ id: 'claude-sonnet-5', display_name: 'S' }, { id: 'claude-haiku-5', display_name: 'H' }, { id: 'claude-opus-5-5', display_name: 'O' }], has_more: false },
    openai: { object: 'list', data: [{ id: 'o4-mini' }, { id: 'gpt-6-astra' }, { id: 'dall-e-3' }] },
    gemini: {
      models: [
        { name: 'models/gemini-pro-latest', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
        { name: 'models/gemini-flash-latest', supportedGenerationMethods: ['generateContent'] },
      ],
    },
    xai: { object: 'list', data: [{ id: 'grok-4.7' }, { id: 'grok-3-mini' }] },
  };
  const want = {
    anthropic: ['claude-haiku-5', 'claude-opus-5-5', 'claude-sonnet-5'],
    openai: ['dall-e-3', 'gpt-6-astra', 'o4-mini'],
    gemini: ['gemini-flash-latest', 'gemini-pro-latest'],
    xai: ['grok-3-mini', 'grok-4.7'],
  };
  for (const p of IDS) {
    const { vt, caller } = setup((rec) => jsonAnswer(200, lists[prov(rec)]));
    const r = await vt.drive(caller.listModels({ provider: p, key: KEYS[p] }));
    assertValid(assert, LIST_RESULT, r);
    assert.deepEqual(r, { ok: true, models: want[p] }, p);
  }
  for (const p of IDS) {
    const sample = errorSamples[p]['models.bad_key'];
    const { vt, caller } = setup(() => httpError(sample.status, sample.body, { 'content-type': sample.content_type }));
    const r = await vt.drive(caller.listModels({ provider: p, key: KEYS[p] }));
    assertValid(assert, LIST_RESULT, r);
    assert.equal(r.ok, false, p);
    assert.equal(r.error.kind, 'bad_key', p);
    assert.equal(r.error.provider, p, p);
  }
});

test('P-caller-10: the caller never calls fetch unless call or listModels was called (no calls on create)', T, async () => {
  const { vt, ff, caller } = setup(() => sse('anthropic.complete'));
  assert.equal(typeof caller.call, 'function');
  await vt.flush();
  await vt.advanceBy(3_600_000);
  assert.equal(ff.calls.length, 0);
});

// Kept last: it also checks every fetch made by the tests above.
test("P-caller-8: every fetch goes to the host of the request's own provider, and the key appears only in that provider's auth header (checked over every test call)", T, async () => {
  const lists = { anthropic: { data: [{ id: 'a' }] }, openai: { data: [{ id: 'b' }] }, gemini: { models: [{ name: 'models/c', supportedGenerationMethods: ['generateContent'] }] }, xai: { data: [{ id: 'd' }] } };
  const { vt, caller } = setup((rec) => (rec.method === 'GET' ? jsonAnswer(200, lists[prov(rec)]) : sse(`${prov(rec)}.complete`)));
  for (const p of IDS) {
    const r = await vt.drive(caller.call(req(p), () => {}));
    assert.equal(r.status, 'complete', p);
    const l = await vt.drive(caller.listModels({ provider: p, key: KEYS[p] }));
    assert.equal(l.ok, true, p);
  }
  assert.ok(allFetches.length >= 8);
  for (const rec of allFetches) {
    const where = `${rec.method} ${rec.url}`;
    const found = Object.entries(KEYS).filter(
      ([, k]) => rec.url.includes(k) || String(rec.body ?? '').includes(k) || rec.headers.some(([n, v]) => n.includes(k) || v.includes(k)),
    );
    assert.equal(found.length, 1, `${where}: exactly one key in the request`);
    const [p, key] = found[0];
    assert.equal(new URL(rec.url).origin, new URL(PROVIDERS[p].host).origin, `${where}: goes to ${p}'s host`);
    assert.equal(new URL(rec.url).origin, HOSTS[p], where);
    assert.ok(!rec.url.includes(key) && !rec.url.includes(encodeURIComponent(key)), `${where}: key in URL`);
    assert.ok(!String(rec.body ?? '').includes(key), `${where}: key in body`);
    const withKey = rec.headers.filter(([n, v]) => n.includes(key) || v.includes(key));
    assert.equal(withKey.length, 1, `${where}: key in one header`);
    assert.equal(withKey[0][0].toLowerCase(), AUTH_HEADER[p], where);
    assert.equal(withKey[0][1], authValue(p, key), where);
  }
});
