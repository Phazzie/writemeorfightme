// Fingerprint of the frozen parts (step 12): the plan (except the log and this freeze page),
// the contracts and the tests. Run: node tools/fingerprint.mjs   (add --list to see each file)
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const skip = new Set(['plan/LOG.md', 'plan/12-freeze.md']);
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(rel);
    else if (!skip.has(rel)) files.push(rel);
  }
};
['plan', 'contracts', 'tests'].forEach(walk);
files.sort();
const total = createHash('sha256');
for (const f of files) {
  const h = createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex');
  total.update(`${f}\n${h}\n`);
  if (process.argv.includes('--list')) console.log(`${h.slice(0, 12)}  ${f}`);
}
console.log(`${files.length} files, fingerprint ${total.digest('hex')}`);
