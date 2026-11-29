import test from 'node:test';
import assert from 'node:assert/strict';
import { readFindings } from '../../public/js/findings.js';
import { planMessage } from '../helpers/prompts-wording.js';
import { assertValid } from '../helpers/schema.js';

const RESULT = 'S8-findings.schema.json#/$defs/result';
const UNREADABLE = planMessage('check reply unreadable');

const REPLY = {
  verdict: 'major',
  summary: 'The money mechanism is flattened into a label.',
  findings: [
    { quote: '“Two hundred,” Immanuel said', issue: 'The amount is never shown changing hands.', fix: 'Show Dell counting the cards.', severity: 'high' },
    { quote: 'and that was that', issue: 'Buttons the scene.', fix: 'Cut the line.', severity: 'low' },
  ],
};
const PLAIN = JSON.stringify(REPLY, null, 2);

test('P-findings-1: plain JSON, fenced JSON, and JSON with words before and after all give the same result', () => {
  const variants = {
    plain: PLAIN,
    compact: JSON.stringify(REPLY),
    fencedJson: '```json\n' + PLAIN + '\n```',
    fencedBare: '```\n' + PLAIN + '\n```',
    words: 'Here is the check result:\n\n' + PLAIN + '\n\nLet me know if you want more detail.',
    wordsAndFence: 'Sure. Here it is:\n```json\n' + PLAIN + '\n```\nThat is all.',
  };
  const base = readFindings(variants.plain);
  assert.equal(base.ok, true);
  assert.equal(base.verdict, 'major');
  assert.equal(base.summary, REPLY.summary);
  assert.deepEqual(base.findings, REPLY.findings);
  for (const [name, text] of Object.entries(variants)) {
    assert.deepEqual(readFindings(text), base, `${name} gives the same result as plain JSON`);
  }
});

