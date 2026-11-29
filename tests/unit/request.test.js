import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, buildListRequest } from '../../public/js/providers/request.js';
import { IDS, KEYS, DEFAULT_MODELS } from '../helpers/providers-fixtures.js';
import { headerEntries } from '../helpers/providers-fakes.js';
import { assertValid } from '../helpers/schema.js';

const CANON = 'CANON START\n# Characters\n"Death" — the narrator… {not json}\n\nLine with  two  spaces\nCANON END';
const PROVIDER_EFFORT = { anthropic: 'xhigh', openai: 'minimal', gemini: 'low', xai: 'high' };
const TASK = 'TASK INSTRUCTIONS: write the scene in close third person.';

function req(provider, over = {}) {
  const r = {
    callId: `call-${provider}-0001`,
    provider,
    model: DEFAULT_MODELS[provider],
    key: KEYS[provider],
    system: TASK,
    canon: CANON,
    user: 'Write the gift-card scene.',
    maxTokens: 4000,
    effort: '',
    temperature: null,
    ...over,
  };
  assertValid(assert, 'S2-model-caller.schema.json#/$defs/callRequest', r);
  return r;
}

function headersObject(h) {
  const entries = headerEntries(h);
  const names = entries.map(([k]) => k);
  assert.equal(new Set(names).size, names.length, `duplicate header names: ${names}`);
  return Object.fromEntries(entries);
}

const body = (r) => {
  assert.equal(typeof r.body, 'string', 'body is a string');
  return JSON.parse(r.body);
};

function hasKeyDeep(value, name) {
  if (Array.isArray(value)) return value.some((v) => hasKeyDeep(v, name));
  if (value && typeof value === 'object') return Object.entries(value).some(([k, v]) => k === name || hasKeyDeep(v, name));
  return false;
}

// The system slot, as [canonPart, taskPart] or a single joined string, per S3.
function systemSlot(p, b) {
  if (p === 'anthropic') return b.system;
  if (p === 'openai') return b.instructions;
  if (p === 'gemini') return b.systemInstruction?.parts;
  return b.messages?.find((m) => m.role === 'system')?.content;
}

function generateHeaders(p, key) {
  return {
    anthropic: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' },
    openai: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    gemini: { 'content-type': 'application/json', 'x-goog-api-key': key },
    xai: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
  }[p];
}

