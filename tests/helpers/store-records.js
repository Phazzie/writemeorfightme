// Test helper: sample S4 records (all valid against contracts/S4-workspace.schema.json).
export const T0 = '2026-11-29T10:00:00.000Z';
export const T1 = '2026-11-29T10:05:00.000Z';

export const DEFAULT_MODELS = {
  anthropic: 'claude-opus-5-5',
  openai: 'gpt-6-astra',
  gemini: 'gemini-pro-latest',
  xai: 'grok-4.7',
};
export const LABELS = { anthropic: 'Claude', openai: 'OpenAI', gemini: 'Gemini', xai: 'Grok' };
export const ALL_PROVIDERS = ['anthropic', 'openai', 'gemini', 'xai'];

export function makeSettings(over = {}) {
  const providers = {};
  for (const p of ALL_PROVIDERS) {
    providers[p] = { model: DEFAULT_MODELS[p], models: [], effort: '', temperature: null, maxTokens: 32000, concurrency: 2, ...(over.providers?.[p] || {}) };
  }
  return {
    id: 'settings',
    kind: 'settings',
    providers,
    studio: {
      draftWith: [...ALL_PROVIDERS],
      improveWith: [...ALL_PROVIDERS],
      blindCompare: true,
      openSessionId: null,
      reviewWith: [...ALL_PROVIDERS],
      ...(over.studio || {}),
    },
  };
}

export function makePrompt(over = {}) {
  return { id: 'prompt', kind: 'prompt', text: '', previous: null, updatedAt: T0, improvements: [], ownDraft: '', ...over };
}

export function makeCanon(over = {}) {
  return {
    id: 'canonDoc01',
    kind: 'canon',
    name: 'Canon',
    text: 'Canon text.',
    on: true,
    fileName: 'canon.md',
    addedAt: T0,
    updatedAt: T0,
    order: 0,
    ...over,
  };
}

export function makeCheck(over = {}) {
  return {
    id: 'checkAbc01',
    kind: 'check',
    name: 'Flattening',
    instructions: 'Find every place where the draft replaces how something works with what it is called.',
    starter: false,
    createdAt: T0,
    updatedAt: T0,
    ...over,
  };
}

export function makeRun(over = {}) {
  const provider = over.provider || 'anthropic';
  return {
    id: 'run0000001',
    provider,
    model: DEFAULT_MODELS[provider],
    status: 'complete',
    text: 'Some text.',
    warning: null,
    usage: { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 },
    servedModel: DEFAULT_MODELS[provider],
    ms: 1200,
    startedAt: T0,
    canonSent: [],
    stopReason: 'end_turn',
    ...over,
  };
}

export function modelDraft({ id, label, run, critiques = [], checks = [], ...rest }) {
  return { id, label, author: { type: 'model', provider: run.provider, model: run.model }, text: run.text, run, critiques, checks, ...rest };
}

export function ownDraft({ id, label, text, critiques = [], checks = [] }) {
  return { id, label, author: { type: 'me' }, text, critiques, checks };
}

export function makeSession(over = {}) {
  return {
    id: 'session001',
    kind: 'session',
    title: 'A session',
    prompt: 'Write the scene.',
    createdAt: T0,
    updatedAt: T0,
    drafts: [],
    compares: [],
    nextLabelIndex: 0,
    ...over,
  };
}

// A session using every place a run can live: a model draft with a critique and a check result,
// my own draft, and a comparison.
export function richSession(over = {}) {
  const draftText = 'The cat sat on the mat. Rain fell on the roof.';
  const runA = makeRun({ id: 'runDraftA1', provider: 'anthropic', text: draftText });
  const crit = makeRun({ id: 'runCritA01', provider: 'openai', text: '**Strong** opening.\n\n- Fix the ending.' });
  const checkRun = makeRun({ id: 'runCheckA1', provider: 'gemini', text: '{"verdict":"minor","summary":"One problem.","findings":[]}' });
  const parsed = {
    ok: true,
    verdict: 'minor',
    summary: 'Two problems and a gap.',
    findings: [
      { quote: 'The cat sat on the mat.', issue: 'Too plain.', fix: 'Add a detail.', severity: 'low' },
      { quote: 'A dog barked twice.', issue: 'Not in the draft.', fix: 'Remove it.', severity: 'high' },
      { quote: '', issue: 'No weather.', fix: 'Mention the storm.', severity: 'medium' },
    ],
  };
  const located = [{ found: true, start: 0, end: 23, exact: true, count: 1 }, { found: false }, { found: false }];
  const checkResult = { id: 'chkResA01', checkId: 'checkAbc01', checkName: 'Flattening', checkInstructions: 'Find flattening.', run: checkRun, parsed, located };
  const draftA = modelDraft({ id: 'draftA0001', label: 'A', run: runA, critiques: [crit], checks: [checkResult] });
  const draftB = ownDraft({ id: 'draftB0001', label: 'B', text: 'My own version of the scene.' });
  const cmpRun = makeRun({ id: 'runCompar1', provider: 'xai', text: 'Draft A is stronger.' });
  return makeSession({
    id: 'sessionRich1',
    title: 'The Gift-Card Scene',
    prompt: 'Write the gift-card scene.',
    drafts: [draftA, draftB],
    compares: [{ blind: true, draftIds: ['draftA0001', 'draftB0001'], run: cmpRun }],
    nextLabelIndex: 2,
    ...over,
  });
}
