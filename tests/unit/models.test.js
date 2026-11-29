import test from 'node:test';
import assert from 'node:assert/strict';
import { parseModelList } from '../../public/js/providers/models.js';

// Samples built from the S3 "Model lists" shapes.
const SAMPLES = {
  anthropic: {
    json: {
      data: [
        { id: 'claude-sonnet-5', display_name: 'Claude Sonnet 5', type: 'model' },
        { id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', type: 'model' },
        { id: '', display_name: 'Empty' },
        { id: 'claude-haiku-5', display_name: 'Claude Haiku 5', type: 'model' },
        { id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5 (again)', type: 'model' },
      ],
      has_more: false,
      first_id: 'claude-sonnet-5',
    },
    want: ['claude-haiku-5', 'claude-opus-5-5', 'claude-sonnet-5'],
  },
  openai: {
    json: {
      object: 'list',
      data: [
        { id: 'gpt-6-astra', object: 'model', owned_by: 'openai' },
        { id: 'text-embedding-3-large', object: 'model', owned_by: 'openai' },
        { id: 'dall-e-3', object: 'model', owned_by: 'openai' },
        { id: 'gpt-5', object: 'model', owned_by: 'openai' },
        { id: 'gpt-5', object: 'model', owned_by: 'openai' },
        { id: 'o4-mini', object: 'model', owned_by: 'openai' },
      ],
    },
    want: ['dall-e-3', 'gpt-5', 'gpt-6-astra', 'o4-mini', 'text-embedding-3-large'],
  },
  gemini: {
    json: {
      models: [
        { name: 'models/gemini-pro-latest', supportedGenerationMethods: ['generateContent', 'countTokens'] },
        { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
        { name: 'models/gemini-flash-latest', supportedGenerationMethods: ['generateContent', 'countTokens', 'createCachedContent'] },
        { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent', 'batchEmbedContents'] },
        { name: 'models/aqa', supportedGenerationMethods: ['generateAnswer'] },
        { name: 'models/gemini-flash-latest', supportedGenerationMethods: ['generateContent'] },
      ],
      nextPageToken: '',
    },
    want: ['gemini-flash-latest', 'gemini-pro-latest'],
  },
  xai: {
    json: {
      object: 'list',
      data: [
        { id: 'grok-4.7', object: 'model', owned_by: 'xai' },
        { id: 'grok-3-mini', object: 'model', owned_by: 'xai' },
        { id: 'grok-code-1', object: 'model', owned_by: 'xai' },
        { id: '', object: 'model' },
      ],
    },
    want: ['grok-3-mini', 'grok-4.7', 'grok-code-1'],
  },
};

test("P-models-1: each provider's sample list gives the expected ids", () => {
  for (const [p, { json, want }] of Object.entries(SAMPLES)) {
    assert.deepEqual(parseModelList(p, structuredClone(json)), want, p);
  }
});

test('P-models-2: Gemini embedding-only models are left out', () => {
  const got = parseModelList('gemini', structuredClone(SAMPLES.gemini.json));
  for (const id of ['text-embedding-004', 'embedding-001', 'models/text-embedding-004', 'models/embedding-001']) {
    assert.ok(!got.includes(id), id);
  }
  assert.ok(got.includes('gemini-pro-latest'));
  assert.ok(got.every((id) => !id.startsWith('models/')));
});

test('P-models-3: a list with a missing data/models field gives [], not a crash', () => {
  for (const p of ['anthropic', 'openai', 'xai']) {
    assert.deepEqual(parseModelList(p, {}), [], p);
    assert.deepEqual(parseModelList(p, { object: 'list', has_more: false }), [], p);
  }
  assert.deepEqual(parseModelList('gemini', {}), []);
  assert.deepEqual(parseModelList('gemini', { nextPageToken: 'x' }), []);
});
