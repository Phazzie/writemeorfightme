// End-to-end test (plan/06-files.md "Screens" and "Tests"): P-css-1, P-dom-1..3, P-ui-1..28.
// Starts server.js on a spare port, opens Chromium with Playwright, answers every provider host
// from contracts/fixtures, and finds things only by the data-testids and labels in plan/06b-ui-contract.md.
// Run: node tests/e2e/run.mjs   (prints one line per promise; exits 1 if any failed)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '../helpers/schema.js';
import { startStaticServer } from '../helpers/e2e-static.js';
import {
  ProviderMock, HOSTS, PROVIDER_OF_HOST, STREAMS, FIXTURE_TEXT, MODEL_COUNTS, improveText, reviseText, NOT_FOUND_QUOTE, strings,
} from '../helpers/e2e-mock.js';
import {
  WAIT, RUN_WAIT, LABELS, COMPANIES, PROVIDERS, STATUS_TEXT, LIVE, stateOf, sel, T, sleep, norm, fmt, esc,
  openApp, reload, press, see, textOf, rawText, waitView, go, waitFor, testids, runRoots, draftLabels, statusOf,
  waitStatus, waitSettled, waitNewRoots, waitNewLabels, providerOfTitle, columnsByProvider, setChips, setChecked,
  selectDrafts, pickChecks, ensureOwnDraftBox, download, shoot,
} from '../helpers/e2e-ui.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC = path.join(REPO, 'public');
const OUT = path.join(REPO, 'test-output');
fs.mkdirSync(OUT, { recursive: true });

let playwright;
try {
  playwright = createRequire(import.meta.url)('playwright');
} catch {
  console.log('The end-to-end test needs Playwright (npm i -g playwright).');
  process.exit(1);
}

// ---------------------------------------------------------------------------------------------
// Fixed test data
const KEYS = {
  anthropic: 'test-key-anthropic-1234567890',
  openai: 'test-key-openai-2345678901',
  gemini: 'test-key-gemini-3456789012',
  xai: 'test-key-xai-4567890123',
};
const ALL_KEYS = Object.values(KEYS);
const CANON_WORLD_TEXT = Array.from({ length: 30 }, (_, i) => `CANON-ALPHA line ${i + 1}: Death counts exactly two hundred cards at the railing, never more.`).join('\n');
const CANON_NOTES_TEXT = 'CANON-BETA: Immanuel keeps the cards in a red tin under the bench.\nHe never says the number out loud.';
const OWN_START = 'Death counted the cards ';
const OWN_REST = 'three times at the railing, and nobody laughed.';
const OWN_TEXT = OWN_START + OWN_REST;
const PROMPTS = {
  improve: 'Write the scene where Death counts the cards.',
  s1: 'Scene one: cut off and blocked drafts at the railing.',
  s2: 'Scene two: Death counts the cards at the railing.',
  s3: 'Scene three: every kind of error.',
};
const SECOND_TAB = 'Already open in another tab. Close this tab and use the other one.';
const SAVE_FAIL_END = "Your latest changes aren't saved yet. Free up disk space, or download a backup from Settings.";
const CUT_WARNING = "Cut off: this hit the length limit, so it isn't finished. Raise 'max length' in Settings and run again.";
const STARTER_NAMES = ['WTF does that mean?', 'AI writing failure modes', 'Canon fidelity', 'Flattening', 'Dialogue and voice', 'POV and knowledge leaks'];
const WORDS = (s) => (s.trim() ? s.trim().split(/\s+/).length : 0);
const ALLOWED_TAGS = ['H3', 'H4', 'H5', 'H6', 'P', 'STRONG', 'EM', 'CODE', 'PRE', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'HR', 'BR'];

// Every "what to do" sentence from the plan's message tables (plan/06-files.md "Messages").
const L_RE = '(Claude|OpenAI|Gemini|Grok)';
const C_RE = '(Anthropic|OpenAI|Google|xAI)';
const ACTION_RES = [
  'Open Settings, paste the <Label> key again and press Test key.',
  "Pick another model in Settings, or check the key's permissions on the <Company> site.",
  'Open Settings and press Test key to pick from the models your key can use.',
  "Wait a minute and press Run again, or lower 'calls at once' in Settings.",
  'Add credit on the <Company> billing page, then press Run again.',
  'Switch off some canon documents, or pick a model with a longer limit.',
  'Press Run again in a minute.',
  'Press Run again. If it keeps happening, try later.',
  'Check the model and settings in Settings. The details below say what it objected to.',
  'Check your internet connection, then press Run again.',
  'Press Run again. The text so far is kept below.',
].map((s) => new RegExp(esc(s).replace(/<Label>/g, L_RE).replace(/<Company>/g, C_RE)));
const ACTION_SENTENCES = [
  'Pick at least one model first.', 'Write a scene request first.', 'Generate drafts or open a session first.', 'The draft is empty.',
  'Pick at least one draft first.', 'Pick at least two drafts to compare.', 'Pick at least one check first.',
  'Pick at least one critique or check result to revise from.', 'Stop the running calls first.',
];
const hasAction = (text) => ACTION_RES.some((re) => re.test(text)) || ACTION_SENTENCES.some((s) => text.includes(s)) || /^Add an? (Claude|OpenAI|Gemini|Grok) key in Settings first\.$/.test(text);

// ---------------------------------------------------------------------------------------------
// Runner
const results = [];
const ALL_IDS = ['P-dom-1', 'P-dom-2', 'P-dom-3', 'P-css-1', ...Array.from({ length: 28 }, (_, i) => `P-ui-${i + 1}`)];
async function promise(id, title, fn, limit = 60000) {
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`test took longer than ${limit / 1000} s`)), limit); })]);
    results.push({ id, ok: true });
    console.log(`ok   ${id} ${title}`);
  } catch (e) {
    results.push({ id, ok: false });
    console.log(`FAIL ${id} ${title}: ${norm(String(e && e.message ? e.message : e).replace(/\x1b\[[0-9;]*m/g, '')).slice(0, 400)}`);
  } finally {
    clearTimeout(timer);
  }
}
function check(cond, message) {
  if (!cond) throw new Error(message);
}
function eq(actual, expected, what) {
  if (actual !== expected) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

async function sparePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Setup: server, provider stand-in, browser
const setupProblems = [];
const port = await sparePort();
let app = null;
let base;
try {
  const { start } = await import('../../server.js');
  app = await Promise.race([start({ port, root: PUBLIC }), sleep(5000).then(() => { throw new Error('start() did not resolve within 5 s'); })]);
  if (!app || !app.url) throw new Error(`start() returned ${JSON.stringify(app)}`);
  base = app.url.replace(/\/$/, '');
} catch (e) {
  setupProblems.push(`server.js start({ port, root }) failed: ${e.message}`);
  console.log(`note: server.js could not start (${e.message}); the screens are tested through the test's own stand-in server instead`);
  app = await startStaticServer(PUBLIC, port);
  base = app.url;
}
const localOrigins = [`http://localhost:${port}`, `http://127.0.0.1:${port}`];

const mock = await new ProviderMock().start();
if (mock.mode !== 'streaming') console.log('note: openssl not found, so provider replies are sent whole (streaming can only be seen as one step)');

const browser = await playwright.chromium.launch();
const network = []; // { url, page, pressed, at }
const consoleLines = [];
const contexts = [];

async function newContext(name) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true, ignoreHTTPSErrors: true });
  contexts.push(context);
  context.setDefaultTimeout(WAIT);
  context.on('request', (req) => {
    let page = null;
    try { page = req.frame().page(); } catch {}
    network.push({ url: req.url(), method: req.method(), context: name, pressed: page ? stateOf(page).pressed : null, at: Date.now() });
  });
  context.on('console', (msg) => consoleLines.push(`[${name}] ${msg.type()}: ${msg.text()}`));
  context.on('weberror', (err) => consoleLines.push(`[${name}] pageerror: ${err.error().message}`));
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    let u;
    try { u = new URL(url); } catch { return route.continue().catch(() => {}); }
    if (PROVIDER_OF_HOST[u.hostname] && u.protocol === 'https:') return mock.handle(route);
    if (localOrigins.includes(u.origin) || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue().catch(() => {});
    return route.abort('blockedbyclient').catch(() => {});
  });
  return context;
}

const ctxA = await newContext('main');
let page = await ctxA.newPage();
const S = {}; // facts shared between tests (ids, recorded observations)

const settle = async (roots) => { for (const r of roots) await waitSettled(page, r); };

// ---------------------------------------------------------------------------------------------
// P-dom-*: dom.js loaded into a page of its own (a context with no app state).
const ctxDom = await newContext('dom');
const domPage = await ctxDom.newPage();
async function domEval(fn) {
  await domPage.goto(`${base}/api/ping`, { waitUntil: 'domcontentloaded', timeout: 10000 }).catch(() => {});
  return domPage.evaluate(fn);
}

