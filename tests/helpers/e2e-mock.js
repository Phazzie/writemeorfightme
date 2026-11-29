// E2E helper: stands in for the four providers.
// Every request the page sends to a provider host is caught with Playwright routing and answered
// from contracts/fixtures (streams and error bodies) or from replies built in the same stream format.
// With openssl available, replies really stream: the route is continued to a local HTTPS server that
// writes the SSE bytes in small chunks with delays. Without it, replies are fulfilled whole.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'contracts', 'fixtures');
export const ERRORS = JSON.parse(fs.readFileSync(path.join(FIX, 'errors.json'), 'utf8'));
export const STREAMS = JSON.parse(fs.readFileSync(path.join(FIX, 'streams.json'), 'utf8')).expect;
export const fixture = (name) => fs.readFileSync(path.join(FIX, `${name}.sse`), 'utf8');

export const HOSTS = {
  anthropic: 'api.anthropic.com',
  openai: 'api.openai.com',
  gemini: 'generativelanguage.googleapis.com',
  xai: 'api.x.ai',
};
export const PROVIDER_OF_HOST = Object.fromEntries(Object.entries(HOSTS).map(([p, h]) => [h, p]));

// The four text pieces every *.complete fixture streams (see contracts/fixtures/*.complete.sse).
const PIECES = ['Death leaned on the rail', 'ing and counted the cards twice. ', '“Two hundred,” Immanuel said — ', 'and that was that…'];
export const FIXTURE_TEXT = PIECES.join('');

