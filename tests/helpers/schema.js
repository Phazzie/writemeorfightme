// Test helper: a small JSON Schema checker for the keywords used in contracts/.
// validate('S4-workspace.schema.json#/$defs/session', value) -> [] when valid, else a list of problems.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'contracts');
const cache = new Map();
function load(file) {
  if (!cache.has(file)) cache.set(file, JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')));
  return cache.get(file);
}

function resolve(ref, baseFile) {
  const [filePart, pointer = ''] = ref.split('#');
  const file = filePart || baseFile;
  let node = load(file);
  for (const raw of pointer.split('/').filter(Boolean)) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    node = node[key];
    if (node === undefined) throw new Error(`Bad $ref ${ref} (from ${baseFile})`);
  }
  return { node, file };
}

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const typeMatches = (v, t) => t === typeOf(v) || (t === 'number' && typeof v === 'number' && Number.isFinite(v));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function check(schema, v, file, at, out) {
  if (schema === true || schema === undefined) return;
  if (schema === false) return void out.push(`${at}: not allowed`);
  if (schema.$ref) {
    const r = resolve(schema.$ref, file);
    check(r.node, v, r.file, at, out);
  }
  if (schema.type) {
    const types = [].concat(schema.type);
    if (!types.some((t) => typeMatches(v, t))) return void out.push(`${at}: expected ${types.join('|')}, got ${typeOf(v)}`);
  }
  if ('const' in schema && !equal(schema.const, v)) out.push(`${at}: expected ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.some((e) => equal(e, v))) out.push(`${at}: ${JSON.stringify(v)} not in ${JSON.stringify(schema.enum)}`);
  if (typeof v === 'string') {
    if (schema.minLength != null && [...v].length < schema.minLength) out.push(`${at}: shorter than ${schema.minLength}`);
    if (schema.maxLength != null && [...v].length > schema.maxLength) out.push(`${at}: longer than ${schema.maxLength}`);
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(v)) out.push(`${at}: doesn't match ${schema.pattern}`);
    if (schema.format === 'date-time' && Number.isNaN(Date.parse(v))) out.push(`${at}: not a date-time`);
  }
  if (typeof v === 'number') {
    if (schema.minimum != null && v < schema.minimum) out.push(`${at}: below ${schema.minimum}`);
    if (schema.maximum != null && v > schema.maximum) out.push(`${at}: above ${schema.maximum}`);
  }
  if (Array.isArray(v)) {
    if (schema.minItems != null && v.length < schema.minItems) out.push(`${at}: fewer than ${schema.minItems} items`);
    if (schema.uniqueItems && new Set(v.map((x) => JSON.stringify(x))).size !== v.length) out.push(`${at}: items not unique`);
    if (schema.items) v.forEach((x, i) => check(schema.items, x, file, `${at}[${i}]`, out));
  }
  if (typeOf(v) === 'object') {
    for (const k of schema.required || []) if (!(k in v)) out.push(`${at}: missing ${k}`);
    const props = schema.properties || {};
    for (const [k, x] of Object.entries(v)) {
      if (k in props) check(props[k], x, file, `${at}.${k}`, out);
      else if (schema.additionalProperties === false) out.push(`${at}: unexpected property ${k}`);
      else if (typeof schema.additionalProperties === 'object') check(schema.additionalProperties, x, file, `${at}.${k}`, out);
    }
  }
  if (schema.allOf) for (const s of schema.allOf) check(s, v, file, at, out);
  if (schema.oneOf) {
    const passing = schema.oneOf.filter((s) => {
      const o = [];
      check(s, v, file, at, o);
      return o.length === 0;
    }).length;
    if (passing !== 1) out.push(`${at}: matches ${passing} of the oneOf options (needs exactly 1)`);
  }
  if (schema.if) {
    const o = [];
    check(schema.if, v, file, at, o);
    if (o.length === 0 && schema.then) check(schema.then, v, file, at, out);
    if (o.length > 0 && schema.else) check(schema.else, v, file, at, out);
  }
}

export function validate(ref, value) {
  const [file] = ref.split('#');
  const { node } = resolve(ref, file);
  const out = [];
  check(node, value, file, '$', out);
  return out;
}

export function assertValid(assert, ref, value) {
  const problems = validate(ref, value);
  assert.deepEqual(problems, [], `${ref}: ${problems.join('; ')}`);
}
