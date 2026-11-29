// Test helper for server.js tests: a spare port, and raw HTTP requests that send the path
// exactly as given (no URL clean-up), so path-escape attempts reach the server unchanged.
import http from 'node:http';
import net from 'node:net';

export function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

export function rawRequest({ port, method = 'GET', path = '/', host = '127.0.0.1', timeout = 3000 }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port, method, path, agent: false, timeout }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error(`request ${method} ${path} timed out after ${timeout} ms`)));
    req.on('error', reject);
    req.end();
  });
}

// Try a plain TCP connection; resolves 'connected' or the error code.
export function tryConnect(host, port, timeout = 1500) {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port });
    const done = (v) => { sock.destroy(); resolve(v); };
    sock.setTimeout(timeout, () => done('timeout'));
    sock.on('connect', () => done('connected'));
    sock.on('error', (e) => done(e.code || String(e)));
  });
}

// A different program holding a port: answers every request with the given status and body.
export function startBlocker(port, { status = 200, body = '{"app":"something-else"}', type = 'application/json' } = {}) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      res.writeHead(status, { 'content-type': type, connection: 'close' });
      res.end(body);
    });
    srv.on('error', reject);
    srv.listen(port, '127.0.0.1', () => resolve(srv));
  });
}

export function closeServer(server) {
  return new Promise((resolve) => {
    if (!server || typeof server.close !== 'function') return resolve();
    try { server.closeAllConnections?.(); } catch {}
    try { server.close(() => resolve()); } catch { resolve(); }
    setTimeout(resolve, 1000).unref();
  });
}
