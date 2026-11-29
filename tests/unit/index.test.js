// Tests for public/index.html (plan/06-files.md "public/index.html", plan/06b-ui-contract.md "Shell").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const html = () => fs.readFileSync(path.join(REPO, 'public', 'index.html'), 'utf8');

const attr = (tagText, name) => {
  const m = tagText.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[2] ?? m[3] ?? m[4]) : null;
};
const isLocal = (u) => !/^[a-z][a-z0-9+.-]*:/i.test(u) && !u.startsWith('//');
const norm = (u) => u.replace(/^\.\//, '').replace(/^\//, '');

test('P-index-1: it references only local files', () => {
  const text = html();
  const refs = [];
  for (const m of text.matchAll(/<([a-z][a-z0-9-]*)\b[^>]*>/gi)) {
    for (const name of ['src', 'href', 'srcset', 'action', 'data', 'poster', 'formaction']) {
      const v = attr(m[0], name);
      if (v !== null) refs.push({ tag: m[1].toLowerCase(), name, value: v.trim(), raw: m[0] });
    }
  }
  for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)/gi)) refs.push({ tag: 'css', name: 'url', value: m[1].trim() });
  for (const m of text.matchAll(/@import\s+['"]([^'"]+)/gi)) refs.push({ tag: 'css', name: 'import', value: m[1].trim() });

  for (const r of refs) assert.ok(isLocal(r.value), `non-local reference: ${r.tag} ${r.name}="${r.value}"`);

  // Step 2: it loads css/app.css and js/app.js (module), and no other files.
  const scripts = refs.filter((r) => r.tag === 'script' && r.name === 'src');
  const sheets = refs.filter((r) => r.tag === 'link' && r.name === 'href');
  assert.deepEqual(scripts.map((r) => norm(r.value)), ['js/app.js'], 'scripts loaded');
  assert.equal(attr(scripts[0].raw, 'type'), 'module', 'js/app.js is loaded as a module');
  assert.deepEqual(sheets.map((r) => norm(r.value)), ['css/app.css'], 'stylesheets/links loaded');
});

test('P-index-2: it has the five nav items in order', () => {
  const text = html();
  const items = [];
  for (const m of text.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const tid = attr(` ${m[1]}`, 'data-testid');
    if (tid && tid.startsWith('nav-')) {
      items.push({ tid, href: attr(` ${m[1]}`, 'href'), label: m[2].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() });
    }
  }
  assert.deepEqual(items, [
    { tid: 'nav-studio', href: '#studio', label: 'Studio' },
    { tid: 'nav-canon', href: '#canon', label: 'Canon' },
    { tid: 'nav-checks', href: '#checks', label: 'Checks' },
    { tid: 'nav-sessions', href: '#sessions', label: 'Sessions' },
    { tid: 'nav-settings', href: '#settings', label: 'Settings' },
  ]);
});
