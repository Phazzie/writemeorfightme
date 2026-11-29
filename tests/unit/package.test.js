// Tests for package.json (plan/06-files.md "package.json").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readPkg = () => JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));

// The skeleton has no dependencies either, so first make sure this is the built file (step 1-2 fields present).
function builtPkg() {
  const pkg = readPkg();
  assert.ok(pkg.scripts && pkg.engines, 'package.json is not built yet (no scripts or engines), so this promise cannot be judged');
  return pkg;
}

const isEmpty = (v) => v === undefined || (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);

test('P-package-1: dependencies and devDependencies are absent or empty', () => {
  const pkg = builtPkg();
  assert.ok(isEmpty(pkg.dependencies), `dependencies: ${JSON.stringify(pkg.dependencies)}`);
  assert.ok(isEmpty(pkg.devDependencies), `devDependencies: ${JSON.stringify(pkg.devDependencies)}`);
});

test('P-package-2: npm start runs server.js --open; npm test uses the quoted glob', () => {
  const pkg = readPkg();
  assert.ok(pkg.scripts, 'no scripts');
  assert.equal(pkg.scripts.start, 'node server.js --open');
  assert.equal(pkg.scripts.test, 'node --test "tests/unit/*.test.js"');
});
