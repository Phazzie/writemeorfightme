// Test helper for the provider tests: fixture loading, the S3 facts the tests compare against,
// a reference Server-Sent Events splitter (the standard rules, used only to feed stream.js and
// as an oracle) and byte streams in chosen chunk sizes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'contracts', 'fixtures');

export const IDS = ['anthropic', 'openai', 'gemini', 'xai'];
export const LABELS = { anthropic: 'Claude', openai: 'OpenAI', gemini: 'Gemini', xai: 'Grok' };
export const COMPANIES = { anthropic: 'Anthropic', openai: 'OpenAI', gemini: 'Google', xai: 'xAI' };
export const HOSTS = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com',
  gemini: 'https://generativelanguage.googleapis.com',
  xai: 'https://api.x.ai',
};
export const DEFAULT_MODELS = { anthropic: 'claude-opus-5-5', openai: 'gpt-6-astra', gemini: 'gemini-pro-latest', xai: 'grok-4.7' };
export const EFFORTS = {
  anthropic: ['', 'low', 'medium', 'high', 'xhigh', 'max'],
  openai: ['', 'minimal', 'low', 'medium', 'high', 'xhigh'],
  gemini: ['', 'low', 'medium', 'high'],
  xai: ['', 'low', 'high'],
};

// Test keys: distinct, longer than 8 characters, never a substring of one another or of any fixture.
export const KEYS = {
  anthropic: 'sk-ant-TESTKEY-a1b2c3d4e5',
  openai: 'sk-TESTKEY-openai-f6g7h8',
  gemini: 'AIzaTESTKEY-gemini-i9j0k1',
  xai: 'xai-TESTKEY-l2m3n4o5',
};
export const AUTH_HEADER = { anthropic: 'x-api-key', openai: 'authorization', gemini: 'x-goog-api-key', xai: 'authorization' };
export const authValue = (p, key) => (p === 'openai' || p === 'xai' ? `Bearer ${key}` : key);

export function sseNames() {
  return fs.readdirSync(FIXTURE_DIR).filter((f) => f.endsWith('.sse')).map((f) => f.slice(0, -4)).sort();
}
export const sseBytes = (name) => new Uint8Array(fs.readFileSync(path.join(FIXTURE_DIR, `${name}.sse`)));
export const sseText = (name) => fs.readFileSync(path.join(FIXTURE_DIR, `${name}.sse`), 'utf8');
export const streamsIndex = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, 'streams.json'), 'utf8')).expect;
export const errorSamples = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, 'errors.json'), 'utf8'));

// Standard SSE splitting: CRLF/CR -> LF, blank line ends a block, one leading space after the colon is
// dropped, data lines joined with \n, comments and blocks with no data skipped. `event` is set only
// when the block has an event: line.
export function parseSSEText(text) {
  const out = [];
  for (const block of text.replace(/\r\n|\r/g, '\n').split(/\n\n+/)) {
    let event;
    const data = [];
    for (const line of block.split('\n')) {
      if (line === '' || line.startsWith(':')) continue;
      const i = line.indexOf(':');
      const field = i < 0 ? line : line.slice(0, i);
      let value = i < 0 ? '' : line.slice(i + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'data') data.push(value);
      else if (field === 'event') event = value;
    }
    if (data.length) out.push(event === undefined ? { data: data.join('\n') } : { event, data: data.join('\n') });
  }
  return out;
}

// The data of the first event in a fixture whose JSON `type` (or event name) is one of `types`.
export function fixtureEventData(name, types) {
  const ev = parseSSEText(sseText(name)).find((e) => {
    if (types.includes(e.event)) return true;
    try {
      return types.includes(JSON.parse(e.data).type);
    } catch {
      return false;
    }
  });
  return ev && JSON.parse(ev.data);
}

export function chunk(bytes, size) {
  const out = [];
  for (let i = 0; i < bytes.length; i += size) out.push(bytes.slice(i, i + size));
  return out;
}

export function streamOf(chunks) {
  const list = [...chunks];
  return new ReadableStream({
    pull(controller) {
      if (list.length) controller.enqueue(list.shift());
      else controller.close();
    },
  });
}

export const byteStream = (bytes, size = bytes.length || 1) => streamOf(chunk(bytes, size));

export async function collect(iterable) {
  const out = [];
  for await (const x of iterable) out.push(x);
  return out;
}

export const enc = (s) => new TextEncoder().encode(s);