test('P-findings-2: quotes are returned byte for byte, including curly quotes and escaped characters', () => {
  const quotes = [
    '“Two hundred,” Immanuel said — and that was that…',
    'Don’t ‘count’ them twice',
    'he said "{" twice and \\ backslash',
    'line one\nline two\ttabbed',
    'emoji 👩‍👩‍👧 and é and   separator',
    '  two leading spaces and one trailing ',
  ];
  const reply = {
    verdict: 'minor',
    summary: 'Some issues.',
    findings: quotes.map((quote, i) => ({ quote, issue: `Issue ${i}`, fix: `Fix ${i}`, severity: 'medium' })),
  };
  // JSON.stringify escapes \" \\ \n \t; also write one with \u escapes for non-ASCII.
  const asciiEscaped = JSON.stringify(reply).replace(/[\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  for (const text of [JSON.stringify(reply), asciiEscaped, 'Result:\n```json\n' + JSON.stringify(reply, null, 1) + '\n```']) {
    const out = readFindings(text);
    assert.equal(out.ok, true);
    assert.deepEqual(out.findings.map((f) => f.quote), quotes);
  }
});

test('P-findings-3: verdict and severity words map as in S8; unknown verdict sets verdictGuessed', () => {
  const one = (verdict, severity, extra = {}) => {
    const f = { quote: 'counted the cards twice', issue: 'x', fix: 'y' };
    if (severity !== undefined) f.severity = severity;
    const r = { summary: 's', findings: [f], ...extra };
    if (verdict !== undefined) r.verdict = verdict;
    return JSON.stringify(r);
  };
  const verdicts = { pass: 'pass', clean: 'pass', ok: 'pass', minor: 'minor', some: 'minor', major: 'major', significant: 'major', fail: 'fail', failed: 'fail' };
  for (const [word, want] of Object.entries(verdicts)) {
    const out = readFindings(one(word, 'high'));
    assert.equal(out.ok, true, word);
    assert.equal(out.verdict, want, `verdict "${word}" -> ${want}`);
    assert.notEqual(out.verdictGuessed, true, `verdict "${word}" is not guessed`);
  }
  const severities = { high: 'high', critical: 'high', major: 'high', severe: 'high', medium: 'medium', moderate: 'medium', low: 'low', minor: 'low', nit: 'low', whatever: 'medium' };
  for (const [word, want] of Object.entries(severities)) {
    const out = readFindings(one('major', word));
    assert.equal(out.findings[0].severity, want, `severity "${word}" -> ${want}`);
  }
  assert.equal(readFindings(one('major', undefined)).findings[0].severity, 'medium', 'missing severity -> medium');

  // Words are matched ignoring case (findings.js Details).
  for (const [word, want] of Object.entries({ PASS: 'pass', Clean: 'pass', OK: 'pass', Minor: 'minor', MAJOR: 'major', Significant: 'major', FAIL: 'fail', Failed: 'fail' })) {
    const out = readFindings(one(word, 'low'));
    assert.equal(out.verdict, want, `verdict "${word}" -> ${want}`);
    assert.notEqual(out.verdictGuessed, true, `verdict "${word}" is not guessed`);
  }
  for (const [word, want] of Object.entries({ High: 'high', CRITICAL: 'high', Major: 'high', Severe: 'high', MEDIUM: 'medium', Moderate: 'medium', Low: 'low', MINOR: 'low', Nit: 'low' })) {
    assert.equal(readFindings(one('major', word)).findings[0].severity, want, `severity "${word}" -> ${want}`);
  }

  // Unknown or missing verdict: minor if any findings, else pass, and verdictGuessed true.
  for (const v of ['excellent', undefined]) {
    const withFindings = readFindings(one(v, 'low'));
    assert.equal(withFindings.verdict, 'minor', `verdict ${v} with findings -> minor`);
    assert.equal(withFindings.verdictGuessed, true);
    const r = { summary: 'Looks fine.', findings: [] };
    if (v !== undefined) r.verdict = v;
    const none = readFindings(JSON.stringify(r));
    assert.equal(none.verdict, 'pass', `verdict ${v} with no findings -> pass`);
    assert.equal(none.verdictGuessed, true);
  }
});

const NO_OBJECT = [
  '',
  'I could not find any problems with this draft.',
  'The draft uses {braces} and [brackets] but no JSON.',
  '```\nno json here\n```',
  '{"verdict": "pass", "summary": "cut off", "findings": [',
  '[1, 2, 3]',
  '"just a string"',
  'null',
  // A JSON object with no findings array is not readable either.
  '{"verdict":"pass"}',
  'Result: {"verdict": "pass", "summary": "Fine."}',
];

test('P-findings-4: a reply with no JSON object (or an object with no findings array) gives ok:false and never a finding', () => {
  for (const text of NO_OBJECT) {
    const out = readFindings(text);
    assert.deepEqual(out, { ok: false, error: UNREADABLE }, `reply ${JSON.stringify(text)}`);
  }
});

const TRICKY = [
  'Note: the author writes "{" before dialogue. Result follows.\n' +
    '{"verdict":"minor","summary":"Braces { and } inside strings","findings":[{"quote":"he said \\"{\\" twice }","issue":"odd {brace}","fix":"cut \\\\ it","severity":"low"}]}',
  'Scratch work: {"draft": "A", "note": "{ not this one"}\nFinal answer:\n' +
    '{"verdict":"minor","summary":"Braces { and } inside strings","findings":[{"quote":"he said \\"{\\" twice }","issue":"odd {brace}","fix":"cut \\\\ it","severity":"low"}]}',
];

test('P-findings-5: a { inside a string before the real object does not confuse it', () => {
  for (const text of TRICKY) {
    const out = readFindings(text);
    assert.equal(out.ok, true);
    assert.equal(out.verdict, 'minor');
    assert.equal(out.summary, 'Braces { and } inside strings');
    assert.deepEqual(out.findings, [{ quote: 'he said "{" twice }', issue: 'odd {brace}', fix: 'cut \\ it', severity: 'low' }]);
  }
});

test('P-findings-6: output matches the S8 schema for every case', () => {
  const cases = [
    PLAIN,
    '```json\n' + PLAIN + '\n```',
    'Before ' + PLAIN + ' after',
    ...NO_OBJECT,
    ...TRICKY,
    JSON.stringify({ verdict: 'pass', summary: 'Clean.', findings: [] }),
    JSON.stringify({ verdict: 'weird', findings: [{ quote: 'x y z', issue: 'i', fix: 'f' }] }),
    JSON.stringify({ verdict: 'fail', summary: 's', findings: [{ quote: '', issue: 'Something is missing.', fix: 'Add it.', severity: 'nit' }] }),
    JSON.stringify({ verdict: 'major', summary: 's', findings: [{ quote: 'a b c', issue: 'kept', fix: 'f', severity: 'high' }, { quote: 'd e f', issue: '', fix: 'f', severity: 'low' }] }),
    JSON.stringify({ verdict: 'major', summary: 's', findings: [{ quote: 'a b c', issue: 'kept', severity: 'high' }, { quote: 'no issue', fix: 'f' }] }),
  ];
  for (const text of cases) {
    const out = readFindings(text);
    assertValid(assert, RESULT, out);
    if (out.ok === false) assert.equal(out.error, UNREADABLE);
  }
  // Findings with no issue text are left out and counted in skipped.
  const dropped = readFindings(cases[cases.length - 2]);
  assert.deepEqual(dropped.findings.map((f) => f.issue), ['kept']);
  assert.equal(dropped.skipped, 1);
  const missing = readFindings(cases[cases.length - 1]);
  assert.deepEqual(missing.findings.map((f) => f.issue), ['kept']);
  assert.equal(missing.skipped, 1);
});
