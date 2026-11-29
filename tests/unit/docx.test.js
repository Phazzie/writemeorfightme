import test from 'node:test';
import assert from 'node:assert/strict';
import { readDocx } from '../../public/js/docx.js';
import { makeDocx, makeZip, documentXml, p, run, partXml, notesXml, separatorNotes } from '../helpers/docx-maker.js';

// Each paragraph becomes one line, and the text has no trailing newline (docx.js Details),
// so body checks compare the whole text exactly.
const body = (text) => {
  assert.equal(typeof text, 'string');
  assert.ok(!text.endsWith('\n'), `the text has no trailing newline: ${JSON.stringify(text.slice(-20))}`);
  return text;
};
const count = (hay, needle) => hay.split(needle).length - 1;
const NOTE = {
  del: 'Tracked deletions were left out.',
  comments: 'Comments were left out.',
  headers: 'Headers and footers were left out.',
  lists: 'Automatic list numbers were left out (the list text is kept).',
  foot: 'Footnotes were moved to the end.',
  end: 'Endnotes were moved to the end.',
};

const REAL_BODY =
  '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:bookmarkStart w:id="0" w:name="_Toc1"/><w:r><w:t>Chapter One</w:t></w:r><w:bookmarkEnd w:id="0"/></w:p>' +
  '<w:p w:rsidR="00B2"><w:pPr><w:rPr><w:i/></w:rPr></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Death leaned on the </w:t></w:r><w:proofErr w:type="spellStart"/><w:r><w:t>railing</w:t></w:r><w:proofErr w:type="spellEnd"/><w:r><w:t xml:space="preserve"> and counted the cards twice.</w:t></w:r></w:p>' +
  '<w:p/>' +
  '<w:p><w:r><w:lastRenderedPageBreak/><w:t xml:space="preserve">  Two spaces lead this line.</w:t></w:r></w:p>' +
  p('The last paragraph.');
const REAL_LINES = ['Chapter One', 'Death leaned on the railing and counted the cards twice.', '', '  Two spaces lead this line.', 'The last paragraph.'];

test('P-docx-1: a real Word file made for the test gives its paragraphs, in order, exactly', async () => {
  const parts = { 'word/footnotes.xml': partXml('w:footnotes', separatorNotes('footnote')), 'word/endnotes.xml': partXml('w:endnotes', separatorNotes('endnote')) };
  for (const store of [false, true]) {
    const buf = makeDocx(documentXml(REAL_BODY), { parts, store });
    const out = await readDocx(buf);
    assert.equal(typeof out.text, 'string');
    assert.equal(body(out.text), REAL_LINES.join('\n'), store ? 'stored entries' : 'deflated entries');
  }
});

test('P-docx-2: tabs, line breaks, tables, &amp; and Unicode come through as stated', async () => {
  const cell = (t) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${p(t)}</w:tc>`;
  const xml = documentXml(
    `<w:p><w:r><w:t>Name</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>Value</w:t><w:tab/><w:t>More</w:t></w:r></w:p>` +
      `<w:p><w:r><w:t>Line one</w:t><w:br/><w:t>Line two</w:t></w:r></w:p>` +
      `<w:p><w:r><w:t>Left</w:t><w:cr/><w:t>Right</w:t></w:r></w:p>` +
      `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>` +
      `<w:tr>${cell('R1C1')}${cell('R1C2')}</w:tr><w:tr>${cell('R2C1')}${cell('R2C2')}</w:tr></w:tbl>` +
      `<w:p><w:r><w:t>Fish &amp; chips &lt;3 &gt; &quot;q&quot; &apos;a&apos; &#8212; &#x2026;</w:t></w:r></w:p>` +
      p('“Two hundred,” Immanuel said — café über 漢字 \u{1F3B4} naïve'),
  );
  const out = await readDocx(makeDocx(xml));
  const expected = [
    'Name\tValue\tMore',
    'Line one\nLine two',
    'Left\nRight',
    'R1C1',
    'R1C2',
    'R2C1',
    'R2C2',
    'Fish & chips <3 > "q" \'a\' — …',
    '“Two hundred,” Immanuel said — café über 漢字 \u{1F3B4} naïve',
  ].join('\n');
  assert.equal(body(out.text), expected);
});

