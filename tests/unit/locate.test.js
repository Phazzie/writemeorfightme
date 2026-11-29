import test from 'node:test';
import assert from 'node:assert/strict';
import { locateQuote } from '../../public/js/locate.js';
import { assertValid } from '../helpers/schema.js';
import { DRAFT as LONG_DRAFT } from '../helpers/prompts-draft.js';

const RESULT = 'S9-locate.schema.json#/$defs/result';

function locate(quote, draft) {
  const r = locateQuote(quote, draft);
  assertValid(assert, RESULT, r);
  return r;
}

const D = 'He leaned on the railing.\n\n“Don’t,” she said—quietly… “Not here.”\n\nThe gift-card  receipts were\nfolded twice.';

test('P-locate-1: an exact quote returns its exact position and exact: true', () => {
  for (const quote of ['she said—quietly', 'He leaned on the railing', 'receipts were\nfolded twice.', 'Don’t,” she said']) {
    const start = D.indexOf(quote);
    assert.ok(start >= 0);
    assert.deepEqual(locate(quote, D), { found: true, start, end: start + quote.length, exact: true, count: 1 }, JSON.stringify(quote));
  }
});

test('P-locate-2: curly/straight quotes, dash forms, ... vs … and whitespace differences still match, and draft.slice(start,end) is the draft’s own wording', () => {
  const D2 = 'She said "wait..." and -- after a beat -- left. It\'s fine.';
  const cases = [
    // [quote, draft, the draft's own wording of that passage]
    ['Don\'t," she said--quietly... "Not here', D, 'Don’t,” she said—quietly… “Not here'],
    ['she said-quietly', D, 'she said—quietly'],
    ['she said–quietly', D, 'she said—quietly'],
    ['she said--quietly', D, 'she said—quietly'],
    ['quietly... “Not here', D, 'quietly… “Not here'],
    ['The gift-card receipts were folded twice', D, 'The gift-card  receipts were\nfolded twice'],
    ['railing.  “Don’t,” she', D, 'railing.\n\n“Don’t,” she'],
    ['The gift—card receipts', D, 'The gift-card  receipts'],
    ['said “wait…” and — after a beat — left', D2, 'said "wait..." and -- after a beat -- left'],
    ['left. It’s fine', D2, 'left. It\'s fine'],
    // Quotation marks or ellipsis at the ends of the quote that the draft doesn't have there.
    ['“The gift-card receipts were folded twice.”', D, 'The gift-card  receipts were\nfolded twice.'],
    ['"He leaned on the railing..."', D, 'He leaned on the railing'],
    ['…after a beat', D2, 'after a beat'],
  ];
  for (const [quote, draft, own] of cases) {
    const r = locate(quote, draft);
    const start = draft.indexOf(own);
    assert.ok(start >= 0, 'test setup');
    assert.deepEqual(r, { found: true, start, end: start + own.length, exact: false, count: 1 }, `quote ${JSON.stringify(quote)}`);
    assert.equal(draft.slice(r.start, r.end), own);
  }
});

test('P-locate-3: a quote with one word changed, or a different case, is not found', () => {
  const draft = 'She paid forty dollars for the four cards, and he counted them twice.';
  for (const quote of [
    'She paid fifty dollars for the four cards',
    'paid forty dollars to the four cards',
    'he counted them three times',
    'she paid forty dollars',
    'SHE PAID FORTY DOLLARS',
    'He counted them twice',
  ]) {
    assert.deepEqual(locate(quote, draft), { found: false }, JSON.stringify(quote));
  }
});

test('P-locate-4: an empty or 2-character quote is not found', () => {
  const draft = 'ab cd ef. ab… "ab" -- ok';
  for (const quote of ['', 'ab', 'ok', '"ab"', '“ab”', '...', '…', '  ', '…ab...']) {
    assert.deepEqual(locate(quote, draft), { found: false }, JSON.stringify(quote));
  }
});

test('P-locate-5: a quote found twice returns the first and count: 2', () => {
  const d1 = 'He counted the cards twice. Then he counted the cards twice more.';
  assert.deepEqual(locate('counted the cards twice', d1), { found: true, start: 3, end: 26, exact: true, count: 2 });
  const d2 = '“Two hundred,” he said. Later: "Two hundred," he said again.';
  const r = locate('"Two hundred," he said', d2);
  assert.equal(r.found, true);
  assert.equal(r.count, 2);
  assert.equal(r.start, d2.indexOf('Two hundred'));
  assert.equal(d2.slice(r.start, r.end), 'Two hundred,” he said');
});

