// Tests for start-windows.bat (plan/06-files.md "start-windows.bat", contracts/S12-launcher.md).
// Windows isn't available to the tests, so the file is read and its control flow followed statically.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const raw = () => fs.readFileSync(path.join(REPO, 'start-windows.bat'));
const text = () => raw().toString('utf8');

const MISSING = 'Node.js is not installed. Opening the download page...';
const OLD_START = 'Node.js 22 or newer is needed (you have ';
const OLD_END = '). Install the newer version from https://nodejs.org.';
const RUN_RE = /(^|[\s(&])node(\.exe)?\s+"?(%~dp0)?server\.js"?\s+--open\b/i;

const isComment = (l) => /^\s*@?\s*(rem\b|::)/i.test(l);

// Splits the file into commands (lines, then &, &&, || separators), keeping labels.
function commands(src) {
  const out = [];
  for (const line of src.split(/\r?\n/)) {
    if (isComment(line)) continue;
    const label = line.match(/^\s*:([A-Za-z_][\w.-]*)\s*$/);
    if (label) {
      out.push({ label: label[1].toLowerCase(), text: line });
      continue;
    }
    const cleaned = line.replace(/\d?>&\d/g, ' ').replace(/\^/g, '');
    for (const part of cleaned.split(/&&|\|\||&/)) if (part.trim()) out.push({ text: part.trim() });
  }
  return out;
}

// From the command holding `needle`, follow the flow (gotos included) and report whether
// it pauses and then exits before it can reach `node server.js --open`.
function pausesThenExits(src, needle) {
  const cmds = commands(src);
  const start = cmds.findIndex((c) => !c.label && c.text.includes(needle));
  if (start < 0) return `no command prints "${needle}"`;
  let seenPause = false;
  let i = start + 1;
  for (let steps = 0; steps < 1000; steps++, i++) {
    const c = cmds[i];
    if (!c) return seenPause ? 'ok' : 'reaches the end of the file without a pause';
    if (c.label) continue;
    const t = c.text;
    if (RUN_RE.test(t)) return 'falls through to node server.js --open';
    if (/(^|[\s(])pause\b/i.test(t)) seenPause = true;
    if (/(^|[\s(])exit\b/i.test(t)) return seenPause ? 'ok' : 'exits before pausing';
    const g = t.match(/(^|[\s(])goto\s+:?([A-Za-z_][\w.-]*)/i);
    if (g) {
      const target = g[2].toLowerCase();
      if (target === 'eof') return seenPause ? 'ok' : 'exits (goto :eof) before pausing';
      const j = cmds.findIndex((x) => x.label === target);
      if (j < 0) return `goto ${target} has no label`;
      i = j;
    }
  }
  return 'loops forever';
}

function assertBuilt(src) {
  assert.ok(RUN_RE.test(src), 'start-windows.bat is not built yet (it never runs node server.js --open), so this promise cannot be judged');
}

test('P-bat-1: every line ends in CRLF', () => {
  const src = text();
  assertBuilt(src);
  assert.ok(src.endsWith('\r\n'), 'the last line must end in CRLF');
  const lines = src.split('\n');
  lines.pop();
  lines.forEach((l, n) => assert.ok(l.endsWith('\r'), `line ${n + 1} ends in LF only`));
  assert.ok(!/\r(?!\n)/.test(src), 'a lone CR is in the file');
});

test('P-bat-2: it contains the two S12 messages exactly', () => {
  const src = text().replace(/\^/g, ''); // batch escapes like ^) are not part of the printed text
  const echoes = src.split(/\r?\n/).filter((l) => /(^|[\s(&@])echo[\s.]/i.test(l));
  assert.ok(echoes.some((l) => l.includes(MISSING)), `no echo prints: ${MISSING}`);
  const old = echoes.map((l) => l.match(/Node\.js 22 or newer is needed \(you have (%[A-Za-z_][\w]*%|![A-Za-z_][\w]*!)\)\. Install the newer version from https:\/\/nodejs\.org\./)).find(Boolean);
  assert.ok(old, `no echo prints: ${OLD_START}<output of node -v>${OLD_END}`);
  const varName = old[1].slice(1, -1);
  const setFromNodeV = src.split(/\r?\n/).some((l) => /node(\.exe)?\s+-v\b/i.test(l) && new RegExp(`set\\s+"?${varName}=`, 'i').test(l));
  assert.ok(setFromNodeV, `${varName} is not set from the output of node -v`);
});

test('P-bat-3: it never runs npm install', () => {
  const src = text();
  assertBuilt(src);
  const bad = src.split(/\r?\n/).filter((l) => !isComment(l) && /\bnpm(\.cmd)?\s+(install|i|ci|add)\b/i.test(l));
  assert.deepEqual(bad, []);
});

test('P-bat-4: it runs node server.js --open, and exits after the pause in both the missing-Node and old-Node branches', () => {
  const src = text();
  assertBuilt(src);
  assert.match(src, /cd \/d "%~dp0"/i, 'it changes to its own folder first');
  assert.equal(pausesThenExits(src, MISSING), 'ok', 'missing-Node branch');
  assert.equal(pausesThenExits(src, 'Node.js 22 or newer is needed'), 'ok', 'old-Node branch');
});
