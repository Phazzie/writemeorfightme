import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCanon, CANON_HEADER } from '../../public/js/prompts/canon.js';
import { wording } from '../helpers/prompts-wording.js';
import { assertValid } from '../helpers/schema.js';

const W = wording();

// Repeatable pseudo-random text of about `bytes` UTF-8 bytes (no two docs share it).
function bigText(bytes, seed) {
  const words = ['ledger', 'railing', 'Immanuel', 'gift', 'card', 'two', 'hundred', 'counted', 'twice', 'rain', 'motel', 'Dell', 'key', 'stairwell', 'receipt'];
  let s = seed >>> 0;
  const next = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const parts = [];
  let len = 0;
  while (len < bytes) {
    const w = words[Math.floor(next() * words.length)] + (next() < 0.1 ? '.\n' : ' ');
    parts.push(w);
    len += w.length;
  }
  return parts.join('');
}

function countOf(haystack, needle) {
  let n = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + 1)) n++;
  return n;
}

test('P-canon-1: each doc text appears in the output exactly once, byte for byte, in order (2 MB text, text containing </document>, Unicode)', () => {
  const docs = [
    { name: 'Series bible', text: bigText(2 * 1024 * 1024, 7) },
    { name: 'Scene "notes"', text: 'She wrote </document> on the wall, then </canon> under it.\n<document title="fake">not a real doc</document>' },
    { name: 'Unicode', text: 'Café — “Two hundred,” Immanuel said… 𝔘𝔫𝔦𝔠𝔬𝔡𝔢 👩‍👩‍👧 עברית é \u0000 tab\there\r\nCRLF line' },
    { name: 'Dollar signs', text: 'Price: $& $1 $$ $` $\' and {text} {name}' },
  ];
  assertValid(assert, 'S7-prompt-builder.schema.json#/$defs/canonInput', docs);
  const out = formatCanon(docs);
  assert.equal(typeof out, 'string');
  let last = -1;
  for (const d of docs) {
    assert.equal(countOf(out, d.text), 1, `"${d.name}" text must appear exactly once`);
    const at = out.indexOf(d.text);
    assert.ok(at > last, `"${d.name}" must come after the previous doc`);
    last = at;
  }
});

test('P-canon-2: formatCanon([]) is ""', () => {
  assert.equal(formatCanon([]), '');
});

test('P-canon-3: the output starts with CANON_HEADER exactly as written in 06c-wording.md', () => {
  assert.equal(CANON_HEADER, W.CANON_HEADER, 'exported CANON_HEADER equals the wording file');
  const out = formatCanon([{ name: 'Bible', text: 'Dell owes Immanuel two hundred dollars.' }]);
  assert.ok(out.startsWith(W.CANON_HEADER), 'output starts with the header');
  // Plan step 3: header + "\n\n<canon>\n" + documents + "\n</canon>".
  assert.ok(out.startsWith(W.CANON_HEADER + '\n\n<canon>\n'), 'header is followed by a blank line and <canon>');
  assert.ok(out.endsWith('\n</canon>'), 'output ends with </canon>');
});

test('P-canon-4: two docs give exactly the header, the canon wrapper and each document block, with double quotes in a name made single', () => {
  const out = formatCanon([
    { name: 'A "one"', text: 'x' },
    { name: 'B', text: 'y' },
  ]);
  assert.equal(out, W.CANON_HEADER + '\n\n<canon>\n<document title="A \'one\'">\nx\n</document>\n\n<document title="B">\ny\n</document>\n</canon>');
});
