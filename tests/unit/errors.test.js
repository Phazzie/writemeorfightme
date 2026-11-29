import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyError, streamError, makeError, networkError } from '../../public/js/providers/errors.js';
import { errorSamples, fixtureEventData, IDS, LABELS, COMPANIES, DEFAULT_MODELS, KEYS } from '../helpers/providers-fixtures.js';
import { assertValid } from '../helpers/schema.js';

const CALL_ERROR = 'common.schema.json#/$defs/callError';
const KINDS = ['bad_key', 'no_access', 'no_model', 'rate_limit', 'out_of_credit', 'too_long', 'bad_request', 'server', 'overloaded', 'network', 'stream_broken'];
const RETRYABLE = ['rate_limit', 'server', 'overloaded', 'network'];

// The Messages table of plan/06-files.md, filled in.
function wording(kind, p, { model = '', status = 0 } = {}) {
  const L = LABELS[p];
  const C = COMPANIES[p];
  return {
    bad_key: [`${L} didn't accept the API key.`, `Open Settings, paste the ${L} key again and press Test key.`],
    no_access: [`${L} says this key isn't allowed to use ${model}.`, `Pick another model in Settings, or check the key's permissions on the ${C} site.`],
    no_model: [`${L} doesn't have a model called ${model}.`, 'Open Settings and press Test key to pick from the models your key can use.'],
    rate_limit: [`${L} says too many requests right now.`, "Wait a minute and press Run again, or lower 'calls at once' in Settings."],
    out_of_credit: [`${L} says the account is out of credit or over its quota.`, `Add credit on the ${C} billing page, then press Run again.`],
    too_long: [`The canon plus the request is longer than ${model} can take.`, 'Switch off some canon documents, or pick a model with a longer limit.'],
    overloaded: [`${L} is overloaded right now.`, 'Press Run again in a minute.'],
    server: [`${L} had a problem on its side (error ${status}).`, 'Press Run again. If it keeps happening, try later.'],
    bad_request: [`${L} rejected the request (error ${status}).`, 'Check the model and settings in Settings. The details below say what it objected to.'],
    network: [`Couldn't reach ${L}.`, 'Check your internet connection, then press Run again.'],
    stream_broken: [`The reply from ${L} stopped before it was finished.`, 'Press Run again. The text so far is kept below.'],
  }[kind];
}

const modelFor = (p, name) => (name.includes('no_model') ? 'no-such-model' : name.startsWith('models.') ? '' : DEFAULT_MODELS[p]);

// Rows of the S3 error table that errors.json has no sample for.
const EXTRA = {
  anthropic: [
    [403, { type: 'error', error: { type: 'permission_error', message: 'Your API key does not have permission to use the specified resource.' } }, 'no_access'],
    [500, { type: 'error', error: { type: 'api_error', message: 'Internal server error' } }, 'server'],
    [400, { type: 'error', error: { type: 'invalid_request_error', message: 'max_tokens: Field required' } }, 'bad_request'],
  ],
  openai: [
    [403, { error: { message: 'You are not allowed to sample from this model', type: 'invalid_request_error', param: null, code: null } }, 'no_access'],
    [503, { error: { message: 'The engine is currently overloaded, please try again later', type: 'server_error', param: null, code: null } }, 'overloaded'],
    [500, { error: { message: 'The server had an error while processing your request.', type: 'server_error', param: null, code: null } }, 'server'],
    [400, { error: { message: "Invalid value for 'temperature'.", type: 'invalid_request_error', param: 'temperature', code: 'invalid_value' } }, 'bad_request'],
  ],
  gemini: [
    [403, { error: { code: 403, message: 'Permission denied: Consumer does not have access.', status: 'PERMISSION_DENIED' } }, 'no_access'],
    [429, { error: { code: 429, message: 'You exceeded your current quota, please check your plan and billing details.', status: 'RESOURCE_EXHAUSTED' } }, 'rate_limit'],
    [400, { error: { code: 400, message: 'The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).', status: 'INVALID_ARGUMENT' } }, 'too_long'],
    [500, { error: { code: 500, message: 'An internal error has occurred.', status: 'INTERNAL' } }, 'server'],
    [400, { error: { code: 400, message: 'Invalid JSON payload received.', status: 'INVALID_ARGUMENT' } }, 'bad_request'],
  ],
  xai: [
    [403, { code: 'permission-denied', error: 'This API key is not allowed to use this endpoint.' }, 'no_access'],
    [400, { code: 'invalid-argument', error: "This model's maximum context length is 131072 tokens. However, your request has 200000 tokens." }, 'too_long'],
    [400, { code: 'invalid-argument', error: 'Model grok-imaginary-9 is not available.' }, 'no_model', 'grok-imaginary-9'],
    [400, { code: 'invalid-argument', error: 'Invalid request content.' }, 'bad_request', ''],
    [429, { code: 'resource-exhausted', error: 'Your team has run out of credits.' }, 'out_of_credit'],
    [503, { code: 'unavailable', error: 'Service temporarily unavailable' }, 'overloaded'],
    [502, { code: 'internal', error: 'Bad gateway' }, 'server'],
  ],
};