test('P-docx-3: tracked deletions are left out and tracked insertions kept, with a note', async () => {
  const xml = documentXml(
    p('First line.') +
      `<w:p><w:r><w:t xml:space="preserve">She paid </w:t></w:r>` +
      `<w:del w:id="1" w:author="Editor" w:date="2026-11-01T10:00:00Z"><w:r><w:delText>fifty</w:delText></w:r></w:del>` +
      `<w:ins w:id="2" w:author="Editor" w:date="2026-11-01T10:00:00Z"><w:r><w:t>two hundred</w:t></w:r></w:ins>` +
      `<w:r><w:t xml:space="preserve"> dollars.</w:t></w:r></w:p>` +
      `<w:p><w:del w:id="4" w:author="Editor" w:date="2026-11-01T10:00:00Z"><w:r><w:delText xml:space="preserve">Cut entirely. </w:delText></w:r></w:del><w:r><w:t>Kept.</w:t></w:r></w:p>`,
  );
  const out = await readDocx(makeDocx(xml));
  assert.equal(body(out.text), 'First line.\nShe paid two hundred dollars.\nKept.');
  assert.ok(!out.text.includes('fifty'));
  assert.ok(!out.text.includes('Cut entirely'));
  assert.equal(out.note, NOTE.del);
});