await promise('P-dom-1', 'a string child with <b> shows as text', async () => {
  const r = await domEval(async () => {
    const { h } = await import('/js/ui/dom.js');
    const el = h('div', {}, '<b>bold</b>');
    document.body.append(el);
    return { b: el.querySelectorAll('b').length, text: el.textContent, shown: el.innerText };
  });
  eq(r.b, 0, 'number of <b> elements');
  eq(r.text, '<b>bold</b>', 'text content');
  eq(r.shown, '<b>bold</b>', 'text shown');
});

await promise('P-dom-2', 'html as a plain string or unfrozen object throws; safeMarkdown output is inserted', async () => {
  const r = await domEval(async () => {
    const { h } = await import('/js/ui/dom.js');
    const { safeMarkdown } = await import('/js/markdown.js');
    const tryIt = (props) => { try { h('div', props); return null; } catch (e) { return String(e && e.message); } };
    const plain = tryIt({ html: '<b>x</b>' });
    const unfrozen = tryIt({ html: { __safeHtml: '<b>x</b>' } });
    const el = h('div', { html: safeMarkdown('**strong words**') });
    return { plain, unfrozen, strong: el.querySelector('strong') && el.querySelector('strong').textContent };
  });
  check(r.plain !== null, 'a plain string as html did not throw');
  check(r.unfrozen !== null, 'an unfrozen object as html did not throw');
  check(/html must come from safeMarkdown/.test(r.plain) && /html must come from safeMarkdown/.test(r.unfrozen), `error message was "${r.plain}" / "${r.unfrozen}"`);
  eq(r.strong, 'strong words', 'safeMarkdown output inserted');
});

await promise('P-dom-3', 'testid "x" sets data-testid="x"', async () => {
  const r = await domEval(async () => {
    const { h } = await import('/js/ui/dom.js');
    return h('span', { testid: 'x' }, 'hi').getAttribute('data-testid');
  });
  eq(r, 'x', 'data-testid');
});

// ---------------------------------------------------------------------------------------------
// Settings and keys
async function saveKey(p, key) {
  await go(page, 'settings');
  await (await see(page, `key-input-${p}`)).fill(key);
  await press(page, `key-save-${p}`);
  await waitFor(async () => (await textOf(page, `key-saved-${p}`)).includes(`…${key.slice(-4)}`), { message: `key-saved-${p} showing …${key.slice(-4)}` });
}

await promise('P-ui-1', 'with no keys saved the app opens on Settings; with any key it opens on Studio', async () => {
  await openApp(page, base);
  await waitView(page, 'settings');
  await shoot(page, OUT, 'p-ui-1-first-open');
  await saveKey('anthropic', KEYS.anthropic);
  await openApp(page, base);
  await waitView(page, 'studio');
});

async function keyLeaks() {
  const html = await page.content();
  const values = await page.evaluate(() => [...document.querySelectorAll('input, textarea, select')].map((e) => e.value));
  const text = await page.evaluate(() => document.body.innerText);
  const out = [];
  for (const k of ALL_KEYS) {
    const hidden = k.slice(0, -4);
    if (html.includes(k) || html.includes(hidden)) out.push(`page HTML contains ${hidden}…`);
    if (text.includes(hidden)) out.push(`page text contains ${hidden}…`);
    if (values.some((v) => v.includes(hidden))) out.push(`a field still holds ${hidden}…`);
  }
  return out;
}

await promise('P-ui-2', 'a saved key is never shown in full again and never appears in the page HTML', async () => {
  for (const p of ['openai', 'gemini', 'xai']) await saveKey(p, KEYS[p]);
  for (const p of PROVIDERS) eq(await textOf(page, `key-saved-${p}`), `Saved key …${KEYS[p].slice(-4)}`, `key-saved-${p}`);
  let leaks = await keyLeaks();
  check(leaks.length === 0, leaks.join('; '));
  await reload(page);
  await waitView(page, 'settings');
  for (const p of PROVIDERS) eq(await textOf(page, `key-saved-${p}`), `Saved key …${KEYS[p].slice(-4)}`, `key-saved-${p} after reload`);
  leaks = await keyLeaks();
  check(leaks.length === 0, `after reload: ${leaks.join('; ')}`);
});

await promise('P-ui-3', 'Test key shows "Key works" and the model count, or the plain error with its action', async () => {
  await go(page, 'settings');
  for (const p of ['anthropic', 'gemini']) {
    await press(page, `key-test-${p}`);
    await waitFor(async () => (await T(page, `key-result-${p}`).getAttribute('data-state')) === 'ok', { message: `key-result-${p} data-state=ok` });
    eq(await textOf(page, `key-result-${p}`), `Key works: ${MODEL_COUNTS[p]} models`, `key-result-${p}`);
  }
  const listCalls = mock.requests({ task: 'list' });
  check(listCalls.some((r) => r.provider === 'gemini' && r.key === KEYS.gemini), 'no model-list request reached Gemini with its key');
  mock.override({ task: 'list', provider: 'xai', respond: { error: 'models.bad_key' } });
  await press(page, 'key-test-xai');
  await waitFor(async () => (await T(page, 'key-result-xai').getAttribute('data-state')) === 'error', { message: 'key-result-xai data-state=error' });
  const t = await textOf(page, 'key-result-xai');
  S.keyError = t;
  check(t.includes("Grok didn't accept the API key."), `error message missing: ${t}`);
  check(t.includes('Open Settings, paste the Grok key again and press Test key.'), `action missing: ${t}`);
  check(t.indexOf("Grok didn't accept") < t.indexOf('Open Settings, paste'), 'the action should follow the message');
  await shoot(page, OUT, 'p-ui-3-key-test');
});

// ---------------------------------------------------------------------------------------------
// Canon
async function canonIds() {
  return (await testids(page, 'canon-doc-', 'view')).map((t) => t.slice('canon-doc-'.length));
}
async function canonIdNamed(part) {
  for (const id of await canonIds()) if ((await T(page, `canon-name-${id}`).inputValue()).includes(part)) return id;
  throw new Error(`no canon doc whose name contains "${part}"`);
}
function callTexts(rec) {
  return strings(rec.body, ['model']).join('\n');
}

await promise('P-ui-4', 'uploaded canon is listed with its size; toggling off removes it from the next call\'s canon', async () => {
  await go(page, 'canon');
  await T(page, 'canon-upload').setInputFiles([
    { name: 'world.md', mimeType: 'text/markdown', buffer: Buffer.from(CANON_WORLD_TEXT) },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from(CANON_NOTES_TEXT) },
  ], { timeout: WAIT });
  await waitFor(async () => (await canonIds()).length === 2, { message: 'two canon-doc rows' });
  S.worldId = await canonIdNamed('world');
  S.notesId = await canonIdNamed('notes');
  for (const [id, txt] of [[S.worldId, CANON_WORLD_TEXT], [S.notesId, CANON_NOTES_TEXT]]) {
    eq(await textOf(page, `canon-size-${id}`), `${fmt(txt.length)} characters, ${fmt(WORDS(txt))} words`, `canon-size-${id}`);
    check(await T(page, `canon-on-${id}`).isChecked(), `canon-on-${id} should start switched on`);
  }
  S.canonChars = CANON_WORLD_TEXT.length + CANON_NOTES_TEXT.length;
  eq(await textOf(page, 'canon-total'), `Active canon: 2 documents, ${fmt(S.canonChars)} characters`, 'canon-total');
  await shoot(page, OUT, 'p-ui-4-canon');

  // a call with both on, then one with notes switched off
  const improveOnce = async () => {
    const n = mock.log.length;
    await go(page, 'studio');
    await (await see(page, 'prompt')).fill(PROMPTS.improve);
    await setChips(page, 'improve', ['anthropic']);
    await press(page, 'improve');
    const rec = await waitFor(() => mock.log.slice(n).find((r) => r.task === 'improve'), { timeout: WAIT + 2000, message: 'an improve request' });
    await waitFor(async () => {
      for (const r of await runRoots(page, 'improvement-')) if (LIVE.includes(await statusOf(page, r))) return false;
      return true;
    }, { timeout: RUN_WAIT, message: 'the improvement to finish' });
    return callTexts(rec);
  };
  let sent = await improveOnce();
  check(sent.includes(CANON_WORLD_TEXT) && sent.includes(CANON_NOTES_TEXT), 'with both docs on, the call did not carry both canon texts in full');
  await go(page, 'canon');
  await setChecked(page, `canon-on-${S.notesId}`, false);
  // Counts use the singular for one ("1 document"), per the screens' Details.
  let lastTotal = '';
  await waitFor(async () => (lastTotal = await textOf(page, 'canon-total')) === `Active canon: 1 document, ${fmt(CANON_WORLD_TEXT.length)} characters`, { message: `canon-total "Active canon: 1 document, ${fmt(CANON_WORLD_TEXT.length)} characters"` }).catch((e) => {
    throw new Error(`${e.message}; it showed "${lastTotal}"`);
  });
  await sleep(1200);
  sent = await improveOnce();
  check(sent.includes(CANON_WORLD_TEXT), 'the switched-on doc was not sent');
  check(!sent.includes('CANON-BETA'), 'the switched-off doc was still sent');
  // switch it back on for the rest of the run
  await go(page, 'canon');
  await setChecked(page, `canon-on-${S.notesId}`, true);
  await sleep(1200);
});

