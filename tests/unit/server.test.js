// Tests for server.js (plan/06-files.md "server.js", contracts/S1-server.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getFreePort, rawRequest, tryConnect, startBlocker, closeServer } from '../helpers/server-http.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC = path.join(REPO, 'public');
const CSP = "default-src 'self'; connect-src 'self' https://api.anthropic.com https://api.openai.com https://generativelanguage.googleapis.com https://api.x.ai; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
const PORT_SENTENCE = (port) => `Something else on this computer is using port ${port}, which Write Me or Fight Me needs. Restart the computer, then double-click start-windows.bat again.`;
const T = { timeout: 15000 };

let server;
try {
  server = await import('../../server.js');
} catch (e) {
  server = { importError: e };
}

function needStart() {
  if (server.importError) throw new Error(`server.js could not be imported: ${server.importError.message}`);
  assert.equal(typeof server.start, 'function', 'server.js must export start');
  return server.start;
}

// Starts the app on a spare port and closes it when the test ends.
async function startApp(t, opts = {}) {
  const start = needStart();
  const port = opts.port ?? (await getFreePort());
  const result = await start({ port, root: PUBLIC, ...opts });
  t.after(() => closeServer(result && result.server));
  return { port, result };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('P-server-1: GET / returns public/index.html with text/html', T, async (t) => {
  const { port } = await startApp(t);
  const res = await rawRequest({ port, path: '/' });
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'] || '', /^text\/html\b/);
  assert.equal(res.body, fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8'));
});

test('P-server-2: GET /js/app.js returns text/javascript', T, async (t) => {
  const { port } = await startApp(t);
  const res = await rawRequest({ port, path: '/js/app.js' });
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'] || '', /^text\/javascript\b/);
  assert.equal(res.body, fs.readFileSync(path.join(PUBLIC, 'js', 'app.js'), 'utf8'));
});

test('P-server-3: GET /api/ping returns {"ok":true,"app":"write-me-or-fight-me","version":"0.1.0"}', T, async (t) => {
  const { port } = await startApp(t);
  const res = await rawRequest({ port, path: '/api/ping' });
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.body), { ok: true, app: 'write-me-or-fight-me', version: '0.1.0' });

  // createServer answers with the version it is given (start reads it from package.json).
  assert.equal(typeof server.createServer, 'function', 'server.js must export createServer');
  const own = server.createServer({ root: PUBLIC, version: '9.9.9' });
  t.after(() => closeServer(own));
  const ownPort = await getFreePort();
  await new Promise((resolve, reject) => {
    own.once('error', reject);
    own.listen(ownPort, '127.0.0.1', resolve);
  });
  const res2 = await rawRequest({ port: ownPort, path: '/api/ping' });
  assert.equal(res2.status, 200);
  assert.deepEqual(JSON.parse(res2.body), { ok: true, app: 'write-me-or-fight-me', version: '9.9.9' });
});

test('P-server-4: path escapes return 404 and never the file', T, async (t) => {
  const { port } = await startApp(t);
  const pkg = fs.readFileSync(path.join(REPO, 'package.json'), 'utf8');
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/js\\..\\..\\package.json']) {
    const res = await rawRequest({ port, path: p });
    assert.equal(res.status, 404, `${p} should be 404, got ${res.status}`);
    assert.ok(!res.body.includes('write-me-or-fight-me') && !res.body.includes(pkg.trim()), `${p} leaked package.json`);
  }
});

test('P-server-5: a missing file returns 404', T, async (t) => {
  const { port } = await startApp(t);
  for (const p of ['/no-such-file-here.js', '/js/no-such-dir/x.css']) {
    const res = await rawRequest({ port, path: p });
    assert.equal(res.status, 404, `${p} should be 404`);
  }
});

test('P-server-6: POST returns 405', T, async (t) => {
  const { port } = await startApp(t);
  for (const p of ['/', '/api/ping', '/js/app.js']) {
    const res = await rawRequest({ port, method: 'POST', path: p });
    assert.equal(res.status, 405, `POST ${p} should be 405`);
  }
});

