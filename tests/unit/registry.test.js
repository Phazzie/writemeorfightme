import test from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDERS, PROVIDER_IDS } from '../../public/js/providers/registry.js';
import { IDS, HOSTS, DEFAULT_MODELS, EFFORTS } from '../helpers/providers-fixtures.js';

const base = (u) => String(u).replace(/\/+$/, '');

test('P-registry-1: exactly the four ids, in that order', () => {
  assert.deepEqual([...PROVIDER_IDS], ['anthropic', 'openai', 'gemini', 'xai']);
  assert.deepEqual(Object.keys(PROVIDERS).sort(), [...IDS].sort());
});

test('P-registry-2: each host is the S3 host; each default model as listed; Anthropic has temperature: false', () => {
  for (const p of IDS) {
    assert.ok(PROVIDERS[p], `missing provider ${p}`);
    assert.equal(base(PROVIDERS[p].host), HOSTS[p], `${p} host`);
    assert.equal(PROVIDERS[p].defaultModel, DEFAULT_MODELS[p], `${p} default model`);
  }
  assert.equal(PROVIDERS.anthropic.temperature, false);
  for (const p of ['openai', 'gemini', 'xai']) assert.notEqual(PROVIDERS[p].temperature, false, `${p} supports temperature`);
});

test('P-registry-3: effort lists equal the S3 table', () => {
  for (const p of IDS) {
    assert.ok(PROVIDERS[p], `missing provider ${p}`);
    assert.deepEqual([...PROVIDERS[p].efforts], EFFORTS[p], `${p} efforts`);
  }
});
