import test from 'node:test';
import assert from 'node:assert/strict';
import { readCanonFile } from '../../public/js/canon-reader.js';
import { readDocx } from '../../public/js/docx.js';
import { makeDocx, makeZip, documentXml, p, run, notesXml } from '../helpers/docx-maker.js';
import { assertValid } from '../helpers/schema.js';

const S6 = 'S6-canon-reader.schema.json#/$defs/result';
const enc = (s) => new TextEncoder().encode(s);
const words = (s) => s.split(/\s+/).filter(Boolean).length;

test('P-reader-1: a .md or .txt file\'s text comes back identical except BOM and line endings', async () => {
  // BMP-only text, so "chars" means the same whether counted in code units or code points.
  const original = '# Book One\r\n\r\nDeath leaned on the railing.\rHe said “Two hundred” — and that was that…\n\n\tIndented  line with  double spaces   \n  trailing spaces  \n\n\n';
  const expected = '# Book One\n\nDeath leaned on the railing.\nHe said “Two hundred” — and that was that…\n\n\tIndented  line with  double spaces   \n  trailing spaces  \n\n\n';
  const cases = [
    ['Book One.md', '﻿' + original],
    ['notes.txt', original],
    ['World Bible.markdown', '﻿' + original],
    ['SHOUTY.TXT', original],
    ['Mixed.Md', original],
  ];
  for (const [fileName, content] of cases) {
    const out = await readCanonFile(new File([enc(content)], fileName));
    assertValid(assert, S6, out);
    assert.equal(out.ok, true, fileName);
    assert.equal(out.text, expected, fileName);
    assert.equal(out.fileName, fileName);
    assert.equal(out.name, fileName.replace(/\.[^.]+$/, ''));
    assert.equal(out.chars, expected.length);
    assert.equal(out.words, words(expected));
    assert.equal(out.note, undefined);
  }
  // a BOM that isn't at the start is text and stays
  const inner = await readCanonFile(new File([enc('a﻿b')], 'x.txt'));
  assert.equal(inner.text, 'a﻿b');
});

test('P-reader-2: .docx goes through readDocx', async () => {
  const xml = documentXml(`<w:p>${run('The canon says two hundred.')}<w:r><w:footnoteReference w:id="1"/></w:r></w:p>` + p('Second line.'));
  const buf = makeDocx(xml, { parts: { 'word/footnotes.xml': notesXml('footnote', [{ id: 1, text: 'Exactly two hundred.' }]) } });
  const direct = await readDocx(buf.slice(0));
  const out = await readCanonFile(new File([new Uint8Array(buf)], 'Scene Notes.DOCX'));
  assertValid(assert, S6, out);
  assert.equal(out.ok, true);
  assert.equal(out.name, 'Scene Notes');
  assert.equal(out.fileName, 'Scene Notes.DOCX');
  assert.equal(out.text, direct.text);
  assert.ok(out.text.includes('The canon says two hundred.'));
  assert.equal(out.note, direct.note);
  assert.equal(out.note, 'Footnotes were moved to the end.');
  assert.equal(out.chars, out.text.length);
});

test('P-reader-3: .pdf, .doc, other types, empty, non-UTF-8 and damaged .docx files each give their exact sentence and ok:false', async () => {
  const cases = [
    ['notes.pdf', enc('%PDF-1.7 ...'), 'notes.pdf is a PDF, which can\'t be read. Save it as .docx or .txt and upload that.'],
    ['Old Draft.PDF', enc('%PDF-1.4'), 'Old Draft.PDF is a PDF, which can\'t be read. Save it as .docx or .txt and upload that.'],
    ['old.doc', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), 'old.doc is an old Word file (.doc). Open it in Word, save it as .docx, and upload that.'],
    ['cover.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "cover.png isn't a file type the app can read. Use .md, .txt or .docx."],
    ['story.rtf', enc('{\\rtf1 hello}'), "story.rtf isn't a file type the app can read. Use .md, .txt or .docx."],
    ['README', enc('plain words'), "README isn't a file type the app can read. Use .md, .txt or .docx."],
    ['empty.txt', enc(''), 'empty.txt has no text in it.'],
    ['blank.md', enc('  \n\t\r\n  '), 'blank.md has no text in it.'],
    ['bom-only.md', enc('﻿'), 'bom-only.md has no text in it.'],
    ['latin1.txt', new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x20, 0x6e, 0x6f, 0x69, 0x72]), "latin1.txt isn't saved as UTF-8 text. Open it, save it as UTF-8, and upload it again."],
    ['broken.docx', enc('PK this is not really a zip file'), "broken.docx looks damaged and couldn't be opened as a Word file."],
    ['nodoc.docx', new Uint8Array(makeZip([{ name: '[Content_Types].xml', data: '<Types/>' }, { name: 'word/styles.xml', data: '<w:styles/>' }])), "nodoc.docx looks damaged and couldn't be opened as a Word file."],
  ];
  for (const [fileName, bytes, sentence] of cases) {
    const out = await readCanonFile(new File([bytes], fileName));
    assertValid(assert, S6, out);
    assert.deepEqual(out, { ok: false, fileName, error: sentence }, fileName);
  }
});

test('P-reader-4: a 5 MB file comes back whole (length checked)', async () => {
  // Saved with a BOM and CRLF line endings: the BOM is removed and each CRLF becomes \n, nothing else.
  const line = 'The gift card was worth two hundred dollars, and Death counted it twice. — café';
  const n = Math.ceil((5 * 1024 * 1024) / (line.length + 2));
  const onDisk = '\uFEFF' + (line + '\r\n').repeat(n);
  const expected = (line + '\n').repeat(n);
  assert.ok(enc(onDisk).length >= 5 * 1024 * 1024, 'the file is at least 5 MB');
  const out = await readCanonFile(new File([enc(onDisk)], 'huge.md'));
  assert.equal(out.ok, true);
  assert.equal(out.text.length, onDisk.length - 1 - n, 'one character less for the BOM and one less per line ending');
  assert.equal(out.text.length, expected.length);
  assert.equal(out.text, expected);
  assert.equal(out.chars, expected.length);
});