// ---- P-locate-6: property test -------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The S9 equivalence, used only to pick passages that occur once in the draft.
const norm = (s) =>
  s.replace(/\s+/g, ' ').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\.\.\./g, '…').replace(/--|[—–]/g, '-');

function occurrences(hay, needle) {
  let n = 0;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) n++;
  return n;
}

const QUOTE_OR_ELLIPSIS = /["'“”‘’….]/;

// Light re-punctuation: only the S9 allowed differences.
function repunctuate(passage, rnd) {
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  let out = '';
  let i = 0;
  while (i < passage.length) {
    const c = passage[i];
    const ws = /^\s+/.exec(passage.slice(i));
    if (ws) {
      out += rnd() < 0.2 ? pick([' ', '  ', '\n', '\n\n', '\t', ' \n ', '\r\n']) : ws[0];
      i += ws[0].length;
    } else if (passage.startsWith('...', i)) {
      out += rnd() < 0.5 ? '…' : '...';
      i += 3;
    } else if (passage.startsWith('--', i)) {
      out += rnd() < 0.5 ? pick(['—', '–', '-']) : '--';
      i += 2;
    } else {
      if (c === '“' || c === '”') out += rnd() < 0.5 ? '"' : c;
      else if (c === '‘' || c === '’') out += rnd() < 0.5 ? "'" : c;
      else if (c === '"') out += rnd() < 0.5 ? pick(['“', '”']) : c;
      else if (c === "'") out += rnd() < 0.5 ? pick(['‘', '’']) : c;
      else if (c === '—' || c === '–') out += rnd() < 0.5 ? pick(['-', '--', '–', '—'].filter((x) => x !== c)) : c;
      else if (c === '-') out += rnd() < 0.2 ? pick(['—', '–', '--']) : c;
      else if (c === '…') out += rnd() < 0.5 ? '...' : c;
      else out += c;
      i += 1;
    }
  }
  return out;
}

test('P-locate-6: for 500 random passages cut from a real draft and lightly re-punctuated, every one is found at its true position (property test)', () => {
  const draft = LONG_DRAFT;
  assert.ok(draft.split(/\s+/).length >= 1900, 'the draft is about 2,000 words');
  const rnd = mulberry32(20261129);
  // Word cores: each whitespace-separated token trimmed to its first and last letter or digit.
  const cores = [];
  for (const m of draft.matchAll(/\S+/g)) {
    const core = /[\p{L}\p{N}](?:.*[\p{L}\p{N}])?/u.exec(m[0]);
    if (core) cores.push({ start: m.index + core.index, end: m.index + core.index + core[0].length });
  }
  const normDraft = norm(draft);
  let accepted = 0;
  let attempts = 0;
  const failures = [];
  while (accepted < 500) {
    assert.ok(++attempts < 20000, 'could not pick enough unique passages');
    const words = 3 + Math.floor(rnd() * 28); // 3 to 30 words, as S8 asks of quotes
    const first = Math.floor(rnd() * (cores.length - words));
    const start = cores[first].start;
    const end = cores[first + words - 1].end;
    const passage = draft.slice(start, end);
    if (occurrences(normDraft, norm(passage)) !== 1) continue; // its true position must be unambiguous
    accepted++;
    let quote = repunctuate(passage, rnd);
    if (quote === passage && rnd() < 0.9) quote = quote.replace(/\s+/, '  ');
    // Sometimes add quotation marks or an ellipsis at the ends that the draft doesn't have there.
    if (rnd() < 0.25 && !QUOTE_OR_ELLIPSIS.test(draft[start - 1] || '')) quote = ['"', '“', '…', '...', "'", '‘'][Math.floor(rnd() * 6)] + quote;
    if (rnd() < 0.25 && !QUOTE_OR_ELLIPSIS.test(draft[end] || '')) quote += ['"', '”', '…', '...', "'", '’'][Math.floor(rnd() * 6)];
    const want = { found: true, start, end, exact: quote === passage, count: 1 };
    let got;
    try {
      got = locateQuote(quote, draft);
    } catch (err) {
      got = { threw: err.message };
    }
    try {
      assert.deepEqual(got, want);
    } catch {
      failures.push({ quote, want, got });
    }
  }
  assert.equal(failures.length, 0, `${failures.length} of 500 passages not found at their true position; first: ${JSON.stringify(failures[0])}`);
});
