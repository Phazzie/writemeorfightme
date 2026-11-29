import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderMarkdown, safeMarkdown } from '../../public/js/markdown.js';

// S10: the only tags allowed, with no attributes at all.
const ALLOWED = /<\/?(?:h3|h4|h5|h6|p|strong|em|code|pre|blockquote|ul|ol|li|hr|br)\s*\/?>/g;

function assertOnlyAllowedTags(html, input) {
  assert.equal(typeof html, 'string');
  for (const tag of html.match(/<[^>]*>?/g) || []) {
    assert.ok(!tag.includes('='), `no "=" inside a tag: ${tag} (input ${JSON.stringify(input)})`);
  }
  const rest = html.replace(ALLOWED, '');
  assert.ok(!rest.includes('<') && !rest.includes('>'), `only S10 tags may appear; left over: ${JSON.stringify(rest)} (input ${JSON.stringify(input)})`);
}

// What a reader sees: tags removed, entities decoded.
function visibleText(html) {
  return html
    .replace(ALLOWED, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

const HOSTILE = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '<img src="x" onerror="alert(1)">',
  '[click me](javascript:alert(1))',
  '[x](http://example.com" onclick="alert(1))',
  '![alt text" onerror="alert(1)](http://example.com/x.png)',
  '![a cat](javascript:alert(1))',
  '<b>bold</b> and <div class="x">raw</div>',
  '<a href="http://evil.example">link</a>',
  '<<script>script>alert(1)<</script>/script>',
  '&lt;script&gt;alert(1)&lt;/script&gt;',
  '<svg/onload=alert(1)>',
  '"><script>alert(1)</script>',
  "'><img src=x onerror=alert(1)>",
  '<!-- comment --><style>body{display:none}</style>',
  '<iframe src="data:text/html,<script>alert(1)</script>"></iframe>',
  '# Heading <i onclick=x>x</i>',
  '> quote <iframe src=x></iframe>',
  '- item <a href=x>y</a>\n- **<em onmouseover=x>z</em>**',
  '1. one <p style="color:red">\n2. two',
  '`<script>alert(1)</script>`',
  '```html\n<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n```',
  '**[a](javascript:alert(1))**',
  '*<img src=x onerror=alert(1)>*',
  '_<svg onload=alert(1)>_',
  '<p onclick="x">para</p>\n\n<br onclick=x>\n\n<hr class=x>',
  '<h3 id=x>h</h3><ul data-x=1><li>y</li></ul>',
  '<scr<script>ipt>alert(1)</scr</script>ipt>',
  'x = 1, y == 2, a => b, <c=d>',
  '<script>alert(1)</script>',
  '<SCRIPT>alert(1)</SCRIPT><ScRiPt>alert(1)</sCrIpT>',
  '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
  'javascript:alert(1)',
  '[text](<javascript:alert(1)>)',
  '**unclosed <b\n\n## h <x\n\n> q <',
];

// Model-written critiques as the app shows them (the fixture texts, and a typical critique).
function critiqueSamples() {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'contracts', 'fixtures');
  const streams = JSON.parse(fs.readFileSync(path.join(dir, 'streams.json'), 'utf8'));
  const texts = Object.values(streams.expect || {}).map((e) => e.text).filter((t) => typeof t === 'string');
  texts.push(
    '## 1. Canon fidelity\n\nThe draft says **"some money"** where the canon says *two hundred dollars*.\n\n> “Two hundred,” Immanuel said\n\n' +
      '## 2. What isn\'t working\n\n- Pacing drags in the middle\n- The ending `buttons` the scene\n  - especially the last line\n\n---\n\n' +
      '## 4. Top revisions\n\n1. Show the count\n2. Cut the moral\n3. Keep Marisol\'s line\n\nSee [the canon](https://example.com/canon) and ![chart](x.png).\nLine two of the paragraph.',
  );
  return texts;
}

test('P-markdown-1: <script>, <img onerror=…>, javascript: links and raw HTML come out as visible text, never as tags', () => {
  const cases = [
    ['<script>alert(1)</script>', ['<script>alert(1)</script>'], ['<script']],
    ['<img src=x onerror=alert(1)>', ['<img src=x onerror=alert(1)>'], ['<img']],
    ['[click me](javascript:alert(1))', ['click me', 'javascript:alert(1)'], ['<a', 'href']],
    ['<b>bold</b> and <div class="x">raw</div>', ['<b>bold</b> and <div class="x">raw</div>'], ['<b>', '<div']],
  ];
  for (const [input, visible, absent] of cases) {
    const html = renderMarkdown(input);
    assertOnlyAllowedTags(html, input);
    for (const v of visible) assert.ok(visibleText(html).includes(v), `${JSON.stringify(input)}: "${v}" is visible text`);
    for (const a of absent) assert.ok(!html.toLowerCase().includes(a), `${JSON.stringify(input)}: no ${a} in the HTML`);
  }
});