test('P-errors-1: every sample in errors.json, classified with its own key, gives its expect_kind', () => {
  let n = 0;
  for (const p of IDS) {
    for (const [name, s] of Object.entries(errorSamples[p])) {
      const e = classifyError(p, s.status, JSON.stringify(s.body), { key: s.key, model: modelFor(p, name) });
      assert.equal(e.kind, s.expect_kind, `${p} ${name}`);
      assert.equal(e.provider, p, `${p} ${name} provider`);
      assert.equal(e.status, s.status, `${p} ${name} status`);
      n++;
    }
  }
  assert.equal(n, 28);
  // The S3 rows that have no sample in errors.json, built from the table.
  for (const p of IDS) {
    for (const [status, body, kind, model = DEFAULT_MODELS[p]] of EXTRA[p]) {
      const e = classifyError(p, status, JSON.stringify(body), { key: KEYS[p], model });
      assert.equal(e.kind, kind, `${p} ${status} ${JSON.stringify(body)}`);
    }
  }
});

test('P-errors-7: streamError maps the two mid-stream fixtures to overloaded and server with status 0', () => {
  const a = streamError('anthropic', fixtureEventData('anthropic.midstream_error', ['error']), { key: KEYS.anthropic, model: 'claude-opus-5-5' });
  assert.equal(a.kind, 'overloaded');
  assert.equal(a.status, 0);
  assert.equal(a.provider, 'anthropic');
  const o = streamError('openai', fixtureEventData('openai.failed', ['response.failed']), { key: KEYS.openai, model: 'gpt-6-astra' });
  assert.equal(o.kind, 'server');
  assert.equal(o.status, 0);
  assert.equal(o.provider, 'openai');
  // The rest of the S3 mid-stream table.
  const rows = [
    ['anthropic', { type: 'error', error: { type: 'rate_limit_error', message: 'x' } }, 'rate_limit'],
    ['anthropic', { type: 'error', error: { type: 'api_error', message: 'x' } }, 'server'],
    ['anthropic', { type: 'error', error: { type: 'authentication_error', message: 'x' } }, 'bad_key'],
    ['anthropic', { type: 'error', error: { type: 'permission_error', message: 'x' } }, 'no_access'],
    ['anthropic', { type: 'error', error: { type: 'not_found_error', message: 'x' } }, 'no_model'],
    ['anthropic', { type: 'error', error: { type: 'invalid_request_error', message: 'x' } }, 'bad_request'],
    ['openai', { type: 'response.failed', response: { status: 'failed', error: { code: 'rate_limit_exceeded', message: 'x' } } }, 'rate_limit'],
    ['openai', { type: 'response.failed', response: { status: 'failed', error: { code: 'insufficient_quota', message: 'x' } } }, 'out_of_credit'],
    ['openai', { type: 'response.failed', response: { status: 'failed', error: { code: 'context_length_exceeded', message: 'x' } } }, 'too_long'],
    ['openai', { type: 'response.failed', response: { status: 'failed', error: { code: 'invalid_prompt', message: 'x' } } }, 'bad_request'],
    ['openai', { type: 'error', code: 'server_error', message: 'x' }, 'server'],
    ['openai', { type: 'error', code: 'rate_limit_exceeded', message: 'x' }, 'rate_limit'],
    ['gemini', { error: { code: 503, message: 'x', status: 'UNAVAILABLE' } }, 'overloaded'],
    ['gemini', { error: { code: 429, message: 'x', status: 'RESOURCE_EXHAUSTED' } }, 'rate_limit'],
    ['gemini', { error: { code: 500, message: 'x', status: 'INTERNAL' } }, 'server'],
    ['gemini', { error: { code: 400, message: 'x', status: 'INVALID_ARGUMENT' } }, 'bad_request'],
    ['xai', { code: 'resource-exhausted', error: 'Too many requests: rate limit reached' }, 'rate_limit'],
    ['xai', { code: 'internal', error: 'Something went wrong' }, 'server'],
  ];
  for (const [p, payload, kind] of rows) {
    const e = streamError(p, payload, { key: KEYS[p], model: DEFAULT_MODELS[p] });
    assert.equal(e.kind, kind, `${p} ${JSON.stringify(payload)}`);
    assert.equal(e.status, 0, `${p} ${JSON.stringify(payload)} status`);
  }
});