function listHeaders(p, key) {
  return {
    anthropic: { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' },
    openai: { authorization: `Bearer ${key}` },
    gemini: { 'x-goog-api-key': key },
    xai: { authorization: `Bearer ${key}` },
  }[p];
}

const URLS = {
  anthropic: 'https://api.anthropic.com/v1/messages',
  openai: 'https://api.openai.com/v1/responses',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-pro-latest:streamGenerateContent?alt=sse',
  xai: 'https://api.x.ai/v1/chat/completions',
};

test('P-request-1: for each provider the URL, method and headers equal the S3 table (snapshot per provider)', () => {
  for (const p of IDS) {
    const r = buildRequest(req(p));
    assert.equal(r.url, URLS[p], `${p} url`);
    assert.equal(r.method, 'POST', `${p} method`);
    assert.deepEqual(headersObject(r.headers), generateHeaders(p, KEYS[p]), `${p} headers`);
    body(r);
  }
});

test('P-request-2: the key appears in exactly one header and nowhere in the URL or body', () => {
  for (const p of IDS) {
    for (const r of [buildRequest(req(p)), buildRequest(req(p, { canon: '', effort: PROVIDER_EFFORT[p], temperature: 0.5 })), buildListRequest(p, KEYS[p])]) {
      const entries = headerEntries(r.headers);
      const withKey = entries.filter(([k, v]) => v.includes(KEYS[p]) || k.includes(KEYS[p]));
      assert.equal(withKey.length, 1, `${p}: key in ${withKey.length} headers`);
      assert.ok(!r.url.includes(KEYS[p]) && !r.url.includes(encodeURIComponent(KEYS[p])), `${p} url`);
      if (r.body !== undefined && r.body !== null) assert.ok(!String(r.body).includes(KEYS[p]), `${p} body`);
    }
  }
});

test('P-request-3: the canon string appears in the body unchanged and before the task instructions, for all four', () => {
  for (const p of IDS) {
    const slot = systemSlot(p, body(buildRequest(req(p))));
    assert.ok(slot !== undefined, `${p} has a system slot`);
    if (p === 'anthropic' || p === 'gemini') {
      assert.ok(Array.isArray(slot) && slot.length === 2, `${p} has two system blocks`);
      assert.equal(slot[0].text, CANON, `${p} canon block`);
      assert.equal(slot[1].text, TASK, `${p} task block`);
    } else {
      assert.equal(typeof slot, 'string');
      assert.ok(slot.startsWith(CANON), `${p} starts with canon`);
      assert.ok(slot.endsWith(TASK), `${p} ends with task`);
      const between = slot.slice(CANON.length, slot.length - TASK.length);
      assert.ok(between.trim() === '' && between.includes('\n\n'), `${p}: canon and task are split by a blank line, got ${JSON.stringify(between)}`);
    }
  }
});

test("P-request-4: Anthropic's canon block has cache_control: {type:'ephemeral'}; the task block does not", () => {
  const sys = body(buildRequest(req('anthropic'))).system;
  assert.deepEqual(sys[0].cache_control, { type: 'ephemeral' });
  assert.equal(sys[1].cache_control, undefined);
});

test('P-request-5: with canon empty, no empty canon block or blank leading lines are sent', () => {
  for (const p of IDS) {
    const slot = systemSlot(p, body(buildRequest(req(p, { canon: '' }))));
    if (Array.isArray(slot)) {
      assert.ok(slot.length >= 1, p);
      for (const block of slot) assert.ok(typeof block.text === 'string' && block.text.trim() !== '', `${p}: empty block ${JSON.stringify(block)}`);
      assert.equal(slot.map((b) => b.text).join(''), TASK, p);
    } else {
      assert.equal(slot, TASK, `${p} system slot`);
    }
    // Both empty: the system slot is left out.
    const b = body(buildRequest(req(p, { canon: '', system: '' })));
    if (p === 'anthropic') assert.ok(!('system' in b), 'anthropic system left out');
    if (p === 'openai') assert.ok(!('instructions' in b), 'openai instructions left out');
    if (p === 'gemini') assert.ok(!('systemInstruction' in b), 'gemini systemInstruction left out');
    if (p === 'xai') assert.ok(!(b.messages || []).some((m) => m.role === 'system'), 'xai system message left out');
  }
});

test('P-request-6: Anthropic never gets temperature; others get it only when it is a number', () => {
  for (const t of [0.7, 0, null]) assert.ok(!hasKeyDeep(body(buildRequest(req('anthropic', { temperature: t }))), 'temperature'), `anthropic ${t}`);
  const where = { openai: (b) => b.temperature, gemini: (b) => b.generationConfig?.temperature, xai: (b) => b.temperature };
  for (const p of ['openai', 'gemini', 'xai']) {
    assert.equal(where[p](body(buildRequest(req(p, { temperature: 0.7 })))), 0.7, `${p} 0.7`);
    assert.equal(where[p](body(buildRequest(req(p, { temperature: 0 })))), 0, `${p} 0`);
    assert.ok(!hasKeyDeep(body(buildRequest(req(p, { temperature: null }))), 'temperature'), `${p} null`);
  }
});

test('P-request-7: effort "" sends no effort field; a set effort goes in the S3 field', () => {
  const field = {
    anthropic: (b) => b.output_config?.effort,
    openai: (b) => b.reasoning?.effort,
    gemini: (b) => b.generationConfig?.thinkingConfig?.thinkingLevel,
    xai: (b) => b.reasoning_effort,
  };
  const name = { anthropic: 'effort', openai: 'effort', gemini: 'thinkingLevel', xai: 'reasoning_effort' };
  for (const p of IDS) {
    const none = body(buildRequest(req(p, { effort: '' })));
    assert.equal(field[p](none), undefined, `${p} default effort`);
    assert.ok(!hasKeyDeep(none, name[p]), `${p} no ${name[p]} anywhere`);
    assert.equal(field[p](body(buildRequest(req(p, { effort: PROVIDER_EFFORT[p] })))), PROVIDER_EFFORT[p], `${p} effort`);
  }
});

test('P-request-8: Gemini model models/gemini-pro-latest gives /v1beta/models/gemini-pro-latest:streamGenerateContent?alt=sse', () => {
  const r = buildRequest(req('gemini', { model: 'models/gemini-pro-latest' }));
  assert.equal(r.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-pro-latest:streamGenerateContent?alt=sse');
  const spaced = buildRequest(req('gemini', { model: 'models/my tuned' }));
  assert.equal(spaced.url, 'https://generativelanguage.googleapis.com/v1beta/models/my%20tuned:streamGenerateContent?alt=sse');
});

test('P-request-9: buildListRequest gives the S3 list URLs and auth headers', () => {
  const urls = {
    anthropic: 'https://api.anthropic.com/v1/models?limit=1000',
    openai: 'https://api.openai.com/v1/models',
    gemini: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
    xai: 'https://api.x.ai/v1/models',
  };
  for (const p of IDS) {
    const r = buildListRequest(p, KEYS[p]);
    assert.equal(r.url, urls[p], `${p} url`);
    assert.equal(r.method, 'GET', `${p} method`);
    assert.deepEqual(headersObject(r.headers), listHeaders(p, KEYS[p]), `${p} headers`);
  }
});

test('P-request-10: each body puts the user text, the length limit (= maxTokens) and the streaming fields exactly where the S3 Requests table says', () => {
  const USER = 'Write the gift-card scene.\n\n"Two hundred," Immanuel said — {not json} \\ end';
  for (const over of [{}, { canon: '' }, { canon: '', system: '' }, { effort: 'low', temperature: 0.3 }]) {
    const at = (p) => body(buildRequest(req(p, { user: USER, maxTokens: 12345, ...(p === 'anthropic' ? { ...over, temperature: null } : over) })));
    const why = (p) => `${p} with ${JSON.stringify(over)}`;

    const a = at('anthropic');
    assert.ok(Array.isArray(a.messages) && a.messages.length >= 1, why('anthropic'));
    assert.equal(a.messages[0].role, 'user', why('anthropic'));
    assert.equal(a.messages[0].content, USER, why('anthropic'));
    assert.equal(a.max_tokens, 12345, why('anthropic'));
    assert.equal(a.stream, true, why('anthropic'));

    const o = at('openai');
    assert.equal(o.input, USER, why('openai'));
    assert.equal(o.max_output_tokens, 12345, why('openai'));
    assert.equal(o.stream, true, why('openai'));
    assert.equal(o.store, false, why('openai'));

    const g = at('gemini');
    assert.ok(Array.isArray(g.contents) && g.contents.length >= 1, why('gemini'));
    assert.equal(g.contents[0].role, 'user', why('gemini'));
    assert.equal(g.contents[0].parts[0].text, USER, why('gemini'));
    assert.equal(g.generationConfig?.maxOutputTokens, 12345, why('gemini'));
    assert.ok(!hasKeyDeep(g, 'stream'), `${why('gemini')}: no stream field in the body (alt=sse is in the URL)`);

    const x = at('xai');
    assert.ok(Array.isArray(x.messages) && x.messages.length >= 1, why('xai'));
    const last = x.messages[x.messages.length - 1];
    assert.equal(last.role, 'user', why('xai'));
    assert.equal(last.content, USER, why('xai'));
    assert.equal(x.max_tokens, 12345, why('xai'));
    assert.equal(x.stream, true, why('xai'));
    assert.deepEqual(x.stream_options, { include_usage: true }, why('xai'));
  }
});