test("P-docx-4: a file that isn't a zip, or has no word/document.xml, throws", async () => {
  // control: a good file reads
  const good = await readDocx(makeDocx(documentXml(p('Fine.'))));
  assert.equal(body(good.text), 'Fine.');

  const notZip = new TextEncoder().encode('This is plain text pretending to be a Word file.');
  await assert.rejects(() => Promise.resolve().then(() => readDocx(notZip.buffer)));
  await assert.rejects(() => Promise.resolve().then(() => readDocx(new ArrayBuffer(0))));
  const noDoc = makeZip([
    { name: '[Content_Types].xml', data: '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
    { name: 'word/styles.xml', data: '<w:styles/>' },
    { name: 'notes.txt', data: 'hello' },
  ]);
  await assert.rejects(() => Promise.resolve().then(() => readDocx(noDoc)));
  // a zip cut in half (central directory missing)
  const whole = new Uint8Array(makeDocx(documentXml(p('Fine.'))));
  await assert.rejects(() => Promise.resolve().then(() => readDocx(whole.slice(0, Math.floor(whole.length / 2)).buffer)));
});

test('P-docx-5: a text box stored as mc:Choice + mc:Fallback appears once', async () => {
  const box = (inner) => `<w:txbxContent>${p(inner)}</w:txbxContent>`;
  const xml = documentXml(
    p('Before the box.') +
      `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:extent cx="1828800" cy="914400"/><wp:docPr id="1" name="Text Box 1"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:txbx>${box('Inside the box.')}</wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice>` +
      `<mc:Fallback><w:pict><v:shape id="Text Box 1" type="#_x0000_t202"><v:textbox>${box('Inside the box.')}</v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>` +
      p('After the box.'),
  );
  const out = await readDocx(makeDocx(xml));
  assert.equal(count(out.text, 'Inside the box.'), 1);
  assert.ok(out.text.indexOf('Before the box.') < out.text.indexOf('Inside the box.'));
  assert.ok(out.text.indexOf('Inside the box.') < out.text.indexOf('After the box.'));
});

const commentsXml = (text) =>
  partXml('w:comments', `<w:comment w:id="0" w:author="Editor" w:date="2026-11-01T10:00:00Z" w:initials="E">${p(text)}</w:comment>`);
const commented = (before, inside, after) =>
  `<w:p>${run(before)}<w:commentRangeStart w:id="0"/>${run(inside)}<w:commentRangeEnd w:id="0"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="0"/></w:r>${run(after)}</w:p>`;

test('P-docx-6: footnote text appears after --- Footnotes ---, and the note says so; a file with headers, numbered lists or comments gets a note naming them, with the exact note parts from the Canon reading table', async () => {
  // footnotes only
  const fnBody = documentXml(
    `<w:p>${run('The cards were counted.')}<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="1"/></w:r></w:p>` + p('Second paragraph.'),
  );
  const fn = await readDocx(makeDocx(fnBody, { parts: { 'word/footnotes.xml': notesXml('footnote', [{ id: 1, text: 'A footnote about the cards.' }]) } }));
  const lines = body(fn.text).split('\n');
  const marker = lines.indexOf('--- Footnotes ---');
  assert.ok(marker >= 0, 'a line "--- Footnotes ---"');
  assert.ok(lines.findIndex((l) => l.includes('Second paragraph.')) < marker, 'footnotes come after the body');
  assert.ok(lines.findIndex((l) => l.includes('A footnote about the cards.')) > marker, 'footnote text is under the marker');
  assert.equal(count(fn.text, 'A footnote about the cards.'), 1);
  assert.equal(fn.note, NOTE.foot);

  // headers and footers only
  const hdrXml = documentXml(p('Body text.'), { sectPrInner: '<w:headerReference w:type="default" r:id="rId90"/><w:footerReference w:type="default" r:id="rId91"/>' });
  const hdr = await readDocx(
    makeDocx(hdrXml, { parts: { 'word/header1.xml': partXml('w:hdr', p('RUNNING HEADER')), 'word/footer1.xml': partXml('w:ftr', p('PAGE FOOTER')) } }),
  );
  assert.equal(body(hdr.text), 'Body text.');
  assert.equal(hdr.note, NOTE.headers);

  // numbered list only
  const numP = (t) => `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${run(t)}</w:p>`;
  const numbering = partXml('w:numbering', '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>');
  const list = await readDocx(makeDocx(documentXml(p('Steps:') + numP('Take the cards.') + numP('Count them.')), { parts: { 'word/numbering.xml': numbering } }));
  assert.equal(body(list.text), 'Steps:\nTake the cards.\nCount them.');
  assert.equal(list.note, NOTE.lists);

  // comments only: the comment text is left out and the note says so
  const com = await readDocx(
    makeDocx(documentXml(commented('She paid ', 'two hundred', ' dollars.') + p('Next.')), { parts: { 'word/comments.xml': commentsXml('EDITOR COMMENT: check the amount') } }),
  );
  assert.equal(body(com.text), 'She paid two hundred dollars.\nNext.');
  assert.ok(!com.text.includes('EDITOR COMMENT'));
  assert.equal(com.note, NOTE.comments);

  // a plain file has no note parts at all
  const plain = await readDocx(makeDocx(documentXml(p('Just text.'))));
  assert.equal(body(plain.text), 'Just text.');
  assert.ok(plain.note === undefined || plain.note === null || plain.note === '', `no note for a plain file, got ${JSON.stringify(plain.note)}`);

  // all together, with endnotes: parts in the table's order
  const allXml = documentXml(
    `<w:p>${run('Opening.')}<w:r><w:footnoteReference w:id="1"/></w:r></w:p>` +
      `<w:p>${run('Kept ')}<w:del w:id="5" w:author="Editor" w:date="2026-11-01T10:00:00Z"><w:r><w:delText>DELETED</w:delText></w:r></w:del>${run('words.')}</w:p>` +
      commented('A ', 'remarked', ' line.') +
      numP('Item one.') +
      `<w:p>${run('Closing.')}<w:r><w:endnoteReference w:id="1"/></w:r></w:p>`,
    { sectPrInner: '<w:headerReference w:type="default" r:id="rId90"/>' },
  );
  const all = await readDocx(
    makeDocx(allXml, {
      parts: {
        'word/header1.xml': partXml('w:hdr', p('RUNNING HEADER')),
        'word/numbering.xml': numbering,
        'word/comments.xml': commentsXml('EDITOR COMMENT'),
        'word/footnotes.xml': notesXml('footnote', [{ id: 1, text: 'Foot one.' }]),
        'word/endnotes.xml': notesXml('endnote', [{ id: 1, text: 'End one.' }]),
      },
    }),
  );
  assert.ok(!all.text.includes('RUNNING HEADER'));
  assert.ok(!all.text.includes('DELETED') && !all.text.includes('EDITOR COMMENT'));
  assert.ok(!all.text.endsWith('\n'), 'no trailing newline after the notes');
  assert.ok(all.text.startsWith('Opening.\nKept words.\nA remarked line.\nItem one.\nClosing.\n\n--- Footnotes ---\n'), JSON.stringify(all.text));
  assert.ok(all.text.includes('\n\n--- Endnotes ---\n'), 'endnotes come after a blank line');
  const al = all.text.split('\n');
  const fm = al.indexOf('--- Footnotes ---');
  const em = al.indexOf('--- Endnotes ---');
  assert.ok(fm > al.findIndex((l) => l.includes('Closing.')));
  assert.ok(em > al.findIndex((l) => l.includes('Closing.')));
  assert.ok(al.findIndex((l) => l.includes('Foot one.')) > fm);
  assert.ok(al.findIndex((l) => l.includes('End one.')) > em);
  assert.equal(all.note, [NOTE.del, NOTE.comments, NOTE.headers, NOTE.lists, NOTE.foot, NOTE.end].join(' '));
});