test('P-markdown-2: the output contains only tags from the S10 list and no = inside any tag (hostile inputs and critiques)', () => {
  for (const input of [...HOSTILE, ...critiqueSamples()]) {
    assertOnlyAllowedTags(renderMarkdown(input), input);
  }
});

test('P-markdown-3: headings, bold, italic, code, blockquote, lists and rules render as the S10 tags', () => {
  const has = (input, re) => {
    const html = renderMarkdown(input);
    assertOnlyAllowedTags(html, input);
    assert.match(html, re, `input ${JSON.stringify(input)} gave ${JSON.stringify(html)}`);
  };
  has('# One', /<h3>One<\/h3>/);
  has('## Two', /<h4>Two<\/h4>/);
  has('### Three', /<h5>Three<\/h5>/);
  has('#### Four', /<h6>Four<\/h6>/);
  has('A **bold** word', /<strong>bold<\/strong>/);
  has('An *italic* word', /<em>italic<\/em>/);
  has('An _italic_ word', /<em>italic<\/em>/);
  has('Use `a < b` here', /<code>a &lt; b<\/code>/);
  has('Literal `**not bold**` here', /<code>\*\*not bold\*\*<\/code>/);
  has('```\nif (a < b) x = 1;\n**not bold**\n```', /<pre><code>[\s\S]*if \(a &lt; b\) x = 1;\n\*\*not bold\*\*[\s\S]*<\/code><\/pre>/);
  has('> Quoted line', /<blockquote>[\s\S]*Quoted line[\s\S]*<\/blockquote>/);
  has('- one\n- two', /<ul>\s*<li>one<\/li>\s*<li>two<\/li>\s*<\/ul>/);
  has('1. one\n2. two', /<ol>\s*<li>one<\/li>\s*<li>two<\/li>\s*<\/ol>/);
  has('Above\n\n---\n\nBelow', /<hr\s*\/?>/);
  has('Just a paragraph.', /<p>Just a paragraph\.<\/p>/);
  has('# Title\n\nSome **strong** text.\n\n---\n\n- a\n- b', /<h3>Title<\/h3>[\s\S]*<p>Some <strong>strong<\/strong> text\.<\/p>[\s\S]*<hr\s*\/?>[\s\S]*<ul>[\s\S]*<li>a<\/li>/);
});

test('P-markdown-4: safeMarkdown(x) is frozen and its __safeHtml equals renderMarkdown(x)', () => {
  for (const x of ['# Hi\n\n**b** and <script>x</script>', '', 'plain']) {
    const s = safeMarkdown(x);
    assert.ok(Object.isFrozen(s), 'frozen');
    assert.deepEqual(Object.keys(s), ['__safeHtml']);
    assert.equal(typeof s.__safeHtml, 'string');
    assert.equal(s.__safeHtml, renderMarkdown(x));
  }
});

test('P-markdown-5: links show as text (address), images as alt text, a single line break is <br>, and an item indented 2 spaces is a ul inside its li', () => {
  {
    const input = 'See [text](https://a.b) now.';
    const html = renderMarkdown(input);
    assertOnlyAllowedTags(html, input);
    assert.ok(!html.toLowerCase().includes('<a'), `no <a>: ${html}`);
    assert.equal(visibleText(html).trim(), 'See text (https://a.b) now.', html);
  }
  {
    const input = '![alt](x.png)';
    const html = renderMarkdown(input);
    assertOnlyAllowedTags(html, input);
    assert.ok(!html.toLowerCase().includes('<img'), `no <img>: ${html}`);
    assert.equal(visibleText(html).trim(), 'alt', html);
  }
  {
    const input = 'Line one\nLine two';
    const html = renderMarkdown(input);
    assertOnlyAllowedTags(html, input);
    assert.match(html, /<p>Line one<br\s*\/?>\s*Line two<\/p>/, html);
  }
  {
    const input = '- outer\n  - inner\n- next';
    const html = renderMarkdown(input);
    assertOnlyAllowedTags(html, input);
    assert.match(html, /^\s*<ul>\s*<li>outer\s*<ul>\s*<li>inner<\/li>\s*<\/ul>\s*<\/li>\s*<li>next<\/li>\s*<\/ul>\s*$/, html);
  }
});
