// Test helper for caller tests: virtual time (clock, sleep, setTimer, clearTimer) and a fake fetch
// that serves fixture streams in chosen chunk sizes, error answers, rejections and hangs, and that
// honours the AbortSignal the way a browser fetch does.
import { sseBytes, chunk, enc } from './providers-fixtures.js';

// Every fetch made in this process, for checks that run over every test call.
export const allFetches = [];

export function createVirtualTime(start = 1_000_000) {
  let now = start;
  let seq = 0;
  const timers = new Map();
  const timerErrors = [];
  // Accepts setTimeout's order (fn, ms) or (ms, fn).
  const setTimer = (a, b) => {
    const fn = typeof a === 'function' ? a : b;
    const ms = typeof a === 'function' ? b : a;
    const id = ++seq;
    timers.set(id, { id, at: now + Math.max(0, Number(ms) || 0), fn });
    return id;
  };
  const clearTimer = (id) => {
    timers.delete(id);
  };
  const sleep = (ms) => new Promise((resolve) => setTimer(resolve, ms));
  const clock = () => now;

  async function flush(rounds = 25) {
    for (let i = 0; i < rounds; i++) await new Promise((r) => setImmediate(r));
  }
  function next() {
    let best = null;
    for (const t of timers.values()) if (!best || t.at < best.at || (t.at === best.at && t.id < best.id)) best = t;
    return best;
  }
  async function fire(t) {
    timers.delete(t.id);
    now = Math.max(now, t.at);
    try {
      t.fn();
    } catch (e) {
      timerErrors.push(e);
    }
    await flush();
  }
  async function advanceTo(target) {
    await flush();
    for (;;) {
      const t = next();
      if (!t || t.at > target) break;
      await fire(t);
    }
    now = Math.max(now, target);
    await flush();
  }
  const advanceBy = (ms) => advanceTo(now + ms);

  // Runs virtual time forward (only when nothing else can happen) until the promise settles.
  async function drive(promise, { limitMs = 2 * 3_600_000 } = {}) {
    const s = track(promise);
    const end = now + limitMs;
    await flush();
    while (!s.settled) {
      const t = next();
      if (!t || t.at > end) break;
      await fire(t);
    }
    if (!s.settled) throw new Error('did not finish (virtual time ran out or nothing was left to wait for)');
    if (s.rejected) throw s.error;
    return s.value;
  }

  return {
    clock,
    sleep,
    setTimer,
    clearTimer,
    flush,
    advanceTo,
    advanceBy,
    drive,
    timerErrors,
    get now() {
      return now;
    },
    moveClock(ms) {
      now += ms;
    },
  };
}

export function track(promise) {
  const s = { settled: false, rejected: false, value: undefined, error: undefined };
  promise.then(
    (v) => {
      s.settled = true;
      s.value = v;
    },
    (e) => {
      s.settled = true;
      s.rejected = true;
      s.error = e;
    },
  );
  return s;
}

const abortError = () => new DOMException('The operation was aborted.', 'AbortError');

export function headerEntries(h) {
  if (!h) return [];
  if (typeof Headers !== 'undefined' && h instanceof Headers) return [...h.entries()];
  if (Array.isArray(h)) return h.map(([k, v]) => [k, String(v)]);
  return Object.entries(h).map(([k, v]) => [k, String(v)]);
}