// ---------------------------------------------------------------------------------------------
// Studio: improve
await promise('P-ui-5', 'Improve shows each result; Use this prompt replaces the box; Undo brings the old text back', async () => {
  await go(page, 'studio');
  await (await see(page, 'prompt')).fill(PROMPTS.improve);
  await setChips(page, 'improve', PROVIDERS);
  await press(page, 'improve');
  const roots = await waitFor(async () => {
    const r = await runRoots(page, 'improvement-');
    return r.length === 4 ? r : null;
  }, { timeout: WAIT + 2000, message: 'four improvement results' });
  await settle(roots);
  const bodies = [];
  for (const r of roots) {
    eq(await statusOf(page, r), 'complete', `${r} status`);
    bodies.push(norm(await rawText(page, `${r}-body`)));
  }
  for (const p of PROVIDERS) check(bodies.includes(improveText(p)), `no improvement shows "${improveText(p)}"`);
  const pick = roots[bodies.indexOf(improveText('openai'))];
  const id = pick.slice('improvement-'.length);
  await press(page, `use-prompt-${id}`);
  await waitFor(async () => (await T(page, 'prompt').inputValue()) === improveText('openai'), { message: 'prompt replaced by the improvement' });
  await press(page, 'undo-prompt');
  await waitFor(async () => (await T(page, 'prompt').inputValue()) === PROMPTS.improve, { message: 'prompt back to the old text' });
  await shoot(page, OUT, 'p-ui-5-improve');
});

// ---------------------------------------------------------------------------------------------
// Studio: drafts
async function generate(prompt, overrides = []) {
  await go(page, 'studio');
  await (await see(page, 'prompt')).fill(prompt);
  await setChips(page, 'draft', PROVIDERS);
  for (const o of overrides) mock.override(o);
  await press(page, 'generate');
}

await promise('P-ui-7', 'a cut-off or blocked draft shows its warning on the column; it never looks finished', async () => {
  await generate(PROMPTS.s1, [
    { task: 'draft', provider: 'anthropic', respond: { fixture: 'anthropic.cut_off' } },
    { task: 'draft', provider: 'openai', respond: { fixture: 'openai.refusal' } },
    { task: 'draft', provider: 'gemini', respond: { fixture: 'gemini.safety' } },
    { task: 'draft', provider: 'xai', respond: { fixture: 'xai.cut_off' } },
  ]);
  const labels = await waitFor(async () => {
    const l = await draftLabels(page);
    return l.length === 4 ? l : null;
  }, { timeout: WAIT + 2000, message: 'four draft columns' });
  const who = await columnsByProvider(page, labels);
  for (const L of labels) await waitSettled(page, `draft-${L}`);
  const problems = [];
  for (const L of labels) {
    const p = who[L];
    const st = await statusOf(page, `draft-${L}`);
    const stText = await textOf(page, `draft-${L}-status`);
    const colStatus = await T(page, `draft-${L}`).getAttribute('data-status');
    const warning = await textOf(page, `draft-${L}-warning`).catch(() => '(no warning shown)');
    const want = p === 'anthropic' || p === 'xai' ? 'cut_off' : 'blocked';
    if (st !== want) problems.push(`${p} status ${st}, wanted ${want}`);
    if (colStatus !== want) problems.push(`draft-${L} data-status ${colStatus}`);
    if (stText !== STATUS_TEXT[want]) problems.push(`${p} status text "${stText}"`);
    if (want === 'cut_off' && warning !== CUT_WARNING) problems.push(`${p} warning "${warning}"`);
    if (want === 'blocked') {
      const m = warning.match(new RegExp(`^${LABELS[p]} stopped early for a safety or policy reason \\((.+)\\)\\. Rephrase the request, or try another model\\.$`));
      if (!m) problems.push(`${p} warning "${warning}"`);
      else if (p === 'gemini' && !m[1].includes('SAFETY')) problems.push(`gemini reason "${m[1]}"`);
    }
  }
  await shoot(page, OUT, 'p-ui-7-cut-off-blocked');
  check(problems.length === 0, problems.join('; '));
});

await promise('P-ui-8', 'Stop on one streaming draft stops only that one', async () => {
  const before = await draftLabels(page);
  check(before.length > 0, 'no session open (needs P-ui-7)');
  mock.override({ task: 'draft', provider: 'openai', respond: { hang: true } });
  for (const p of ['anthropic', 'gemini', 'xai']) mock.override({ task: 'draft', provider: p, respond: { pace: 220 } });
  await setChips(page, 'draft', PROVIDERS);
  await press(page, 'more-drafts');
  const fresh = await waitNewLabels(page, before, 4);
  const who = await columnsByProvider(page, fresh);
  const L = fresh.find((x) => who[x] === 'openai');
  check(L, 'no new OpenAI column');
  await waitFor(async () => (await statusOf(page, `draft-${L}`)) === 'running' && (await rawText(page, `draft-${L}-text`)).length > 0, { timeout: RUN_WAIT, message: 'OpenAI draft streaming with some text' });
  const othersLive = [];
  for (const x of fresh) if (x !== L && LIVE.includes(await statusOf(page, `draft-${x}`))) othersLive.push(x);
  await press(page, `draft-${L}-stop`);
  await waitStatus(page, `draft-${L}`, 'stopped', WAIT);
  check((await rawText(page, `draft-${L}-text`)).length > 0, 'the stopped draft lost its text so far');
  check(othersLive.length > 0, 'no other draft was still running when Stop was pressed, so "only that one" could not be shown');
  for (const x of fresh) if (x !== L) eq(await waitSettled(page, `draft-${x}`), 'complete', `draft-${x} (${who[x]}) after the other was stopped`);
  await shoot(page, OUT, 'p-ui-8-stop-one');
});

await promise('P-ui-6', 'four drafts stream side by side; each shows words, time and tokens when done', async () => {
  await go(page, 'studio');
  mock.pace = 150;
  try {
    await (await see(page, 'prompt')).fill(PROMPTS.s2);
    await setChips(page, 'draft', PROVIDERS);
    await ensureOwnDraftBox(page);
    await T(page, 'own-draft-text').fill(OWN_START);
    await press(page, 'generate');
    await ensureOwnDraftBox(page);
    S.typing = T(page, 'own-draft-text').pressSequentially(OWN_REST, { delay: 45, timeout: 20000 }).then(() => 'typed', (e) => `typing failed: ${e.message}`);
    let sawStreaming = false;
    let labels = [];
    const t0 = Date.now();
    for (;;) {
      const snap = await page.evaluate(() => [...document.querySelectorAll('[data-testid]')]
        .filter((e) => /^draft-[A-Z]+$/.test(e.getAttribute('data-testid')))
        .map((e) => {
          const id = e.getAttribute('data-testid');
          const st = e.querySelector(`[data-testid="${id}-status"]`);
          const tx = e.querySelector(`[data-testid="${id}-text"]`);
          return { L: id.slice(6), status: st && st.getAttribute('data-status'), len: tx ? tx.textContent.length : 0 };
        }));
      labels = snap.map((s) => s.L);
      const streaming = snap.filter((s) => s.status === 'running' && s.len > 0 && s.len < FIXTURE_TEXT.length);
      if (streaming.length >= 2) sawStreaming = true;
      if (snap.length === 4 && snap.every((s) => s.status && !['queued', 'running'].includes(s.status))) break;
      if (Date.now() - t0 > RUN_WAIT + 3000) throw new Error(`drafts did not finish: ${JSON.stringify(snap)}`);
      await sleep(60);
    }
    S.typed = await S.typing;
    eq(labels.join(','), 'A,B,C,D', 'draft columns in the new session');
    check(sawStreaming || mock.mode !== 'streaming', 'never saw two drafts growing at the same time');
    // side by side on a wide screen
    const boxes = [];
    for (const L of labels) boxes.push(await T(page, `draft-${L}`).boundingBox());
    check(boxes.every(Boolean), 'a draft column has no box');
    const tops = boxes.map((b) => Math.round(b.y));
    check(Math.max(...tops) - Math.min(...tops) < 20, `columns are not side by side (tops ${tops.join(', ')})`);
    check(new Set(boxes.map((b) => Math.round(b.x))).size === 4, 'columns share an x position');
    const who = await columnsByProvider(page, labels);
    S.s2Who = who;
    S.draftA = { provider: who.A, text: await rawText(page, 'draft-A-text') };
    const problems = [];
    for (const L of labels) {
      const p = who[L];
      if (!p || p === 'me') { problems.push(`draft-${L}-title has no provider label`); continue; }
      if ((await statusOf(page, `draft-${L}`)) !== 'complete') problems.push(`draft-${L} not complete`);
      if ((await rawText(page, `draft-${L}-text`)) !== FIXTURE_TEXT) problems.push(`draft-${L}-text differs from the fixture text`);
      const u = STREAMS[`${p}.complete`].usage;
      const meta = await textOf(page, `draft-${L}-meta`).catch(() => '(no meta)');
      const re = new RegExp(`^${WORDS(FIXTURE_TEXT)} words · [\\d.,]+ s · ${esc(fmt(u.input))} in / ${esc(fmt(u.output))} out tokens · ${esc(fmt(u.cacheRead))} cached$`);
      if (!re.test(meta)) problems.push(`draft-${L} (${p}) meta "${meta}"`);
    }
    await shoot(page, OUT, 'p-ui-6-four-drafts');
    check(problems.length === 0, problems.join('; '));
  } finally {
    mock.pace = 60;
  }
});

