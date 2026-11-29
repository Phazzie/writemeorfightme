// Test helpers for actions.js: a fake S2 caller, a fake key store, fake timers and frames,
// and makeEnv() that wires them with the real workspace module over the fake IndexedDB.
import { createFakeIndexedDB } from './fake-idb.js';
import { openWorkspace } from '../../public/js/store/workspace.js';
import { createActions } from '../../public/js/actions.js';
import { makeSettings, makePrompt } from './store-records.js';

export const KEYS = {
  anthropic: 'sk-ant-TESTKEY-anthropic-0001',
  openai: 'sk-TESTKEY-openai-0002',
  gemini: 'AIzaTESTKEY-gemini-0003',
  xai: 'xai-TESTKEY-xai-0004',
};

const ZERO_USAGE = { input: 100, output: 50, cacheRead: 0, cacheWrite: 0 };

// A fake caller that follows S2: call(request, onEvent) emits queued (at once), started (a moment later),
// then text events and one done only when the test says so. It never finishes a call by itself.
export function createFakeCaller() {
  const calls = [];
  const stops = [];
  const log = { stopAll: 0, listModels: 0 };
  const caller = {
    calls,
    stops,
    log,
    byId(callId) {
      return calls.find((c) => c.request.callId === callId);
    },
    open() {
      return calls.filter((c) => !c.done);
    },
    call(request, onEvent) {
      let resolve;
      const promise = new Promise((r) => (resolve = r));
      const c = {
        request: structuredClone(request),
        onEvent,
        text: '',
        done: false,
        started: false,
        result: null,
        promise,
        sendText(t) {
          if (c.done) throw new Error('fake caller: text after done');
          c.text += t;
          onEvent({ type: 'text', callId: request.callId, text: t });
        },
        finish(partial = {}) {
          if (c.done) return c.result;
          c.done = true;
          const result = {
            status: 'complete',
            text: c.text,
            usage: { ...ZERO_USAGE },
            stopReason: 'end_turn',
            servedModel: request.model,
            ms: 1500,
            warning: null,
            ...partial,
          };
          if (partial.text !== undefined) c.text = partial.text;
          c.result = result;
          onEvent({ type: 'done', callId: request.callId, result });
          resolve(result);
          return result;
        },
        // Sends the text (if any) and finishes as complete.
        complete(text = '', partial = {}) {
          if (text) c.sendText(text);
          return c.finish(partial);
        },
      };
      calls.push(c);
      onEvent({ type: 'queued', callId: request.callId });
      Promise.resolve().then(() => {
        if (c.done) return;
        c.started = true;
        onEvent({ type: 'started', callId: request.callId });
      });
      return promise;
    },
    stop(callId) {
      stops.push(callId);
      const c = calls.find((x) => x.request.callId === callId);
      if (c && !c.done) c.finish({ status: 'stopped', warning: null, stopReason: null });
    },
    stopAll() {
      log.stopAll++;
      for (const c of calls) if (!c.done) caller.stop(c.request.callId);
    },
    listModels() {
      log.listModels++;
      return Promise.resolve({ ok: true, models: [] });
    },
    running() {
      return calls.filter((c) => !c.done).length;
    },
  };
  return caller;
}

export function createFakeKeys(initial = KEYS) {
  const k = { ...initial };
  return {
    get: (p) => k[p],
    getAll: () => ({ ...k }),
    set(p, v) {
      const t = String(v ?? '').trim();
      if (t) k[p] = t;
      else delete k[p];
    },
    clear(p) {
      delete k[p];
    },
    remember: () => true,
    setRemember() {},
  };
}

// Fake clock and timers. clock() returns ms; now() returns an ISO time that moves with the clock.
export function createFakeTimers(start = Date.UTC(2026, 10, 29, 10, 0, 0)) {
  let t = start;
  let seq = 0;
  const timers = new Map();
  const api = {
    clock: () => t,
    now: () => new Date(t).toISOString(),
    setTimer(fn, ms) {
      const id = ++seq;
      timers.set(id, { fn, at: t + Math.max(0, Number(ms) || 0), id });
      return id;
    },
    clearTimer(id) {
      timers.delete(id);
    },
    pending: () => timers.size,
    advance(ms) {
      const target = t + ms;
      for (;;) {
        let next = null;
        for (const x of timers.values()) if (x.at <= target && (!next || x.at < next.at || (x.at === next.at && x.id < next.id))) next = x;
        if (!next) break;
        timers.delete(next.id);
        t = Math.max(t, next.at);
        next.fn();
      }
      t = target;
    },
  };
  return api;
}

export function createFakeFrames() {
  const queue = [];
  return {
    frame(fn) {
      queue.push(fn);
      return queue.length;
    },
    pending: () => queue.length,
    flush() {
      for (let i = 0; i < 100 && queue.length; i++) {
        const batch = queue.splice(0, queue.length);
        for (const fn of batch) fn();
      }
    },
  };
}

const tick = () => new Promise((r) => setImmediate(r));

export async function makeEnv({ records = [], keys = KEYS, settings = makeSettings(), prompt = makePrompt(), idb } = {}) {
  const fakeIdb = idb || createFakeIndexedDB();
  const workspace = await openWorkspace(fakeIdb);
  await workspace.put(settings);
  await workspace.put(prompt);
  for (const r of records) await workspace.put(r);
  let current = structuredClone(settings);
  const settingsLog = [];
  const getSettings = () => current;
  const updateSettings = (fn) => {
    const copy = structuredClone(current);
    const out = fn(copy);
    current = out === undefined ? copy : out;
    settingsLog.push(structuredClone(current));
    return current;
  };
  const caller = createFakeCaller();
  const keyStore = createFakeKeys(keys);
  const timers = createFakeTimers();
  const frames = createFakeFrames();
  const changes = [];
  const saves = [];
  const actions = createActions({
    caller,
    keys: keyStore,
    workspace,
    getSettings,
    updateSettings,
    now: timers.now,
    clock: timers.clock,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    frame: frames.frame,
    onChange: (c) => changes.push(c),
    onSave: (s) => saves.push(s),
  });
  const env = {
    idb: fakeIdb,
    workspace,
    caller,
    keys: keyStore,
    timers,
    frames,
    changes,
    saves,
    settingsLog,
    actions,
    getSettings,
    updateSettings,
    // Let saves, frames and timers run: 50 rounds of (macrotask, frames, +20 ms) = 1 s of fake time.
    async settle(rounds = 50) {
      for (let i = 0; i < rounds; i++) {
        await tick();
        frames.flush();
        timers.advance(20);
      }
      await tick();
    },
    session: () => actions.state().session,
    prompt: () => actions.state().prompt,
  };
  return env;
}

// Resolves with the action's result, or rejects if it takes longer than `ms` of real time
// (so an action that waits for its calls to finish fails instead of hanging).
export function within(promise, ms = 1500, what = 'action') {
  let timer;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((_, rej) => {
      timer = setTimeout(() => rej(new Error(`${what} did not resolve within ${ms} ms`)), ms);
    }),
  ]);
}

export function checkReply(findings, verdict = 'minor', summary = 'Some problems.') {
  return JSON.stringify({ verdict, summary, findings });
}