// ---- response specs a route can return ----
// sse(name, { chunkSize, hangAfter }): a 200 stream of the fixture; with hangAfter it never closes.
export const sse = (name, opts = {}) => ({ kind: 'bytes', bytes: sseBytes(name), status: 200, ...opts });
// bytes(text or Uint8Array, opts): a 200 stream of any bytes.
export const bytes = (b, opts = {}) => ({ kind: 'bytes', bytes: typeof b === 'string' ? enc(b) : b, status: 200, ...opts });
// httpError(status, body (object or string), headers): a failed HTTP answer.
export const httpError = (status, body, headers = {}) => ({
  kind: 'answer',
  status,
  text: typeof body === 'string' ? body : JSON.stringify(body),
  headers,
});
// jsonAnswer(status, body): a whole JSON answer (model lists).
export const jsonAnswer = (status, body, headers = {}) => ({ kind: 'answer', status, text: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
export const reject = () => ({ kind: 'reject' });
export const hang = () => ({ kind: 'hang' });
// controlled(): a 200 stream the test feeds by hand: h.push(bytesOrText), h.close(), h.fail(err).
export function controlled() {
  const h = { kind: 'controlled', status: 200, body: null };
  h.attached = new Promise((r) => (h._attach = r));
  h.push = (b) => h.body.push(typeof b === 'string' ? enc(b) : b);
  h.pushFixture = (name) => h.push(sseBytes(name));
  h.close = () => h.body.close();
  h.fail = (e) => h.body.fail(e);
  return h;
}

function makeBody(signal) {
  let ctrl;
  let done = false;
  const stream = new ReadableStream({
    start(c) {
      ctrl = c;
    },
    cancel() {
      done = true;
    },
  });
  const fail = (e) => {
    if (done) return;
    done = true;
    try {
      ctrl.error(e);
    } catch {}
  };
  if (signal) {
    if (signal.aborted) fail(abortError());
    else signal.addEventListener('abort', () => fail(abortError()), { once: true });
  }
  return {
    stream,
    push(b) {
      if (!done) {
        try {
          ctrl.enqueue(b);
        } catch {}
      }
    },
    close() {
      if (done) return;
      done = true;
      try {
        ctrl.close();
      } catch {}
    },
    fail,
  };
}

function answerObject(status, headers, body, text) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers || {}),
    body,
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

// createFakeFetch(vt, route): route(rec, n) returns a spec (or a promise of one). rec has url, method,
// headers (entries), body, at (virtual time of the call), signal. spec.gate (a promise) delays the answer.
export function createFakeFetch(vt, route) {
  const calls = [];
  async function fetch(url, init = {}) {
    const rec = {
      url: String(url),
      method: init.method || 'GET',
      headers: headerEntries(init.headers),
      body: init.body,
      at: vt.clock(),
      signal: init.signal,
    };
    calls.push(rec);
    allFetches.push(rec);
    const signal = init.signal;
    if (signal?.aborted) throw abortError();
    const spec = await route(rec, calls.length);
    if (spec.gate) {
      await new Promise((resolve, rej) => {
        spec.gate.then(resolve);
        signal?.addEventListener('abort', () => rej(abortError()), { once: true });
      });
    }
    if (signal?.aborted) throw abortError();
    switch (spec.kind) {
      case 'reject':
        throw new TypeError('Failed to fetch');
      case 'hang':
        return new Promise((_, rej) => signal?.addEventListener('abort', () => rej(abortError()), { once: true }));
      case 'answer': {
        const b = makeBody(signal);
        b.push(enc(spec.text));
        b.close();
        return answerObject(spec.status, spec.headers, b.stream, spec.text);
      }
      case 'bytes': {
        const b = makeBody(signal);
        for (const c of chunk(spec.bytes, spec.chunkSize || 7)) b.push(c);
        if (!spec.hangAfter) b.close();
        return answerObject(spec.status, { 'content-type': 'text/event-stream', ...(spec.headers || {}) }, b.stream, new TextDecoder().decode(spec.bytes));
      }
      case 'controlled': {
        const b = makeBody(signal);
        spec.body = b;
        spec._attach(rec);
        return answerObject(200, { 'content-type': 'text/event-stream' }, b.stream, '');
      }
      default:
        throw new Error(`bad spec ${spec.kind}`);
    }
  }
  return { fetch, calls };
}

export function providerOfUrl(url, hosts) {
  const origin = new URL(url).origin;
  return Object.keys(hosts).find((p) => new URL(hosts[p]).origin === origin);
}
