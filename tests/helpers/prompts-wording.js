// Test helper: reads the exact texts from plan/06c-wording.md and the plain sentences from
// the Messages tables in plan/06-files.md, so tests always match the plan files exactly.
// A block's content is the lines between the ```text fence lines, joined by \n, no trailing newline.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLAN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'plan');

function readPlan(name) {
  return fs.readFileSync(path.join(PLAN, name), 'utf8').replace(/\r\n/g, '\n');
}

// Every fenced ```text block in 06c-wording.md, in file order, with the "### " heading above it.
export function wordingBlocks() {
  const lines = readPlan('06c-wording.md').split('\n');
  const blocks = [];
  let heading = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('### ')) heading = line.slice(4).trim();
    if (line.trim() === '```text') {
      const body = [];
      i++;
      while (i < lines.length && lines[i].trim() !== '```') body.push(lines[i++]);
      if (i >= lines.length) throw new Error(`Unclosed fence under "${heading}" in 06c-wording.md`);
      blocks.push({ heading, text: body.join('\n') });
    }
  }
  return blocks;
}

function blockFor(blocks, pred, what) {
  const found = blocks.filter((b) => pred(b.heading || ''));
  if (found.length !== 1) throw new Error(`Expected exactly one wording block for ${what}, found ${found.length}`);
  return found[0].text;
}

// { CANON_HEADER, INSTRUCTIONS: {draft, improve, critique, compare, revise}, CHECK_PREAMBLE, CHECK_FORMAT,
//   STARTERS: [{starterId, name, instructions}] in file order }
export function wording() {
  const blocks = wordingBlocks();
  const INSTRUCTIONS = {};
  for (const k of ['draft', 'improve', 'critique', 'compare', 'revise']) {
    INSTRUCTIONS[k] = blockFor(blocks, (h) => h === `INSTRUCTIONS.${k}`, `INSTRUCTIONS.${k}`);
  }
  const STARTERS = [];
  for (const b of blocks) {
    const m = /^(.*) \[([a-z0-9-]+)\]$/.exec(b.heading || '');
    if (m) STARTERS.push({ starterId: m[2], name: m[1], instructions: b.text });
  }
  return {
    CANON_HEADER: blockFor(blocks, (h) => h.startsWith('CANON_HEADER'), 'CANON_HEADER'),
    INSTRUCTIONS,
    CHECK_PREAMBLE: blockFor(blocks, (h) => h === 'CHECK_PREAMBLE', 'CHECK_PREAMBLE'),
    CHECK_FORMAT: blockFor(blocks, (h) => h === 'CHECK_FORMAT', 'CHECK_FORMAT'),
    STARTERS,
  };
}

// The sentence in the Messages table row of plan/06-files.md whose "When" cell starts with `when`.
export function planMessage(when) {
  const rows = readPlan('06-files.md')
    .split('\n')
    .filter((l) => l.startsWith('| ' + when));
  if (rows.length !== 1) throw new Error(`Expected one Messages row for "${when}", found ${rows.length}`);
  const cells = rows[0].split('|').map((c) => c.trim());
  const m = /^"(.*)"$/.exec(cells[2]);
  if (!m) throw new Error(`Messages row for "${when}" has no quoted sentence`);
  return m[1];
}