await promise('P-ui-21', 'text typed in the own-draft box survives four drafts streaming and a reload', async () => {
  check(S.typing, 'P-ui-6 did not start typing');
  const typed = await S.typing;
  eq(typed, 'typed', 'typing during streaming');
  eq(await T(page, 'own-draft-text').inputValue({ timeout: WAIT }), OWN_TEXT, 'own-draft box after streaming');
  await sleep(1200);
  await reload(page);
  await waitView(page, 'studio');
  await ensureOwnDraftBox(page);
  eq(await T(page, 'own-draft-text').inputValue({ timeout: WAIT }), OWN_TEXT, 'own-draft box after reload');
});

// ---------------------------------------------------------------------------------------------
// Studio: critiques, compares, checks
await promise('P-ui-9', 'critiques render as formatted text under their draft; a hostile critique shows as text', async () => {
  await go(page, 'studio');
  await setChips(page, 'review', ['anthropic']);
  await selectDrafts(page, ['A']);
  const before = await runRoots(page, 'critique-', 'draft-A');
  await press(page, 'critique');
  const [root] = await waitNewRoots(page, 'critique-', 'draft-A', before, 1);
  eq(await waitSettled(page, root), 'complete', `${root} status`);
  S.critiqueA = root;
  const r = await page.evaluate((id) => {
    const body = document.querySelector(`[data-testid="${CSS.escape(id + '-body')}"]`);
    if (!body) return null;
    const all = [...body.querySelectorAll('*')];
    return {
      tags: [...new Set(all.map((e) => e.tagName))],
      withAttrs: all.filter((e) => e.attributes.length > 0).map((e) => e.tagName),
      text: body.textContent,
      pwned: window.__pwned ?? null,
      inDraft: !!document.querySelector('[data-testid="draft-A"]').contains(body),
    };
  }, root);
  check(r, `${root}-body not found`);
  check(r.inDraft, 'the critique is not inside its draft column');
  for (const t of ['STRONG', 'EM', 'CODE', 'LI', 'BLOCKQUOTE']) check(r.tags.includes(t), `critique not formatted: no <${t.toLowerCase()}>`);
  check(r.tags.some((t) => /^H[3-6]$/.test(t)), 'critique heading not rendered as h3-h6');
  const bad = r.tags.filter((t) => !ALLOWED_TAGS.includes(t));
  check(bad.length === 0, `tags outside the S10 list: ${bad.join(', ')}`);
  check(r.withAttrs.length === 0, `tags with attributes: ${r.withAttrs.join(', ')}`);
  for (const s of ['<script>window.__pwned=1</script>', 'onerror="window.__pwned=2"', 'javascript:window.__pwned=3', '<b onclick="x()">raw</b>']) check(r.text.includes(s), `hostile text not shown as text: ${s}`);
  eq(r.pwned, null, 'window.__pwned');
  await shoot(page, OUT, 'p-ui-9-critique');
});

await promise('P-ui-10', 'compare shows one result per critic; blind by default', async () => {
  await go(page, 'studio');
  check(await (await see(page, 'blind')).isChecked(), 'the blind box is not checked by default');
  await setChips(page, 'review', ['anthropic', 'openai']);
  await selectDrafts(page, ['A', 'B', 'C', 'D']);
  const before = await runRoots(page, 'compare-');
  const n = mock.log.length;
  await press(page, 'compare');
  const fresh = await waitNewRoots(page, 'compare-', 'view', before, 2);
  await sleep(500);
  eq((await runRoots(page, 'compare-')).filter((r) => !before.includes(r)).length, 2, 'new compare results for two critics');
  for (const r of fresh) {
    eq(await waitSettled(page, r), 'complete', `${r} status`);
    check(norm(await rawText(page, `${r}-body`)).includes('Ranking'), `${r}-body does not show the comparison`);
  }
  S.compare = fresh[0];
  const sent = mock.log.slice(n).filter((x) => x.task === 'compare');
  eq(sent.map((x) => x.provider).sort().join(','), 'anthropic,openai', 'compare calls');
  const names = ['author=', 'claude-opus-5-5', 'gpt-6-astra', 'gemini-pro-latest', 'grok-4.7', 'Claude', 'OpenAI', 'Gemini', 'Grok'];
  for (const rec of sent) {
    const text = callTexts(rec);
    check(text.includes('<draft label="Draft A">'), 'compare prompt does not label the drafts');
    const found = names.filter((x) => text.includes(x));
    check(found.length === 0, `blind compare prompt names the authors: ${found.join(', ')}`);
  }
});

await promise('P-ui-11', 'checks show verdict, findings and "not found in draft"; clicking a found finding highlights exactly that passage', async () => {
  await go(page, 'studio');
  await setChips(page, 'review', ['anthropic']);
  await selectDrafts(page, ['A']);
  await pickChecks(page, ['starter-wtf']);
  const before = await runRoots(page, 'checkresult-', 'draft-A');
  await press(page, 'run-checks');
  const [root] = await waitNewRoots(page, 'checkresult-', 'draft-A', before, 1);
  eq(await waitSettled(page, root), 'complete', `${root} status`);
  S.checkA = root;
  const id = root.slice('checkresult-'.length);
  const v = await see(page, `verdict-${id}`);
  eq(await v.getAttribute('data-verdict'), 'minor', 'data-verdict');
  eq(norm(await v.textContent()), 'Minor problems', 'verdict text');
  const quote = FIXTURE_TEXT.split(/\s+/).slice(0, 4).join(' ');
  const f0 = await see(page, `finding-${id}-0`);
  eq(await f0.getAttribute('data-found'), 'true', 'finding 0 data-found');
  const f0text = norm(await f0.textContent());
  for (const s of [quote, 'The opening is unclear.', 'Say who is there.']) check(f0text.includes(s), `finding 0 does not show "${s}"`);
  check(/high/i.test(f0text), 'finding 0 does not show its severity');
  eq(await T(page, `finding-tag-${id}-0`).count(), 0, 'a found finding has no tag');
  eq(await (await see(page, `finding-${id}-1`)).getAttribute('data-found'), 'false', 'finding 1 data-found');
  check(norm(await T(page, `finding-${id}-1`).textContent()).includes(NOT_FOUND_QUOTE), 'finding 1 does not show its quote');
  eq(await textOf(page, `finding-tag-${id}-1`), 'not found in draft', 'finding 1 tag');
  eq(await (await see(page, `finding-${id}-2`)).getAttribute('data-found'), 'missing', 'finding 2 data-found');
  eq(await textOf(page, `finding-tag-${id}-2`), 'about something missing', 'finding 2 tag');
  // Clicking a finding is not an action button, so it does not count as a press for P-ui-16.
  await f0.click({ timeout: WAIT });
  const hl = await waitFor(() => page.evaluate(() => {
    const t = document.querySelector('[data-testid="draft-A-text"]');
    const marks = t ? [...t.querySelectorAll('mark[data-testid="highlight"]')] : [];
    if (!marks.length) return null;
    const range = document.createRange();
    range.setStart(t, 0);
    range.setEndBefore(marks[0]);
    return { n: marks.length, text: marks[0].textContent, offset: range.toString().length, all: t.textContent };
  }), { message: 'a highlight in draft-A-text' });
  eq(hl.n, 1, 'number of highlights');
  eq(hl.text, quote, 'highlighted text');
  eq(hl.offset, FIXTURE_TEXT.indexOf(quote), 'highlight position');
  eq(hl.all, FIXTURE_TEXT, 'draft text with the highlight');
  await shoot(page, OUT, 'p-ui-11-check-highlight');
});

