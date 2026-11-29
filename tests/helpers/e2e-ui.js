// E2E helper: finds things only by the data-testids and labels in plan/06b-ui-contract.md.
export const WAIT = 3000; // a missing element fails fast
export const RUN_WAIT = 12000; // a model run (streamed with small delays) has this long to finish

export const LABELS = { anthropic: 'Claude', openai: 'OpenAI', gemini: 'Gemini', xai: 'Grok' };
export const COMPANIES = { anthropic: 'Anthropic', openai: 'OpenAI', gemini: 'Google', xai: 'xAI' };
export const PROVIDERS = ['anthropic', 'openai', 'gemini', 'xai'];
export const STATUS_TEXT = { queued: 'Waiting', running: 'Writing…', complete: 'Done', cut_off: 'Cut off', blocked: 'Blocked', stopped: 'Stopped', error: 'Failed' };
export const LIVE = ['queued', 'running'];

const pageState = new WeakMap(); // page -> { pressed: boolean }
export const stateOf = (page) => {
  if (!pageState.has(page)) pageState.set(page, { pressed: false });
  return pageState.get(page);
};

export const sel = (id) => `[data-testid="${id}"]`;
export const T = (page, id) => page.locator(sel(id));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
export const fmt = (n) => Number(n).toLocaleString('en-US');
export const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function openApp(page, base, hash = '') {
  stateOf(page).pressed = false;
  await page.goto(`${base}/${hash}`, { waitUntil: 'domcontentloaded', timeout: 10000 });
}

export async function reload(page) {
  stateOf(page).pressed = false;
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 10000 });
}

// For P-ui-16 only action buttons count as a press: nav links, chip toggles, checkboxes, list rows
// and findings are clicked without marking the page as pressed.
const NOT_ACTION = /^nav-|-chip-|^check-item-|^select-draft-|^check-pick-|^canon-on-|^revise-pick-|^blind$|^remember-keys$|^finding-/;
export const isActionButton = (id) => !NOT_ACTION.test(id);

// A click on a control by the person (a press, for P-ui-16, only when it is an action button).
export async function press(page, id, timeout = WAIT) {
  const loc = T(page, id).first();
  await loc.waitFor({ state: 'visible', timeout });
  if (isActionButton(id)) stateOf(page).pressed = true;
  await loc.click({ timeout });
}

export async function see(page, id, timeout = WAIT) {
  const loc = T(page, id).first();
  await loc.waitFor({ state: 'visible', timeout });
  return loc;
}

export async function textOf(page, id, timeout = WAIT) {
  const loc = await see(page, id, timeout);
  return norm(await loc.textContent());
}

export async function rawText(page, id, timeout = WAIT) {
  const loc = T(page, id).first();
  await loc.waitFor({ state: 'attached', timeout });
  return (await loc.textContent()) ?? '';
}

export async function waitView(page, name, timeout = WAIT) {
  await page.waitForSelector(`${sel('view')}[data-view="${name}"]`, { timeout });
}

export async function go(page, view, timeout = WAIT) {
  await press(page, `nav-${view}`, timeout);
  await waitView(page, view, timeout);
}

export async function waitFor(fn, { timeout = WAIT, interval = 80, message = 'condition' } = {}) {
  const t0 = Date.now();
  let last;
  for (;;) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    if (Date.now() - t0 > timeout) throw new Error(`timed out after ${timeout} ms waiting for ${message}${last instanceof Error ? ` (${last.message})` : ''}`);
    await sleep(interval);
  }
}