test('P-errors-8: makeError with an empty key leaves detail exactly as given', () => {
  const detail = 'model: no-such-model (request req_abc) sk-looks-like-a-key';
  for (const p of IDS) {
    assert.equal(makeError(p, 'bad_request', { status: 400, detail, key: '' }).detail, detail, p);
    assert.equal(makeError(p, 'bad_request', { status: 400, detail }).detail, detail, `${p}, key left out`);
  }
});

test('P-errors-9: messages containing <model> show the model passed in', () => {
  const model = 'my-model-7';
  for (const p of IDS) {
    for (const kind of ['no_access', 'no_model', 'too_long']) {
      const e = makeError(p, kind, { status: 400, model });
      assert.equal(e.message, wording(kind, p, { model })[0], `${p} ${kind}`);
      assert.ok(e.message.includes(model));
    }
  }
  // Through classifyError too.
  const s = errorSamples.anthropic.no_model;
  const e = classifyError('anthropic', s.status, JSON.stringify(s.body), { key: s.key, model: 'claude-imaginary-9' });
  assert.equal(e.message, "Claude doesn't have a model called claude-imaginary-9.");
});

test('P-errors-2: a body that is not JSON still gives a callError, with the raw text (trimmed) as detail', () => {
  for (const p of IDS) {
    const e = classifyError(p, 502, '  <html><body>Bad gateway</body></html>\n\n', { key: KEYS[p], model: DEFAULT_MODELS[p] });
    assert.equal(e.detail, '<html><body>Bad gateway</body></html>', p);
    assert.equal(e.kind, 'server', p);
    assertValid(assert, CALL_ERROR, e);
    const b = classifyError(p, 418, 'not json {', { key: KEYS[p], model: DEFAULT_MODELS[p] });
    assert.equal(b.detail, 'not json {', p);
    assert.equal(b.kind, 'bad_request', p);
    assertValid(assert, CALL_ERROR, b);
  }
});

test('P-errors-3: if the body contains the key, detail does not', () => {
  const bodies = {
    anthropic: (k) => ({ type: 'error', error: { type: 'authentication_error', message: `invalid x-api-key ${k} (${k})` } }),
    openai: (k) => ({ error: { message: `Incorrect API key provided: ${k}. Again: ${k}`, type: 'invalid_request_error', code: 'invalid_api_key', param: null } }),
    gemini: (k) => ({ error: { code: 400, message: `API key not valid: ${k}, ${k}`, status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } }),
    xai: (k) => ({ code: 'invalid-argument', error: `Incorrect API key provided: ${k} / ${k}` }),
  };
  for (const p of IDS) {
    const key = KEYS[p];
    for (const [status, text] of [
      [401, JSON.stringify(bodies[p](key))],
      [500, `upstream said ${key} twice ${key}`],
    ]) {
      const e = classifyError(p, status, text, { key, model: DEFAULT_MODELS[p] });
      assert.ok(!e.detail.includes(key), `${p} ${status} detail: ${e.detail}`);
      assert.ok(e.detail.includes('[key removed]'), `${p} ${status} detail: ${e.detail}`);
      assert.ok(!e.message.includes(key) && !e.action.includes(key), `${p} ${status}`);
    }
    const m = makeError(p, 'server', { status: 500, detail: `oops ${key}`, key });
    assert.equal(m.detail, 'oops [key removed]');
    const payload = {
      anthropic: { type: 'error', error: { type: 'api_error', message: `boom ${key}` } },
      openai: { type: 'response.failed', response: { status: 'failed', error: { code: 'server_error', message: `boom ${key}` } } },
      gemini: { error: { code: 500, message: `boom ${key}`, status: 'INTERNAL' } },
      xai: { code: 'internal', error: `boom ${key}` },
    }[p];
    const s = streamError(p, payload, { key, model: DEFAULT_MODELS[p] });
    assert.ok(!JSON.stringify(s).includes(key), `${p} streamError`);
  }
});

