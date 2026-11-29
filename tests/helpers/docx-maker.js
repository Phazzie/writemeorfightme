// Test helper: builds real .docx bytes (a valid zip) from a document.xml string and optional extra parts.
//   makeZip([{ name, data, store? }], { store }) -> ArrayBuffer   (deflate with node:zlib deflateRawSync, or stored)
//   makeDocx(documentXml, { parts, store, headers, footers }) -> ArrayBuffer
//     parts: { 'word/footnotes.xml': '<...>' , ... } added as they are (content types and relationships filled in)
//   documentXml(bodyInner, { sectPrInner }) -> a full word/document.xml with the usual namespaces
//   p(text), run(text), esc(text): small builders for paragraphs.
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const toBytes = (d) => (typeof d === 'string' ? Buffer.from(d, 'utf8') : Buffer.from(d));

export function toArrayBuffer(buf) {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

export function makeZip(entries, { store = false } = {}) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const dosTime = (10 << 11) | (30 << 5); // 10:30:00
  const dosDate = ((2026 - 1980) << 9) | (11 << 5) | 29;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const raw = toBytes(e.data);
    const stored = e.store ?? store;
    const body = stored ? raw : zlib.deflateRawSync(raw);
    const method = stored ? 0 : 8;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // flags: UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return toArrayBuffer(Buffer.concat([...locals, cd, eocd]));
}

export const NS =
  'xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas" ' +
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ' +
  'xmlns:o="urn:schemas-microsoft-com:office:office" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" ' +
  'xmlns:v="urn:schemas-microsoft-com:vml" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:w10="urn:schemas-microsoft-com:office:word" ' +
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" ' +
  'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" ' +
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'mc:Ignorable="w14"';

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';

export function esc(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function run(text) {
  return `<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

export function p(text) {
  return `<w:p w14:paraId="1A2B3C4D" w14:textId="77777777" w:rsidR="00A1"><w:pPr><w:spacing w:after="160"/></w:pPr>${text === '' ? '' : run(text)}</w:p>`;
}

export function documentXml(bodyInner, { sectPrInner = '' } = {}) {
  return (
    XML_DECL +
    `<w:document ${NS}><w:body>${bodyInner}` +
    `<w:sectPr w:rsidR="00A1">${sectPrInner}<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/><w:cols w:space="720"/></w:sectPr>` +
    `</w:body></w:document>`
  );
}

export function partXml(rootTag, inner) {
  return XML_DECL + `<${rootTag} ${NS}>${inner}</${rootTag}>`;
}

const CT = {
  'word/document.xml': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
  'word/styles.xml': 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml',
  'word/settings.xml': 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
  'word/footnotes.xml': 'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
  'word/endnotes.xml': 'application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml',
  'word/comments.xml': 'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml',
  'word/numbering.xml': 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml',
  'docProps/core.xml': 'application/vnd.openxmlformats-package.core-properties+xml',
};
const REL_TYPE = {
  'word/styles.xml': 'styles',
  'word/settings.xml': 'settings',
  'word/footnotes.xml': 'footnotes',
  'word/endnotes.xml': 'endnotes',
  'word/comments.xml': 'comments',
  'word/numbering.xml': 'numbering',
};

const STYLES = partXml('w:styles', '<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>');
const SETTINGS = partXml('w:settings', '<w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/>');
const CORE =
  XML_DECL +
  '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Test</dc:title><dc:creator>Test</dc:creator></cp:coreProperties>';

// Header and footer parts are named word/header<n>.xml / word/footer<n>.xml; pass them in `parts`.
export function makeDocx(docXml, { parts = {}, store = false } = {}) {
  const all = { 'word/styles.xml': STYLES, 'word/settings.xml': SETTINGS, 'docProps/core.xml': CORE, ...parts };
  const overrides = [];
  const rels = [];
  let rid = 1;
  overrides.push(`<Override PartName="/word/document.xml" ContentType="${CT['word/document.xml']}"/>`);
  for (const name of Object.keys(all)) {
    let ct = CT[name];
    let rel = REL_TYPE[name];
    if (/^word\/header\d+\.xml$/.test(name)) {
      ct = 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml';
      rel = 'header';
    }
    if (/^word\/footer\d+\.xml$/.test(name)) {
      ct = 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml';
      rel = 'footer';
    }
    if (ct) overrides.push(`<Override PartName="/${name}" ContentType="${ct}"/>`);
    if (rel) rels.push(`<Relationship Id="rId${rid++}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${rel}" Target="${name.slice(5)}"/>`);
  }
  const contentTypes =
    XML_DECL +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    overrides.join('') +
    '</Types>';
  const pkgRels =
    XML_DECL +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>';
  const docRels = XML_DECL + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels.join('') + '</Relationships>';
  const entries = [
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: pkgRels },
    { name: 'word/document.xml', data: docXml },
    { name: 'word/_rels/document.xml.rels', data: docRels },
    ...Object.entries(all).map(([name, data]) => ({ name, data })),
  ];
  return makeZip(entries, { store });
}

// Word's two built-in separator notes, which every footnotes.xml / endnotes.xml starts with.
export function separatorNotes(tag) {
  return (
    `<w:${tag} w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0"/></w:pPr><w:r><w:separator/></w:r></w:p></w:${tag}>` +
    `<w:${tag} w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:${tag}>`
  );
}

export function notesXml(kind, notes) {
  // kind: 'footnote' | 'endnote'; notes: [{ id, text }]
  const ref = kind === 'footnote' ? 'w:footnoteRef' : 'w:endnoteRef';
  const inner =
    separatorNotes(kind) +
    notes
      .map(
        (n) =>
          `<w:${kind} w:id="${n.id}"><w:p><w:pPr><w:pStyle w:val="${kind === 'footnote' ? 'FootnoteText' : 'EndnoteText'}"/></w:pPr><w:r><w:rPr><w:rStyle w:val="${kind === 'footnote' ? 'FootnoteReference' : 'EndnoteReference'}"/></w:rPr><${ref}/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>${run(n.text)}</w:p></w:${kind}>`,
      )
      .join('');
  return partXml(kind === 'footnote' ? 'w:footnotes' : 'w:endnotes', inner);
}