await promise('P-ui-22', 'Run again and Stop exist on critiques, checks, compares and improvements, and work', async () => {
  await go(page, 'studio');
  const kinds = [
    { name: 'critique', prefix: 'critique-', scope: 'draft-A', task: 'critique' },
    { name: 'check', prefix: 'checkresult-', scope: 'draft-A', task: 'check' },
    { name: 'compare', prefix: 'compare-', scope: 'view', task: 'compare' },
    { name: 'improvement', prefix: 'improvement-', scope: 'view', task: 'improve' },
  ];
  const problems = [];
  for (const k of kinds) {
    try {
      const roots = await runRoots(page, k.prefix, k.scope);
      let old = null;
      for (const r of roots) if ((await statusOf(page, r)) === 'complete') { old = r; break; }
      check(old, `no finished ${k.name} to run again`);
      const oldBody = await rawText(page, `${old}-body`);
      await press(page, `${old}-rerun`);
      const [fresh] = await waitNewRoots(page, k.prefix, k.scope, roots, 1);
      eq(await waitSettled(page, fresh), 'complete', `${k.name} run again`);
      eq(await rawText(page, `${old}-body`), oldBody, `old ${k.name} text after Run again`);
      eq(await statusOf(page, old), 'complete', `old ${k.name} status after Run again`);
      // Stop on a running one
      const roots2 = await runRoots(page, k.prefix, k.scope);
      mock.override({ task: k.task, respond: { hang: true } });
      await press(page, `${old}-rerun`);
      const [live] = await waitNewRoots(page, k.prefix, k.scope, roots2, 1);
      await waitStatus(page, live, ['running', 'queued'], WAIT);
      await press(page, `${live}-stop`);
      await waitStatus(page, live, 'stopped', WAIT);
      eq(await textOf(page, `${live}-status`), STATUS_TEXT.stopped, `${k.name} status text after Stop`);
    } catch (e) {
      problems.push(`${k.name}: ${e.message}`);
    }
  }
  mock.clearOverrides();
  await shoot(page, OUT, 'p-ui-22-rerun-stop');
  check(problems.length === 0, problems.join('; '));
});

// ---------------------------------------------------------------------------------------------
// Revise and my own draft
async function critiqueIdsIn(L) {
  return (await runRoots(page, 'critique-', `draft-${L}`)).map((r) => r.slice('critique-'.length));
}

await promise('P-ui-13', 'Revise adds a new column; the original is unchanged', async () => {
  await go(page, 'studio');
  check(S.draftA, 'needs the drafts from P-ui-6');
  const before = await draftLabels(page);
  const original = await rawText(page, 'draft-A-text');
  const [critId] = await critiqueIdsIn('A');
  check(critId, 'draft A has no critique to revise from');
  const n = mock.log.length;
  await press(page, 'draft-A-revise');
  await see(page, `revise-pick-${critId}`);
  S.reviseModelOnModelDraft = await T(page, 'revise-model').first().isVisible().catch(() => false);
  await setChecked(page, `revise-pick-${critId}`, true);
  await press(page, 'revise-go');
  const [L] = await waitNewLabels(page, before, 1);
  eq(await waitSettled(page, `draft-${L}`), 'complete', `revision draft-${L}`);
  eq(providerOfTitle(await textOf(page, `draft-${L}-title`)), S.draftA.provider, 'revision provider (same as the original draft)');
  check((await rawText(page, `draft-${L}-text`)).includes(`Revised by ${S.draftA.provider}`), 'revision column does not show the revised text');
  eq(await rawText(page, 'draft-A-text'), original, 'original draft text');
  eq((await draftLabels(page)).length, before.length + 1, 'number of columns');
  const rec = mock.log.slice(n).find((x) => x.task === 'revise');
  check(rec && rec.provider === S.draftA.provider, 'the revise call did not go to the original draft\'s provider');
  check(callTexts(rec).includes(FIXTURE_TEXT), 'the revise call did not carry the original draft');
});

await promise('P-ui-12', 'my own draft can be critiqued, checked and revised', async () => {
  await go(page, 'studio');
  const before = await draftLabels(page);
  await ensureOwnDraftBox(page);
  await T(page, 'own-draft-text').fill(OWN_TEXT);
  await press(page, 'own-draft-save');
  const [L] = await waitNewLabels(page, before, 1);
  S.ownLabel = L;
  check(/^Draft [A-Z]+ · Me$/.test(await textOf(page, `draft-${L}-title`)), `own draft title "${await textOf(page, `draft-${L}-title`)}"`);
  eq(await rawText(page, `draft-${L}-text`), OWN_TEXT, 'own draft text');
  await setChips(page, 'review', ['anthropic']);
  await selectDrafts(page, [L]);
  const c0 = await runRoots(page, 'critique-', `draft-${L}`);
  await press(page, 'critique');
  const [crit] = await waitNewRoots(page, 'critique-', `draft-${L}`, c0, 1);
  eq(await waitSettled(page, crit), 'complete', 'critique of my draft');
  await pickChecks(page, ['starter-wtf']);
  const k0 = await runRoots(page, 'checkresult-', `draft-${L}`);
  await press(page, 'run-checks');
  const [chk] = await waitNewRoots(page, 'checkresult-', `draft-${L}`, k0, 1);
  eq(await waitSettled(page, chk), 'complete', 'check of my draft');
  await see(page, `verdict-${chk.slice('checkresult-'.length)}`);
  const cols = await draftLabels(page);
  const n = mock.log.length;
  await press(page, `draft-${L}-revise`);
  const picker = await see(page, 'revise-model');
  S.reviseOptions = await picker.evaluate((s) => [...s.options].map((o) => o.textContent.trim()));
  const openaiOption = S.reviseOptions.find((o) => o.includes('OpenAI'));
  check(openaiOption, `revise-model has no OpenAI option: ${S.reviseOptions.join(', ')}`);
  await picker.selectOption({ label: openaiOption });
  S.reviseChoice = 'openai';
  await setChecked(page, `revise-pick-${crit.slice('critique-'.length)}`, true);
  await press(page, 'revise-go');
  const [R] = await waitNewLabels(page, cols, 1);
  eq(await waitSettled(page, `draft-${R}`), 'complete', 'revision of my draft');
  check((await rawText(page, `draft-${R}-text`)).includes('Revised by openai'), 'revision of my draft not shown');
  eq(await rawText(page, `draft-${L}-text`), OWN_TEXT, 'my draft after revising');
  S.ownRevise = mock.log.slice(n).find((x) => x.task === 'revise');
  await shoot(page, OUT, 'p-ui-12-own-draft');
});

await promise('P-ui-23', 'Revise on my own draft asks which model to use', async () => {
  check(S.reviseOptions, 'P-ui-12 did not reach the revise step');
  for (const l of Object.values(LABELS)) check(S.reviseOptions.some((o) => o.includes(l)), `revise-model has no ${l} option`);
  eq(S.reviseModelOnModelDraft, false, 'revise-model shown when revising a model\'s draft');
  check(S.ownRevise, 'no revise call was made for my draft');
  eq(S.ownRevise.provider, S.reviseChoice, 'provider of the revise call');
  check(callTexts(S.ownRevise).includes(OWN_TEXT), 'the revise call did not carry my draft');
});

await promise('P-ui-20', 'each model result shows how much canon was sent with it', async () => {
  await go(page, 'studio');
  const want = `Canon sent: 2 documents, ${fmt(S.canonChars)} characters`;
  const roots = [];
  for (const prefix of ['draft-', 'improvement-', 'critique-', 'checkresult-', 'compare-']) roots.push(...(await runRoots(page, prefix)));
  for (const r of [...roots]) if (/^draft-[A-Z]+$/.test(r) && providerOfTitle(await textOf(page, `${r}-title`)) === 'me') roots.splice(roots.indexOf(r), 1);
  check(roots.length >= 8, `only ${roots.length} model results on screen`);
  const problems = [];
  for (const r of roots) {
    const t = await textOf(page, `${r}-canon`, 500).catch(() => '(none)');
    if (t !== want) problems.push(`${r}-canon "${t}"`);
  }
  check(problems.length === 0, `wanted "${want}": ${problems.slice(0, 6).join('; ')}`);
});

// ---------------------------------------------------------------------------------------------
// Checks screen
async function checkItems() {
  const ids = (await testids(page, 'check-item-', 'view')).map((t) => t.slice('check-item-'.length));
  const out = [];
  for (const id of ids) out.push({ id, name: norm(await T(page, `check-item-${id}`).textContent()) });
  return out;
}