// Every data-testid under the scope element (or the whole page) that starts with prefix.
export async function testids(page, prefix, scopeId = null) {
  return page.evaluate(({ prefix, scopeId }) => {
    const scope = scopeId ? document.querySelector(`[data-testid="${scopeId}"]`) : document;
    if (!scope) return [];
    return [...scope.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid')).filter((t) => t.startsWith(prefix));
  }, { prefix, scopeId });
}

// Run roots: testids X (starting with prefix) whose element holds its own X-status.
export async function runRoots(page, prefix, scopeId = 'view') {
  return page.evaluate(({ prefix, scopeId }) => {
    const scope = scopeId ? document.querySelector(`[data-testid="${scopeId}"]`) : document;
    if (!scope) return [];
    return [...scope.querySelectorAll('[data-testid]')]
      .filter((e) => {
        const t = e.getAttribute('data-testid');
        return t.startsWith(prefix) && e.querySelector(`[data-testid="${CSS.escape(t + '-status')}"]`);
      })
      .map((e) => e.getAttribute('data-testid'));
  }, { prefix, scopeId });
}

export async function draftLabels(page) {
  const ids = await testids(page, 'draft-', 'view');
  return ids.map((t) => t.match(/^draft-([A-Z]+)$/)).filter(Boolean).map((m) => m[1]);
}

export async function statusOf(page, root) {
  // Run parts are inside the element whose testid is X (06b), so X-status is looked up inside X.
  return page.evaluate((root) => {
    const box = document.querySelector(`[data-testid="${CSS.escape(root)}"]`);
    const el = box && box.querySelector(`[data-testid="${CSS.escape(root + '-status')}"]`);
    return el ? el.getAttribute('data-status') : null;
  }, root);
}

export async function waitStatus(page, root, wanted, timeout = RUN_WAIT) {
  const set = [].concat(wanted);
  let last = null;
  try {
    await waitFor(async () => {
      last = await statusOf(page, root);
      return set.includes(last);
    }, { timeout, message: `${root} status ${set.join('/')}` });
  } catch {
    throw new Error(`${root}-status stayed "${last}" (wanted ${set.join(' or ')})`);
  }
  return last;
}

export const waitSettled = (page, root, timeout = RUN_WAIT) => waitStatus(page, root, ['complete', 'cut_off', 'blocked', 'stopped', 'error'], timeout);

export async function waitNewRoots(page, prefix, scopeId, before, count = 1, timeout = WAIT + 2000) {
  return waitFor(async () => {
    const now = await runRoots(page, prefix, scopeId);
    const fresh = now.filter((r) => !before.includes(r));
    return fresh.length >= count ? fresh : null;
  }, { timeout, message: `${count} new ${prefix}… result(s) in ${scopeId}` });
}

export async function waitNewLabels(page, before, count, timeout = WAIT + 2000) {
  return waitFor(async () => {
    const now = await draftLabels(page);
    const fresh = now.filter((l) => !before.includes(l));
    return fresh.length >= count ? fresh : null;
  }, { timeout, message: `${count} new draft column(s)` });
}

export function providerOfTitle(title) {
  if (/·\s*Me\s*$/.test(title)) return 'me';
  for (const [p, l] of Object.entries(LABELS)) if (new RegExp(`·\\s*${l}\\b`).test(title)) return p;
  return null;
}

export async function columnsByProvider(page, labels) {
  const out = {};
  for (const L of labels) out[L] = providerOfTitle(await textOf(page, `draft-${L}-title`));
  return out;
}

export async function setChips(page, kind, providers) {
  for (const p of PROVIDERS) {
    const loc = await see(page, `${kind}-chip-${p}`);
    const want = providers.includes(p) ? 'true' : 'false';
    if ((await loc.getAttribute('aria-pressed')) !== want) {
      // a chip toggle is not an action button (P-ui-16)
      await loc.click({ timeout: WAIT });
      await waitFor(async () => (await loc.getAttribute('aria-pressed')) === want, { message: `${kind}-chip-${p} aria-pressed=${want}` });
    }
  }
}

export async function setChecked(page, id, on) {
  const loc = await see(page, id);
  // a checkbox is not an action button (P-ui-16)
  await loc.setChecked(on, { timeout: WAIT });
}

export async function selectDrafts(page, labels) {
  for (const L of await draftLabels(page)) {
    if (await T(page, `select-draft-${L}`).count()) await setChecked(page, `select-draft-${L}`, labels.includes(L));
  }
  for (const L of labels) await see(page, `select-draft-${L}`);
}

export async function pickChecks(page, checkIds) {
  const ids = (await testids(page, 'check-pick-', 'view')).map((t) => t.slice('check-pick-'.length));
  for (const id of ids) await setChecked(page, `check-pick-${id}`, checkIds.includes(id));
  for (const id of checkIds) await see(page, `check-pick-${id}`);
}

export async function ensureOwnDraftBox(page) {
  if (!(await T(page, 'own-draft-text').first().isVisible().catch(() => false))) await press(page, 'own-draft-open');
  return see(page, 'own-draft-text');
}

export async function download(page, id, timeout = WAIT) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: timeout + 2000 }), press(page, id, timeout)]);
  return dl;
}

export async function shoot(page, dir, name) {
  try {
    await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true, timeout: 5000 });
  } catch {}
}