test('P-errors-4: message and action are never empty and name the provider by its label', () => {
  for (const p of IDS) {
    for (const kind of KINDS) {
      const e = makeError(p, kind, { status: 503, model: 'model-x' });
      assert.equal(e.kind, kind);
      assert.ok(e.message.length > 0 && e.action.length > 0, `${p} ${kind}`);
      const [message, action] = wording(kind, p, { model: 'model-x', status: 503 });
      assert.equal(e.message, message, `${p} ${kind} message`);
      assert.equal(e.action, action, `${p} ${kind} action`);
      // The Messages table has no label in the too_long row (see report).
      if (kind !== 'too_long') assert.ok(`${e.message} ${e.action}`.includes(LABELS[p]), `${p} ${kind} names ${LABELS[p]}`);
    }
    const n = networkError(p, new TypeError('Failed to fetch'), { model: DEFAULT_MODELS[p] });
    assert.equal(n.message, wording('network', p)[0]);
    assert.equal(n.action, wording('network', p)[1]);
    for (const [name, s] of Object.entries(errorSamples[p])) {
      const e = classifyError(p, s.status, JSON.stringify(s.body), { key: s.key, model: modelFor(p, name) });
      assert.ok(e.message.length > 0 && e.action.length > 0, `${p} ${name}`);
      assert.deepEqual([e.message, e.action], wording(e.kind, p, { model: modelFor(p, name), status: s.status }), `${p} ${name} wording`);
    }
  }
});

test('P-errors-5: retryable is true exactly for rate_limit, server, overloaded, network', () => {
  for (const p of IDS) {
    for (const kind of KINDS) {
      const e = makeError(p, kind, { status: 500, model: 'm' });
      assert.equal(e.retryable === true, RETRYABLE.includes(kind), `${p} ${kind}`);
    }
    const n = networkError(p, new TypeError('Failed to fetch'), { model: 'm' });
    assert.equal(n.kind, 'network');
    assert.equal(n.status, 0);
    assert.equal(n.retryable, true);
    for (const [name, s] of Object.entries(errorSamples[p])) {
      const e = classifyError(p, s.status, JSON.stringify(s.body), { key: s.key, model: modelFor(p, name) });
      assert.equal(e.retryable === true, RETRYABLE.includes(e.kind), `${p} ${name}`);
    }
  }
});

test('P-errors-6: the result matches the common callError schema', () => {
  for (const p of IDS) {
    for (const [name, s] of Object.entries(errorSamples[p])) {
      assertValid(assert, CALL_ERROR, classifyError(p, s.status, JSON.stringify(s.body), { key: s.key, model: modelFor(p, name) }));
    }
    for (const kind of KINDS) assertValid(assert, CALL_ERROR, makeError(p, kind, { status: 0, model: 'm' }));
    assertValid(assert, CALL_ERROR, networkError(p, new TypeError('Failed to fetch'), { model: 'm' }));
    // A very long provider message is trimmed to fit.
    const x = 'x'.repeat(2000);
    const longBody = {
      anthropic: { type: 'error', error: { type: 'invalid_request_error', message: x } },
      openai: { error: { message: x, type: 'invalid_request_error', param: null, code: null } },
      gemini: { error: { code: 400, message: x, status: 'INVALID_ARGUMENT' } },
      xai: { code: 'invalid-argument', error: x },
    }[p];
    const long = classifyError(p, 400, JSON.stringify(longBody), { key: KEYS[p], model: 'm' });
    assert.ok(long.detail.length <= 600 && long.detail.length > 0, `${p} long detail`);
    assertValid(assert, CALL_ERROR, long);
    assertValid(assert, CALL_ERROR, classifyError(p, 500, '', { key: KEYS[p], model: 'm' }));
  }
  assertValid(assert, CALL_ERROR, streamError('anthropic', fixtureEventData('anthropic.midstream_error', ['error']), { key: KEYS.anthropic, model: 'm' }));
  assertValid(assert, CALL_ERROR, streamError('openai', fixtureEventData('openai.failed', ['response.failed']), { key: KEYS.openai, model: 'm' }));
});