// Model lists shaped per S3 "Model lists".
export const MODEL_LISTS = {
  anthropic: { data: [{ id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' }, { id: 'claude-sonnet-5', display_name: 'Claude Sonnet 5' }, { id: 'claude-haiku-5', display_name: 'Claude Haiku 5' }], has_more: false },
  openai: { data: [{ id: 'gpt-6-astra' }, { id: 'gpt-6-mini' }, { id: 'o9' }, { id: 'gpt-6-nano' }] },
  gemini: { models: [
    { name: 'models/gemini-pro-latest', supportedGenerationMethods: ['generateContent', 'countTokens'] },
    { name: 'models/gemini-flash-latest', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-9', supportedGenerationMethods: ['embedContent'] },
  ] },
  xai: { data: [{ id: 'grok-4.7' }, { id: 'grok-4.7-mini' }] },
};
export const MODEL_COUNTS = { anthropic: 3, openai: 4, gemini: 2, xai: 2 };

// Task markers: distinctive words from each instruction text in plan/06c-wording.md.
const TASK_MARKERS = [
  ['improve', 'You improve scene-drafting prompts for a novelist.'],
  ['compare', 'You are a demanding fiction editor comparing several drafts'],
  ['critique', 'You are a demanding, specific fiction editor.'],
  ['check', 'You are running one focused editorial check on a piece of fiction.'],
  ['revise', 'You are revising a scene for a novel.'],
  ['draft', 'You are drafting a scene for a novel, as finished prose.'],
];

export const HOSTILE = '<script>window.__pwned=1</script><img src=x onerror="window.__pwned=2"> [click me](javascript:window.__pwned=3) <b onclick="x()">raw</b>';
export const CRITIQUE_TEXT = [
  '## Canon fidelity',
  '',
  '**Keep the railing.** The count is *exactly* right and `two hundred` matches the canon.',
  '',
  '- First problem: the ellipsis.',
  '- Second problem: the dash.',
  '',
  '> counted the cards twice',
  '',
  '---',
  '',
  `Hostile part: ${HOSTILE}`,
].join('\n');
export const COMPARE_TEXT = '## Ranking\n\n1. **Draft A** is strongest.\n2. Draft B is next.\n\nCombine the railing from Draft A with the count from Draft B.';
export const improveText = (p) => `Improved by ${p}: Write the railing scene in which Death counts exactly two hundred cards.`;
export const reviseText = (p) => `Revised by ${p}: Death leaned on the railing and counted the cards once.\n---\nChanged: one count.`;
export const NOT_FOUND_QUOTE = 'the blue door swung open slowly';

// Strings anywhere in a parsed JSON value, except under the given keys.
export function strings(v, skipKeys = [], out = []) {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, skipKeys, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!skipKeys.includes(k)) strings(x, skipKeys, out);
  return out;
}

export function checkReply(draftText) {
  const words = (draftText || '').trim().split(/\s+/).slice(0, 4).join(' ');
  return JSON.stringify({
    verdict: 'minor',
    summary: 'Two small problems and one gap.',
    findings: [
      { quote: words, issue: 'The opening is unclear.', fix: 'Say who is there.', severity: 'high' },
      { quote: NOT_FOUND_QUOTE, issue: 'This line is not in the draft.', fix: 'Remove it.', severity: 'medium' },
      { quote: '', issue: 'The price is never mentioned.', fix: 'Add the price.', severity: 'low' },
    ],
  });
}

// Builds a stream in the provider's own format by putting `text` where the complete fixture's text pieces are.
export function streamWithText(provider, text) {
  const chars = Array.from(text);
  const n = PIECES.length;
  const size = Math.ceil(chars.length / n) || 1;
  const parts = Array.from({ length: n }, (_, i) => chars.slice(i * size, (i + 1) * size).join(''));
  const swap = (v) => {
    if (typeof v === 'string') {
      const i = PIECES.indexOf(v);
      return i >= 0 ? parts[i] : v;
    }
    if (Array.isArray(v)) return v.map(swap);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
    return v;
  };
  return fixture(`${provider}.complete`).split('\n').map((line) => {
    if (!line.startsWith('data: ') || line === 'data: [DONE]') return line;
    try {
      return `data: ${JSON.stringify(swap(JSON.parse(line.slice(6))))}`;
    } catch {
      return line;
    }
  }).join('\n');
}

// Cuts an SSE text into byte chunks: every event, and each event split again in the middle
// (sometimes inside a multi-byte character).
export function chunksOf(sse) {
  const blocks = sse.split(/(?<=\n\n)/);
  const out = [];
  for (const b of blocks) {
    const buf = Buffer.from(b, 'utf8');
    if (buf.length > 8) {
      const mid = Math.floor(buf.length / 2);
      out.push(buf.subarray(0, mid), buf.subarray(mid));
    } else if (buf.length) out.push(buf);
  }
  return out;
}

function keyFrom(provider, headers) {
  const h = (n) => headers[n] || headers[n.toLowerCase()] || '';
  if (provider === 'anthropic') return h('x-api-key');
  if (provider === 'gemini') return h('x-goog-api-key');
  return h('authorization').replace(/^Bearer\s+/i, '');
}

function taskOf(bodyText) {
  for (const [task, marker] of TASK_MARKERS) if (bodyText.includes(marker)) return task;
  // JSON-escaped bodies keep these markers as they are (no quotes or backslashes in them).
  return 'unknown';
}

export function draftInUser(body) {
  for (const s of strings(body)) {
    const m = s.match(/<draft>\n([\s\S]*?)\n<\/draft>/);
    if (m) return m[1];
  }
  return '';
}

export class ProviderMock {
  constructor() {
    this.log = []; // every provider request: { provider, method, url, path, headers, bodyText, body, task, key, at }
    this.overrides = []; // { task?, provider?, times, respond: { fixture?, error?, text?, hang?, pace? } }
    this.pace = 60; // ms between chunks
    this.mode = 'buffered';
    this.server = null;
    this.base = null;
    this.open = new Set();
  }

  async start() {
    let cert;
    try {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmofm-e2e-cert-'));
      execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem'), '-days', '2', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'], { stdio: 'ignore', timeout: 20000 });
      cert = { key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) };
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      cert = null;
    }
    if (!cert) return this;
    this.server = https.createServer(cert, (req, res) => this.#serve(req, res));
    await new Promise((r) => this.server.listen(0, '127.0.0.1', r));
    this.base = `https://127.0.0.1:${this.server.address().port}`;
    this.mode = 'streaming';
    return this;
  }

  async stop() {
    for (const res of this.open) try { res.destroy(); } catch {}
    if (this.server) await new Promise((r) => { this.server.closeAllConnections?.(); this.server.close(() => r()); setTimeout(r, 1000); });
  }

  override(o) {
    this.overrides.push({ times: 1, ...o });
  }

  clearOverrides() {
    this.overrides = [];
  }

  requests(filter = {}) {
    return this.log.filter((r) => Object.entries(filter).every(([k, v]) => r[k] === v));
  }

  // Decides the answer for one recorded request.
  plan(rec) {
    if (rec.method === 'GET' && /\/models\b/.test(rec.path)) {
      const o = this.#take(rec, 'list');
      if (o && o.respond && o.respond.error) return this.#errorPlan(rec.provider, o.respond.error);
      return { status: 200, type: 'application/json', body: JSON.stringify(MODEL_LISTS[rec.provider]) };
    }
    const o = this.#take(rec, rec.task);
    const r = (o && o.respond) || {};
    if (r.error) return this.#errorPlan(rec.provider, r.error);
    let sse;
    if (r.fixture) sse = fixture(r.fixture);
    else if (r.text !== undefined) sse = streamWithText(rec.provider, r.text);
    else sse = this.defaultStream(rec);
    return { status: 200, type: 'text/event-stream', sse, hang: !!r.hang, pace: r.pace ?? this.pace };
  }

  defaultStream(rec) {
    const p = rec.provider;
    switch (rec.task) {
      case 'improve': return streamWithText(p, improveText(p));
      case 'critique': return streamWithText(p, CRITIQUE_TEXT);
      case 'compare': return streamWithText(p, COMPARE_TEXT);
      case 'check': return streamWithText(p, checkReply(draftInUser(rec.body)));
      case 'revise': return streamWithText(p, reviseText(p));
      default: return fixture(`${p}.complete`);
    }
  }

  #take(rec, task) {
    const i = this.overrides.findIndex((o) => (!o.task || o.task === task) && (!o.provider || o.provider === rec.provider) && o.times > 0);
    if (i < 0) return null;
    const o = this.overrides[i];
    o.times -= 1;
    if (o.times <= 0) this.overrides.splice(i, 1);
    return o;
  }

  #errorPlan(provider, name) {
    const e = ERRORS[provider][name];
    if (!e) throw new Error(`no error fixture ${provider}.${name}`);
    return { status: e.status, type: e.content_type, body: JSON.stringify(e.body) };
  }

  record(provider, method, url, headers, bodyText) {
    let body = null;
    try { body = bodyText ? JSON.parse(bodyText) : null; } catch {}
    const u = new URL(url);
    const rec = { provider, method, url, path: u.pathname + u.search, headers, bodyText: bodyText || '', body, task: method === 'GET' ? 'list' : taskOf(bodyText || ''), key: keyFrom(provider, headers), at: Date.now() };
    this.log.push(rec);
    return rec;
  }

  // Playwright route handler for provider hosts.
  async handle(route) {
    const req = route.request();
    const url = new URL(req.url());
    const provider = PROVIDER_OF_HOST[url.hostname];
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders(req.headers()) });
    }
    const rec = this.record(provider, req.method(), req.url(), req.headers(), req.postData() || '');
    let plan;
    try {
      plan = this.plan(rec);
    } catch (e) {
      return route.fulfill({ status: 500, headers: corsHeaders(), body: String(e.message) }).catch(() => {});
    }
    rec.plan = plan;
    if (this.mode === 'streaming') {
      const id = String(this.log.length - 1);
      this.pending ??= new Map();
      this.pending.set(id, plan);
      return route.continue({ url: `${this.base}/__mock/${id}${url.pathname}${url.search}` }).catch(() => {});
    }
    // Buffered: no streaming possible; a hanging reply is held back instead.
    if (plan.sse !== undefined) {
      const pieces = chunksOf(plan.sse);
      const send = plan.hang ? pieces.slice(0, Math.ceil(pieces.length * 0.6)) : pieces;
      await sleep(plan.hang ? 30000 : Math.min(2000, pieces.length * plan.pace));
      return route.fulfill({ status: 200, headers: { ...corsHeaders(), 'content-type': 'text/event-stream' }, body: Buffer.concat(send) }).catch(() => {});
    }
    return route.fulfill({ status: plan.status, headers: { ...corsHeaders(), 'content-type': plan.type }, body: plan.body }).catch(() => {});
  }

  async #serve(req, res) {
    const m = req.url.match(/^\/__mock\/(\d+)\//);
    const plan = m && this.pending && this.pending.get(m[1]);
    req.resume();
    if (!plan) {
      res.writeHead(500, corsHeaders());
      return res.end('no plan');
    }
    this.pending.delete(m[1]);
    if (plan.sse === undefined) {
      res.writeHead(plan.status, { ...corsHeaders(), 'content-type': plan.type });
      return res.end(plan.body);
    }
    this.open.add(res);
    let closed = false;
    res.on('close', () => { closed = true; this.open.delete(res); });
    res.writeHead(200, { ...corsHeaders(), 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    const pieces = chunksOf(plan.sse);
    const upTo = plan.hang ? Math.ceil(pieces.length * 0.6) : pieces.length;
    for (let i = 0; i < upTo && !closed; i++) {
      res.write(pieces[i]);
      await sleep(plan.pace);
    }
    if (plan.hang) {
      // Keep the connection open with no more bytes until the page gives up (Stop, reload) or 60 s pass.
      const t0 = Date.now();
      while (!closed && Date.now() - t0 < 60000) await sleep(100);
      if (!closed) res.destroy();
      return;
    }
    if (!closed) res.end();
  }
}

export function corsHeaders(reqHeaders = {}) {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': reqHeaders['access-control-request-headers'] || 'content-type, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access, authorization, x-goog-api-key',
    'access-control-expose-headers': '*',
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