await promise('P-ui-18', 'checks screen: create, edit, copy, delete, import, export, restore starters all work and persist', async () => {
  await go(page, 'checks');
  const start = await checkItems();
  check(start.length >= 6, `only ${start.length} checks listed`);
  // create + edit (saved within 1 s, no Save button)
  await press(page, 'check-new');
  const created = await waitFor(async () => (await checkItems()).find((c) => !start.some((s) => s.id === c.id)), { message: 'a new check in the list' });
  S.myCheckId = created.id;
  await press(page, `check-item-${created.id}`);
  await (await see(page, 'check-name')).fill('My test check');
  await (await see(page, 'check-instructions')).fill('Flag every railing.');
  await sleep(1200);
  await (await see(page, 'check-instructions')).fill('Flag every railing and every card.');
  await sleep(1200);
  await waitFor(async () => norm(await T(page, `check-item-${created.id}`).textContent()).includes('My test check'), { message: 'the new name in the list' });
  // copy, then delete the copy
  const beforeCopy = await checkItems();
  await press(page, 'check-copy');
  const copy = await waitFor(async () => (await checkItems()).find((c) => !beforeCopy.some((s) => s.id === c.id)), { message: 'a copy in the list' });
  eq(copy.name, 'My test check (copy)', 'the copy\'s name ("<name> (copy)")');
  await press(page, `check-item-${copy.id}`);
  await press(page, 'check-delete');
  await press(page, 'confirm-delete');
  await waitFor(async () => !(await checkItems()).some((c) => c.id === copy.id), { message: 'the copy gone' });
  // export
  const dl = await download(page, 'checks-export');
  const file = path.join(OUT, 'p-ui-18-checks.json');
  await dl.saveAs(file);
  const exported = fs.readFileSync(file, 'utf8');
  const parsed = JSON.parse(exported);
  const problems = validate('S11-files.schema.json#/$defs/checksFile', parsed);
  check(problems.length === 0, `export does not match S11 checksFile: ${problems.join('; ')}`);
  check(parsed.checks.some((c) => c.name === 'My test check' && c.instructions === 'Flag every railing and every card.'), 'export lacks the edited check');
  check(!ALL_KEYS.some((k) => exported.includes(k)), 'export contains a key');
  // import (a name already in use gets " (2)")
  await T(page, 'checks-import').setInputFiles({
    name: 'more-checks.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ app: 'write-me-or-fight-me', kind: 'checks', version: 1, checks: [{ name: 'Imported check', instructions: 'Flag every door.' }, { name: 'My test check', instructions: 'Flag every bench.' }] })),
  }, { timeout: WAIT });
  await waitFor(async () => {
    const names = (await checkItems()).map((c) => c.name);
    return names.some((n) => n.includes('Imported check')) && names.some((n) => n.includes('My test check (2)'));
  }, { message: '"Imported check" and "My test check (2)" in the list' });
  // restore starters
  await press(page, 'check-item-starter-ai-tells');
  await press(page, 'check-delete');
  await press(page, 'confirm-delete');
  await waitFor(async () => !(await checkItems()).some((c) => c.id === 'starter-ai-tells'), { message: 'starter check deleted' });
  await press(page, 'checks-restore');
  await waitFor(async () => (await checkItems()).some((c) => c.id === 'starter-ai-tells' && c.name.includes('AI writing failure modes')), { message: 'starter check restored' });
  await sleep(1200);
  // persist
  await reload(page);
  await waitView(page, 'checks');
  const after = await checkItems();
  const names = after.map((c) => c.name);
  for (const want of ['My test check', 'Imported check', 'My test check (2)', ...STARTER_NAMES]) check(names.some((n) => n.includes(want)), `after reload "${want}" is missing`);
  check(!after.some((c) => c.id === copy.id), 'the deleted copy came back after reload');
  await press(page, `check-item-${S.myCheckId}`);
  eq(await T(page, 'check-instructions').inputValue({ timeout: WAIT }), 'Flag every railing and every card.', 'edited instructions after reload');
  S.checkNamesA = names;
  await shoot(page, OUT, 'p-ui-18-checks');
});

// ---------------------------------------------------------------------------------------------
// Saving and reloading
async function studioSnapshot() {
  await waitView(page, 'studio');
  const labels = await draftLabels(page);
  const drafts = {};
  for (const L of labels) drafts[L] = { title: await textOf(page, `draft-${L}-title`), text: await rawText(page, `draft-${L}-text`), status: await statusOf(page, `draft-${L}`) };
  const runs = {};
  for (const prefix of ['improvement-', 'critique-', 'checkresult-', 'compare-']) {
    for (const r of await runRoots(page, prefix)) runs[r] = { status: await statusOf(page, r), body: await rawText(page, `${r}-body`, 500).catch(() => '') };
  }
  await ensureOwnDraftBox(page);
  return { prompt: await T(page, 'prompt').inputValue(), own: await T(page, 'own-draft-text').inputValue(), drafts, runs };
}

await promise('P-ui-14', 'after reload, prompt, improvements, own draft, canon, checks, settings, sessions and results are back; a streaming run shows "Closed while running"', async () => {
  // settings typed, no button
  await go(page, 'settings');
  await (await see(page, 'maxtokens-openai')).fill('12345');
  await (await see(page, 'temperature-openai')).fill('0.7');
  await (await see(page, 'concurrency-xai')).fill('3');
  await sleep(1200);
  // a check edited with no button pressed
  await go(page, 'checks');
  const checkId = S.myCheckId || 'starter-wtf';
  await press(page, `check-item-${checkId}`);
  const newName = 'My test check v2';
  await (await see(page, 'check-name')).fill(newName);
  await sleep(1200);
  // canon edited less than a second before leaving the screen
  await go(page, 'canon');
  await press(page, `canon-view-${S.worldId}`);
  const box = await see(page, `canon-text-${S.worldId}`);
  await box.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' EDITED-14');
  await go(page, 'sessions');
  const sessionsBefore = (await testids(page, 'session-item-', 'view')).length;
  // the studio, then a run left streaming
  await go(page, 'studio');
  const before = await studioSnapshot();
  const labelsBefore = Object.keys(before.drafts);
  for (const p of PROVIDERS) mock.override({ task: 'draft', provider: p, respond: { hang: true } });
  await setChips(page, 'draft', PROVIDERS);
  await press(page, 'more-drafts');
  const fresh = await waitNewLabels(page, labelsBefore, 4);
  await waitFor(async () => {
    for (const L of fresh) if ((await statusOf(page, `draft-${L}`)) === 'running' && (await rawText(page, `draft-${L}-text`)).length > 0) return true;
    return false;
  }, { timeout: RUN_WAIT, message: 'a new draft streaming' });
  await reload(page);
  mock.clearOverrides();
  await waitView(page, 'studio');
  const problems = [];
  const after = await studioSnapshot();
  if (after.prompt !== before.prompt) problems.push('prompt changed');
  if (after.own !== before.own) problems.push('own-draft box changed');
  for (const [L, d] of Object.entries(before.drafts)) {
    const a = after.drafts[L];
    if (!a) problems.push(`draft-${L} missing`);
    else if (a.text !== d.text || a.title !== d.title || a.status !== d.status) problems.push(`draft-${L} changed`);
  }
  for (const [r, d] of Object.entries(before.runs)) {
    const a = after.runs[r];
    if (!a) problems.push(`${r} missing`);
    else if (a.body !== d.body || a.status !== d.status) problems.push(`${r} changed`);
  }
  for (const L of fresh) {
    const st = await statusOf(page, `draft-${L}`);
    const w = await textOf(page, `draft-${L}-warning`, 500).catch(() => '');
    if (st !== 'stopped' || !w.includes('Closed while running')) problems.push(`draft-${L} after reload: status ${st}, warning "${w}"`);
  }
  // settings, checks, canon, sessions
  await go(page, 'settings');
  for (const [id, v] of [['maxtokens-openai', '12345'], ['temperature-openai', '0.7'], ['concurrency-xai', '3']]) {
    const got = await T(page, id).inputValue({ timeout: WAIT }).catch(() => '(missing)');
    if (got !== v) problems.push(`${id} is "${got}"`);
  }
  await go(page, 'checks');
  if (!(await checkItems()).some((c) => c.name.includes(newName))) problems.push('check name edit lost');
  await go(page, 'canon');
  await press(page, `canon-view-${S.worldId}`);
  const canonText = await T(page, `canon-text-${S.worldId}`).inputValue({ timeout: WAIT });
  if (canonText !== `${CANON_WORLD_TEXT} EDITED-14`) problems.push(`canon edit lost (ends "${canonText.slice(-20)}")`);
  await press(page, `canon-save-${S.worldId}`).catch(() => {});
  await go(page, 'sessions');
  const sessionsAfter = (await testids(page, 'session-item-', 'view')).length;
  if (sessionsAfter !== sessionsBefore || sessionsAfter < 2) problems.push(`sessions ${sessionsBefore} before, ${sessionsAfter} after`);
  await go(page, 'studio');
  await shoot(page, OUT, 'p-ui-14-after-reload');
  check(problems.length === 0, problems.join('; '));
});

await promise('P-ui-27', 'an edit in the prompt box followed by a reload within 200 ms is still there', async () => {
  await go(page, 'studio');
  const text = `Prompt edit for P-ui-27 at ${Date.now()}`;
  await (await see(page, 'prompt')).fill(text);
  await sleep(100);
  await reload(page);
  await waitView(page, 'studio');
  eq(await T(page, 'prompt').inputValue({ timeout: WAIT }), text, 'prompt after reload');
});

