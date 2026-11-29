import test from 'node:test';
import assert from 'node:assert/strict';
import { readSSE, parseEventBlock } from '../../public/js/providers/sse.js';
import { sseNames, sseBytes, sseText, parseSSEText, byteStream, streamOf, collect, enc } from '../helpers/providers-fixtures.js';

const T = { timeout: 5000 };
const read = (bytes, size) => collect(readSSE(byteStream(bytes, size)));
const datas = (events) => events.map((e) => e.data);

test('P-sse-1: every fixture fed in one chunk yields the same events as fed one byte at a time', T, async () => {
  const names = sseNames();
  assert.equal(names.length, 21);
  for (const name of names) {
    const bytes = sseBytes(name);
    const whole = await read(bytes, bytes.length);
    const bytewise = await read(bytes, 1);
    assert.deepEqual(bytewise, whole, name);
    // And they are the fixture's real events, not nothing.
    const expected = parseSSEText(sseText(name));
    assert.deepEqual(datas(whole), datas(expected), `${name} data`);
    expected.forEach((e, i) => {
      if (e.event !== undefined) assert.equal(whole[i].event, e.event, `${name} event ${i}`);
    });
  }
});

test('P-sse-2: an em dash or curly quote split across two chunks comes out whole', T, async () => {
  for (const ch of ['—', '“', '”', '’']) {
    const text = `data: Death ${ch} said\n\n`;
    const bytes = enc(text);
    const at = enc(`data: Death `).length; // first byte of the 3-byte character
    for (const cut of [at + 1, at + 2]) {
      const events = await collect(readSSE(streamOf([bytes.slice(0, cut), bytes.slice(cut)])));
      assert.deepEqual(datas(events), [`Death ${ch} said`], `split ${cut - at} bytes into ${ch}`);
    }
  }
  // Also a JSON fixture-like line with raw UTF-8, fed byte by byte.
  const raw = enc('event: x\ndata: {"t":"“Two hundred,” — that…"}\n\n');
  const events = await read(raw, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].data, '{"t":"“Two hundred,” — that…"}');
});

test('P-sse-3: \\r\\n line endings give the same events as \\n', T, async () => {
  for (const name of sseNames()) {
    const lf = sseText(name);
    const want = await read(enc(lf));
    const crlf = enc(lf.replace(/\n/g, '\r\n'));
    assert.deepEqual(await read(crlf), want, `${name} CRLF, one chunk`);
    assert.deepEqual(await read(crlf, 1), want, `${name} CRLF, one byte at a time`);
    assert.deepEqual(await read(enc(lf.replace(/\n/g, '\r'))), want, `${name} CR only`);
  }
});

test('P-sse-4: comment lines and blocks with no data: are skipped; multi-line data is joined with \\n', T, async () => {
  const text =
    ': this is a comment\n\n' +
    'event: ping\n\n' +
    ': another comment\ndata: first line\ndata: second line\n\n' +
    'event: named\nid: 7\nretry: 1000\nfoo: bar\n: inline comment\ndata: x\n\n';
  const events = await read(enc(text));
  assert.equal(events.length, 2);
  assert.equal(events[0].data, 'first line\nsecond line');
  assert.notEqual(events[0].event, 'ping');
  assert.equal(events[1].event, 'named');
  assert.equal(events[1].data, 'x');

  const block = parseEventBlock('event: named\ndata: a\ndata: b');
  assert.equal(block.event, 'named');
  assert.equal(block.data, 'a\nb');
  assert.equal(parseEventBlock(': only a comment'), null);
  assert.equal(parseEventBlock('event: ping'), null);
});

test('P-sse-5: a last event with no trailing blank line is still yielded', T, async () => {
  assert.deepEqual(datas(await read(enc('data: a\n\ndata: b'))), ['a', 'b']);
  const one = await read(enc('event: e\ndata: c\n'));
  assert.equal(one.length, 1);
  assert.equal(one[0].event, 'e');
  assert.equal(one[0].data, 'c');
  for (const name of ['anthropic.complete', 'xai.complete', 'openai.complete']) {
    const full = sseText(name);
    const trimmed = full.replace(/\n+$/, '');
    assert.deepEqual(await read(enc(trimmed)), await read(enc(full)), name);
    assert.deepEqual(await read(enc(trimmed), 1), await read(enc(full)), `${name} byte by byte`);
  }
});
