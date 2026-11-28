// Step 4 probe: makes a few small, real calls to each provider and saves exactly what came back,
// so the app is built against real answers. Your keys are typed in here, used only for these calls,
// and removed from everything saved. Nothing is stored except the results file.
// Run: node probe/probe.mjs   (or double-click probe-windows.bat)
import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const MODELS = { anthropic: 'claude-opus-5-5', openai: 'gpt-6-astra', gemini: 'gemini-pro-latest', xai: 'grok-4.7' };
const NAMES = { anthropic: 'Claude (Anthropic)', openai: 'OpenAI', gemini: 'Gemini (Google)', xai: 'Grok (xAI)' };
const ASK = 'Reply with exactly the words: probe ok';

// One shared prompt for all four questions; typed characters show as *.
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
let muted = false;
rl._writeToOutput = (s) => rl.output.write(muted ? (s.includes('\n') ? '\n' : '*') : s);
const lines = rl[Symbol.asyncIterator]();
async function askHidden(question) {
  muted = false;
  process.stdout.write(question);
  muted = true;
  const { value, done } = await lines.next();
  muted = false;
  if (process.stdin.isTTY) process.stdout.write('\n');
  return done ? '' : String(value).trim();
}

function request(provider, key, kind, model) {
  const m = model || MODELS[provider];
  const tiny = kind === 'cutoff';
  switch (provider) {
    case 'anthropic': {
      const headers = { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21' };
      if (kind === 'models') return { url: 'https://api.anthropic.com/v1/models?limit=1000', headers };
      return { url: 'https://api.anthropic.com/v1/messages', headers, body: { model: m, max_tokens: tiny ? 5 : 400, stream: true, output_config: { effort: 'low' }, messages: [{ role: 'user', content: tiny ? 'Count from 1 to 50.' : ASK }] } };
    }
    case 'openai': {
      const headers = { 'content-type': 'application/json', authorization: `Bearer ${key}` };
      if (kind === 'models') return { url: 'https://api.openai.com/v1/models', headers };
      return { url: 'https://api.openai.com/v1/responses', headers, body: { model: m, stream: true, store: false, max_output_tokens: tiny ? 16 : 400, input: tiny ? 'Count from 1 to 50.' : ASK } };
    }
    case 'gemini': {
      const headers = { 'content-type': 'application/json', 'x-goog-api-key': key };
      if (kind === 'models') return { url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', headers };
      return { url: `https://generativelanguage.googleapis.com/v1beta/models/${m}:streamGenerateContent?alt=sse`, headers, body: { contents: [{ role: 'user', parts: [{ text: tiny ? 'Count from 1 to 50.' : ASK }] }], generationConfig: { maxOutputTokens: tiny ? 5 : 400 } } };
    }
    case 'xai': {
      const headers = { 'content-type': 'application/json', authorization: `Bearer ${key}` };
      if (kind === 'models') return { url: 'https://api.x.ai/v1/models', headers };
      return { url: 'https://api.x.ai/v1/chat/completions', headers, body: { model: m, stream: true, stream_options: { include_usage: true }, max_tokens: tiny ? 5 : 400, messages: [{ role: 'user', content: tiny ? 'Count from 1 to 50.' : ASK }] } };
    }
  }
}

async function call(provider, key, kind, model) {
  const r = request(provider, key, kind, model);
  const started = Date.now();
  try {
    const res = await fetch(r.url, { method: r.body ? 'POST' : 'GET', headers: r.headers, body: r.body ? JSON.stringify(r.body) : undefined });
    const raw = await res.text();
    let body = raw;
    if (kind === 'models' && res.ok) {
      try {
        const j = JSON.parse(raw);
        const list = j.data || j.models || [];
        body = { count: list.length, first_items: list.slice(0, 3), other_top_level_keys: Object.keys(j).filter((k) => k !== 'data' && k !== 'models') };
      } catch { /* keep raw */ }
    }
    return { request: { url: r.url, body: r.body || null }, status: res.status, content_type: res.headers.get('content-type'), ms: Date.now() - started, body };
  } catch (e) {
    return { request: { url: r.url, body: r.body || null }, network_error: String(e.message || e) };
  }
}

const scrub = (text, keys) => keys.filter(Boolean).reduce((t, k) => t.split(k).join('[KEY REMOVED]'), text);

console.log('Write Me or Fight Me: service probe (step 4)\n');
console.log('Paste each API key when asked (it shows as *). Press Enter to skip a provider.');
console.log('This makes about 4 small calls per provider. Estimated total cost: under $0.10.\n');
const keys = {};
for (const p of Object.keys(MODELS)) keys[p] = await askHidden(`${NAMES[p]} API key: `);
rl.close();

const results = { made: new Date().toISOString(), node: process.version, models_tried: MODELS, providers: {} };
for (const p of Object.keys(MODELS)) {
  if (!keys[p]) {
    console.log(`${NAMES[p]}: skipped`);
    continue;
  }
  console.log(`${NAMES[p]}: probing...`);
  results.providers[p] = {
    list_models: await call(p, keys[p], 'models'),
    short_reply: await call(p, keys[p], 'reply'),
    cut_off_reply: await call(p, keys[p], 'cutoff'),
    wrong_model: await call(p, keys[p], 'reply', 'no-such-model-probe'),
  };
  const r = results.providers[p];
  console.log(`  models ${r.list_models.status}, reply ${r.short_reply.status}, cut-off ${r.cut_off_reply.status}, wrong model ${r.wrong_model.status}`);
}

const file = path.join(here, `probe-results-${new Date().toISOString().slice(0, 10)}.json`);
const text = scrub(JSON.stringify(results, null, 2), Object.values(keys));
if (Object.values(keys).some((k) => k && text.includes(k))) {
  console.log('\nStopped: a key was still in the results, so nothing was saved.');
  process.exit(1);
}
fs.writeFileSync(file, text);
console.log(`\nDone. Results saved to:\n  ${file}\nUpload that file in the project thread. It contains no keys.`);