test('P-server-7: every response (200, 404, 405) has the exact S1 CSP and Cache-Control: no-store', T, async (t) => {
  const { port } = await startApp(t);
  const cases = [
    { method: 'GET', path: '/', status: 200 },
    { method: 'GET', path: '/api/ping', status: 200 },
    { method: 'GET', path: '/js/app.js', status: 200 },
    { method: 'GET', path: '/no-such-file-here.js', status: 404 },
    { method: 'GET', path: '/../package.json', status: 404 },
    { method: 'POST', path: '/', status: 405 },
  ];
  for (const c of cases) {
    const res = await rawRequest({ port, method: c.method, path: c.path });
    assert.equal(res.status, c.status, `${c.method} ${c.path} status`);
    assert.equal(res.headers['content-security-policy'], CSP, `${c.method} ${c.path} CSP`);
    assert.equal(res.headers['cache-control'], 'no-store', `${c.method} ${c.path} Cache-Control`);
  }
});

test('P-server-8: the server listens on 127.0.0.1 only', T, async (t) => {
  const { port, result } = await startApp(t);
  assert.ok(result && result.server, 'start must return { server, url }');
  assert.equal(result.server.address().address, '127.0.0.1');
  const others = Object.values(os.networkInterfaces()).flat().filter((i) => i && !i.internal && i.family === 'IPv4');
  for (const iface of others) {
    const r = await tryConnect(iface.address, port);
    assert.notEqual(r, 'connected', `the server answered on ${iface.address}, which is not 127.0.0.1`);
  }
});

test('P-server-9: starting a second time on the same port returns alreadyRunning', T, async (t) => {
  const { port } = await startApp(t);
  const start = needStart();
  const second = await start({ port, root: PUBLIC });
  t.after(() => closeServer(second && second.server));
  assert.equal(second.alreadyRunning, true);
  assert.equal(second.url, `http://localhost:${port}`);
  const ping = await rawRequest({ port, path: '/api/ping' });
  assert.equal(ping.status, 200, 'the first server still answers');
});

test('P-server-10: if another program holds the port, start fails with the S1 sentence', T, async (t) => {
  const start = needStart();
  for (const blockerOpts of [{}, { status: 404, body: 'Not here', type: 'text/plain' }]) {
    const port = await getFreePort();
    const blocker = await startBlocker(port, blockerOpts);
    t.after(() => closeServer(blocker));
    let result;
    let error;
    try {
      result = await start({ port, root: PUBLIC });
    } catch (e) {
      error = e;
    }
    if (result && result.server) await closeServer(result.server);
    assert.ok(error, `start should fail when another program holds port ${port}, got ${JSON.stringify(result && { alreadyRunning: result.alreadyRunning, url: result.url })}`);
    // server.js Details: the sentence uses the actual port number in place of 5177.
    assert.equal(error.message, PORT_SENTENCE(port));
  }
});

test('P-server-11: with open:true the opener is called exactly once with http://localhost:<port>; open:false never', T, async (t) => {
  needStart();
  // a) starts listening
  const calls = [];
  const { port } = await startApp(t, { open: true, opener: (u) => calls.push(u) });
  await wait(150);
  assert.deepEqual(calls, [`http://localhost:${port}`], 'opener after listening');

  // b) already running
  const calls2 = [];
  const second = await server.start({ port, root: PUBLIC, open: true, opener: (u) => calls2.push(u) });
  t.after(() => closeServer(second && second.server));
  await wait(150);
  assert.equal(second.alreadyRunning, true);
  assert.deepEqual(calls2, [`http://localhost:${port}`], 'opener when already running');

  // c) an opener that throws doesn't stop the server
  let thrown = 0;
  const { port: port3 } = await startApp(t, { open: true, opener: () => { thrown++; throw new Error('no browser here'); } });
  await wait(150);
  assert.equal(thrown, 1);
  const ping = await rawRequest({ port: port3, path: '/api/ping' });
  assert.equal(ping.status, 200, 'server still answers after the opener threw');

  // d) open: false never calls it
  const calls4 = [];
  await startApp(t, { open: false, opener: (u) => calls4.push(u) });
  const calls5 = [];
  await startApp(t, { opener: (u) => calls5.push(u) });
  await wait(150);
  assert.deepEqual(calls4, [], 'open:false');
  assert.deepEqual(calls5, [], 'open left out');
});

test('P-server-12: the returned url uses localhost, never 127.0.0.1', T, async (t) => {
  const { port, result } = await startApp(t);
  assert.equal(result.url, `http://localhost:${port}`);
  assert.ok(!result.url.includes('127.0.0.1'));
  const second = await server.start({ port, root: PUBLIC });
  t.after(() => closeServer(second && second.server));
  assert.equal(second.url, `http://localhost:${port}`);
});