// ---------------------------------------------------------------------------------------------
// Errors
await promise('P-ui-17', 'every error shown has a "what to do" sentence', async () => {
  await generate(PROMPTS.s3, [
    { task: 'draft', provider: 'anthropic', respond: { fixture: 'anthropic.broken' } },
    { task: 'draft', provider: 'openai', respond: { error: 'no_model' } },
    { task: 'draft', provider: 'gemini', respond: { error: 'stream.bad_key' } },
    { task: 'draft', provider: 'xai', respond: { error: 'credit' } },
  ]);
  const labels = await waitFor(async () => {
    const l = await draftLabels(page);
    return l.length === 4 ? l : null;
  }, { timeout: WAIT + 2000, message: 'four draft columns' });
  const who = await columnsByProvider(page, labels);
  const expected = {
    anthropic: ['The reply from Claude stopped before it was finished.', 'Press Run again. The text so far is kept below.'],
    openai: [/OpenAI doesn't have a model called \S+\./, 'Open Settings and press Test key to pick from the models your key can use.'],
    gemini: ["Gemini didn't accept the API key.", 'Open Settings, paste the Gemini key again and press Test key.'],
    xai: ['Grok says the account is out of credit or over its quota.', 'Add credit on the xAI billing page, then press Run again.'],
  };
  const problems = [];
  for (const L of labels) {
    const p = who[L];
    const st = await waitSettled(page, `draft-${L}`);
    if (st !== 'error') problems.push(`${p} status ${st}`);
    const t = await textOf(page, `draft-${L}-error`).catch(() => '(no error shown)');
    for (const part of expected[p] || []) if (!(typeof part === 'string' ? t.includes(part) : part.test(t))) problems.push(`${p} error lacks ${part}: "${t}"`);
    if (p === 'anthropic' && (await rawText(page, `draft-${L}-text`)) !== FIXTURE_TEXT) problems.push('broken stream did not keep the text so far');
  }
  // an action refused in plain words
  await selectDrafts(page, [labels[0]]);
  await press(page, 'compare');
  const ae = await textOf(page, 'action-error').catch(() => '(no action-error)');
  if (ae !== 'Pick at least two drafts to compare.') problems.push(`action-error "${ae}"`);
  // every error on screen, plus the key test error from P-ui-3
  const shown = await page.evaluate(() => [...document.querySelectorAll('[data-testid$="-error"]')]
    .filter((e) => e.offsetParent !== null && e.getAttribute('data-testid') !== 'canon-upload-error')
    .map((e) => ({ id: e.getAttribute('data-testid'), text: e.textContent.replace(/\s+/g, ' ').trim() })));
  if (S.keyError) shown.push({ id: 'key-result-xai', text: S.keyError });
  if (shown.length < 5) problems.push(`only ${shown.length} errors on screen`);
  for (const e of shown) if (!hasAction(e.text)) problems.push(`${e.id} has no what-to-do sentence: "${e.text}"`);
  await shoot(page, OUT, 'p-ui-17-errors');
  check(problems.length === 0, problems.join('; '));
});

// ---------------------------------------------------------------------------------------------
// Sessions screen
async function sessionRows() {
  const ids = (await testids(page, 'session-item-', 'view')).map((t) => t.slice('session-item-'.length));
  const out = [];
  for (const id of ids) out.push({ id, text: norm(await T(page, `session-item-${id}`).textContent()) });
  return out;
}

await promise('P-ui-19', 'sessions screen: open, rename, delete, export Markdown', async () => {
  await go(page, 'sessions');
  const rows = await sessionRows();
  const find = (part) => rows.find((r) => r.text.includes(part));
  const s1 = find(PROMPTS.s1);
  const s2 = find(PROMPTS.s2);
  const s3 = find(PROMPTS.s3);
  check(s1 && s2 && s3, `sessions listed: ${rows.map((r) => r.text).join(' | ')}`);
  check(rows.indexOf(s3) < rows.indexOf(s2) && rows.indexOf(s2) < rows.indexOf(s1), 'sessions are not newest first');
  check(/\b4 drafts\b/.test(s3.text), `session three row "${s3.text}" lacks "4 drafts"`);
  // open
  await press(page, `session-open-${s2.id}`);
  await waitView(page, 'studio');
  await waitFor(async () => (await rawText(page, 'draft-A-text')) === FIXTURE_TEXT && (await draftLabels(page)).length > 4, { message: 'session two open in the studio' });
  // export Markdown
  await go(page, 'sessions');
  const dl = await download(page, `session-export-${s2.id}`);
  const mdFile = path.join(OUT, 'p-ui-19-session.md');
  await dl.saveAs(mdFile);
  const md = fs.readFileSync(mdFile, 'utf8');
  check(md.includes(FIXTURE_TEXT), 'the Markdown lacks the draft text');
  check(md.includes('**Keep the railing.**'), 'the Markdown lacks the critique text');
  check(md.includes(PROMPTS.s2), 'the Markdown lacks the scene request');
  check(!ALL_KEYS.some((k) => md.includes(k)), 'the Markdown contains a key');
  // rename
  await press(page, `session-rename-${s1.id}`);
  const input = await see(page, 'session-title-input');
  await input.fill('Renamed scene one');
  await input.press('Enter');
  await waitFor(async () => norm(await T(page, `session-item-${s1.id}`).textContent()).includes('Renamed scene one'), { message: 'the new title in the list' });
  // delete
  await press(page, `session-delete-${s3.id}`);
  await press(page, 'confirm-delete');
  await waitFor(async () => (await T(page, `session-item-${s3.id}`).count()) === 0, { message: 'session three gone' });
  await sleep(1200);
  await reload(page);
  await waitView(page, 'sessions');
  const after = await sessionRows();
  check(after.some((r) => r.id === s1.id && r.text.includes('Renamed scene one')), 'rename lost after reload');
  check(!after.some((r) => r.id === s3.id), 'deleted session came back after reload');
  check(after.some((r) => r.id === s2.id), 'session two missing after reload');
  // open session two again for the rest of the run
  await press(page, `session-open-${s2.id}`);
  await waitView(page, 'studio');
  await shoot(page, OUT, 'p-ui-19-sessions');
});

// ---------------------------------------------------------------------------------------------
// Layout
await promise('P-css-1', 'at 390 px wide no page has horizontal scroll', async () => {
  const problems = [];
  await see(page, 'view');
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    for (const v of ['studio', 'canon', 'checks', 'sessions', 'settings']) {
      try {
        await go(page, v);
        if (v === 'canon' && S.worldId) await press(page, `canon-view-${S.worldId}`, 1000).catch(() => {});
        await sleep(300);
        const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bw: document.body.scrollWidth }));
        if (w.sw > w.cw || w.bw > w.cw) problems.push(`${v}: scrollWidth ${Math.max(w.sw, w.bw)} > ${w.cw}`);
        await shoot(page, OUT, `p-css-1-390-${v}`);
      } catch (e) {
        problems.push(`${v}: ${e.message}`);
      }
    }
  } finally {
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  check(problems.length === 0, problems.join('; '));
});

// ---------------------------------------------------------------------------------------------
// Second tab
async function dumpDb(p) {
  return p.evaluate(async () => {
    const list = indexedDB.databases ? await indexedDB.databases() : [];
    if (!list.some((d) => d.name === 'write-me-or-fight-me')) return null;
    return new Promise((resolve) => {
      const req = indexedDB.open('write-me-or-fight-me');
      req.onerror = () => resolve('cannot open');
      req.onsuccess = () => {
        const db = req.result;
        try {
          const all = db.transaction('records', 'readonly').objectStore('records').getAll();
          all.onsuccess = () => { db.close(); resolve(JSON.stringify(all.result)); };
          all.onerror = () => { db.close(); resolve('cannot read'); };
        } catch (e) {
          db.close();
          resolve(`cannot read: ${e.message}`);
        }
      };
    });
  });
}

await promise('P-ui-24', 'a second tab shows the already-open sentence and does nothing else', async () => {
  await go(page, 'studio');
  await sleep(1200);
  const dbBefore = await dumpDb(page);
  check(dbBefore && dbBefore.startsWith('['), 'could not read the saved records from the first tab');
  const n = network.length;
  const nProvider = mock.log.length;
  const tab2 = await ctxA.newPage();
  try {
    await openApp(tab2, base);
    const fatal = await see(tab2, 'fatal');
    eq(norm(await fatal.textContent()), SECOND_TAB, 'fatal text');
    await sleep(1500);
    await shoot(tab2, OUT, 'p-ui-24-second-tab');
    for (const id of ['prompt', 'key-input-anthropic', 'canon-upload', 'check-new', 'generate']) eq(await T(tab2, id).count(), 0, `${id} in the second tab`);
    eq(mock.log.length, nProvider, 'provider calls while the second tab opened');
    const tab2Requests = network.slice(n).filter((r) => !localOrigins.some((o) => r.url.startsWith(o)));
    check(tab2Requests.length === 0, `requests: ${tab2Requests.map((r) => r.url).join(', ')}`);
    eq(await dumpDb(page), dbBefore, 'saved records after the second tab opened');
  } finally {
    await tab2.close().catch(() => {});
  }
});

// ---------------------------------------------------------------------------------------------
// Backup, clear, restore
async function appSnapshot(p) {
  const was = page;
  page = p;
  try {
    const snap = {};
    await go(page, 'sessions');
    snap.sessions = (await sessionRows()).map((r) => r.text);
    await go(page, 'checks');
    snap.checks = (await checkItems()).map((c) => `${c.id}=${c.name}`).sort();
    await go(page, 'canon');
    snap.canon = [];
    for (const id of await canonIds()) snap.canon.push(`${await T(page, `canon-name-${id}`).inputValue()}|${await textOf(page, `canon-size-${id}`)}|${await T(page, `canon-on-${id}`).isChecked()}`);
    snap.canonTotal = await textOf(page, 'canon-total');
    await go(page, 'settings');
    snap.settings = {};
    for (const id of ['maxtokens-openai', 'temperature-openai', 'concurrency-xai', 'model-anthropic']) snap.settings[id] = await T(page, id).inputValue({ timeout: WAIT });
    await go(page, 'studio');
    snap.prompt = await T(page, 'prompt').inputValue({ timeout: WAIT });
    snap.drafts = [];
    for (const L of await draftLabels(page)) snap.drafts.push(`${L}|${await textOf(page, `draft-${L}-title`)}|${await rawText(page, `draft-${L}-text`)}`);
    return snap;
  } finally {
    page = was;
  }
}

let ctxB = null;
let pageB = null;
await promise('P-ui-15', 'Backup, then clear, then Restore gives back everything, and the backup file contains no key', async () => {
  await go(page, 'settings');
  const dl = await download(page, 'backup-download');
  const file = path.join(OUT, 'p-ui-15-backup.json');
  await dl.saveAs(file);
  const text = fs.readFileSync(file, 'utf8');
  for (const k of ALL_KEYS) check(!text.includes(k) && !text.includes(k.slice(0, -4)), 'the backup contains a key');
  const backup = JSON.parse(text);
  const problems = validate('S11-files.schema.json#/$defs/backup', backup);
  check(problems.length === 0, `backup does not match S11: ${problems.slice(0, 5).join('; ')}`);
  const snapA = await appSnapshot(page);
  // clear = a new browser context
  ctxB = await newContext('restored');
  pageB = await ctxB.newPage();
  await openApp(pageB, base);
  await waitView(pageB, 'settings');
  await T(pageB, 'backup-restore').setInputFiles(file, { timeout: WAIT });
  const confirm = await see(pageB, 'confirm-replace');
  check(/^Replace \d+ items$/.test(norm(await confirm.textContent())), `confirm button says "${norm(await confirm.textContent())}"`);
  await press(pageB, 'confirm-replace');
  const res = await textOf(pageB, 'import-result', WAIT + 2000);
  check(/^Added \d+, replaced \d+\.$/.test(res), `import-result "${res}"`);
  await sleep(1200);
  await reload(pageB);
  await waitView(pageB, 'settings').catch(() => {});
  const snapB = await appSnapshot(pageB);
  const diffs = Object.keys(snapA).filter((k) => JSON.stringify(snapA[k]) !== JSON.stringify(snapB[k]));
  check(diffs.length === 0, `differs after restore: ${diffs.map((k) => `${k}: ${JSON.stringify(snapA[k]).slice(0, 120)} vs ${JSON.stringify(snapB[k]).slice(0, 120)}`).join('; ')}`);
  for (const p of PROVIDERS) {
    const saved = (await T(pageB, `key-saved-${p}`).count()) ? norm(await T(pageB, `key-saved-${p}`).textContent()) : '';
    check(!saved.includes(KEYS[p].slice(-4)), `a ${p} key appeared in the cleared browser after the restore`);
  }
  await shoot(pageB, OUT, 'p-ui-15-restored');
});

await promise('P-ui-26', 'Backup, clear, Restore gives six starter checks, not twelve', async () => {
  check(pageB, 'P-ui-15 did not restore');
  const was = page;
  page = pageB;
  try {
    await go(page, 'checks');
    const items = await checkItems();
    for (const name of STARTER_NAMES) eq(items.filter((c) => c.name === name).length, 1, `checks named "${name}"`);
    const starters = items.filter((c) => STARTER_NAMES.includes(c.name));
    eq(starters.length, 6, 'starter checks');
  } finally {
    page = was;
  }
});

// ---------------------------------------------------------------------------------------------
// Save failure (a browser whose storage refuses writes after the app has started)
await promise('P-ui-25', 'when saving fails, save-status shows the save-failure sentence', async () => {
  const ctxC = await newContext('save-fails');
  await ctxC.addInitScript(() => {
    for (const name of ['put', 'add']) {
      const orig = IDBObjectStore.prototype[name];
      IDBObjectStore.prototype[name] = function (...args) {
        if (window.__failSaves) throw new DOMException('Test storage is full', 'QuotaExceededError');
        return orig.apply(this, args);
      };
    }
  });
  const pc = await ctxC.newPage();
  const was = page;
  page = pc;
  try {
    await openApp(page, base);
    await waitView(page, 'settings');
    await go(page, 'studio');
    await page.evaluate(() => { window.__failSaves = true; });
    await (await see(page, 'prompt')).fill('This edit cannot be saved.');
    const t = await waitFor(async () => {
      const s = await textOf(page, 'save-status');
      return s.includes("Couldn't save") ? s : null;
    }, { timeout: WAIT + 2000, message: 'save-status showing the failure' });
    eq(t, `Couldn't save: Test storage is full. ${SAVE_FAIL_END}`, 'save-status');
    await shoot(page, OUT, 'p-ui-25-save-failed');
  } finally {
    page = was;
  }
});

// ---------------------------------------------------------------------------------------------
// Over the whole run
await promise('P-ui-16', 'no request leaves the page except to the four provider hosts and the local server, and only after a button press', async () => {
  const hosts = Object.values(HOSTS);
  const bad = [];
  const early = [];
  for (const r of network) {
    let u;
    try { u = new URL(r.url); } catch { bad.push(r.url); continue; }
    if (u.protocol === 'data:' || u.protocol === 'blob:') continue;
    if (localOrigins.includes(u.origin)) continue;
    if (u.protocol === 'https:' && hosts.includes(u.hostname)) {
      if (r.pressed === false) early.push(`${r.method} ${r.url}`);
      continue;
    }
    bad.push(r.url);
  }
  check(mock.log.length > 0, 'no provider request was seen at all');
  check(bad.length === 0, `requests to other places: ${[...new Set(bad)].slice(0, 5).join(', ')}`);
  check(early.length === 0, `provider requests with no action-button press since the page loaded (nav links, chip toggles and checkboxes do not count): ${early.slice(0, 5).join(', ')}`);
});

await promise('P-ui-28', 'over the whole e2e run, no console message contains any test key', async () => {
  const leaks = consoleLines.filter((l) => ALL_KEYS.some((k) => l.includes(k) || l.includes(k.slice(0, -4))));
  check(mock.log.some((r) => ALL_KEYS.includes(r.key)), 'no call carried a test key, so the console check proves nothing');
  check(leaks.length === 0, `console lines with a key: ${leaks.slice(0, 3).join(' | ')}`);
});

// ---------------------------------------------------------------------------------------------
// Report
fs.writeFileSync(path.join(OUT, 'console.log'), consoleLines.join('\n'));
fs.writeFileSync(path.join(OUT, 'network.log'), network.map((r) => `${r.context} ${r.method} ${r.url} pressed=${r.pressed}`).join('\n'));
for (const id of ALL_IDS) if (!results.some((r) => r.id === id)) { results.push({ id, ok: false }); console.log(`FAIL ${id}: not run`); }
for (const p of setupProblems) console.log(`FAIL setup: ${p}`);
const failed = results.filter((r) => !r.ok).length + setupProblems.length;
console.log(`\n${results.length - results.filter((r) => !r.ok).length} passed, ${results.filter((r) => !r.ok).length} failed (${results.length} promises)${setupProblems.length ? `, plus ${setupProblems.length} setup failure(s)` : ''}`);

await Promise.race([(async () => {
  for (const c of contexts) await c.close().catch(() => {});
  await browser.close().catch(() => {});
  await mock.stop();
  await new Promise((r) => { try { app.server.closeAllConnections?.(); app.server.close(() => r()); } catch { r(); } setTimeout(r, 1000); });
})(), sleep(8000)]);
process.exitCode = failed ? 1 : 0;
process.stdout.write('', () => process.exit(failed ? 1 : 0));
