import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mcpHandshake, mcpHttpHandshake } from '../src/lib/mcp-handshake.mjs';
import { planSpawn } from '../src/lib/exec.mjs';

const WIN = process.platform === 'win32';
const REPLY = { jsonrpc: '2.0', id: 1, result: { serverInfo: { name: 'Acme MCP' } } };

// Servidor HTTP efêmero; `handler` decide a resposta. Devolve { url, seen } e fecha ao fim do teste.
async function serve(t, handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method, accept: req.headers.accept, body: body ? JSON.parse(body) : null });
      handler(req, res);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  return { url: `http://127.0.0.1:${server.address().port}/mcp`, seen };
}

function tmp(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-hs-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

const ANSWER_SCRIPT = [
  "process.stdin.on('data', (d) => {",
  "  const m = JSON.parse(String(d).split(String.fromCharCode(10))[0]);",
  "  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { serverInfo: { name: 'Acme' } } }) + String.fromCharCode(10));",
  '});',
].join(String.fromCharCode(10));

test('http SSE', async (t) => {
  const s = await serve(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`event: message\ndata: ${JSON.stringify(REPLY)}\n\n`);
  });
  assert.deepEqual(await mcpHttpHandshake(s.url), { ok: true, serverName: 'Acme MCP' });
  assert.equal(s.seen[0].method, 'POST');
  assert.match(s.seen[0].accept, /text\/event-stream/);
  assert.equal(s.seen[0].body.method, 'initialize');
});

test('http JSON', async (t) => {
  const s = await serve(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(REPLY));
  });
  assert.deepEqual(await mcpHttpHandshake(s.url), { ok: true, serverName: 'Acme MCP' });
});

test('http 500', async (t) => {
  const s = await serve(t, (req, res) => { res.writeHead(500); res.end('x'); });
  const r = await mcpHttpHandshake(s.url);
  assert.equal(r.ok, false);
  assert.match(r.error, /500/);
});

test('http recusado', async (t) => {
  const s = await serve(t, (req, res) => res.end());
  const closed = s.url; // porta ainda aberta; fecha antes de chamar
  const port = new URL(closed).port;
  const probe = http.createServer();
  await new Promise((r) => probe.listen(0, '127.0.0.1', r));
  const freePort = probe.address().port;
  await new Promise((r) => probe.close(r));
  const r = await mcpHttpHandshake(`http://127.0.0.1:${freePort}/mcp`, { timeoutMs: 3000 });
  assert.equal(r.ok, false);
  assert.ok(!r.timedOut);
  assert.notEqual(String(freePort), port);
});

test('http timeout', async (t) => {
  const s = await serve(t, () => { /* nunca responde */ });
  const r = await mcpHttpHandshake(s.url, { timeoutMs: 200 });
  assert.equal(r.ok, false);
  assert.equal(r.timedOut, true);
});

test('stdio timeout', async () => {
  const r = await mcpHandshake('node', ['-e', 'setInterval(()=>{},1000)'], {}, { timeoutMs: 200 });
  assert.equal(r.ok, false);
  assert.equal(r.timedOut, true);
});

test('stdio ok (regressão)', async () => {
  assert.deepEqual(await mcpHandshake('node', ['-e', ANSWER_SCRIPT], {}), { ok: true, serverName: 'Acme' });
});

test('stdio: comando inexistente não é timeout', async () => {
  const r = await mcpHandshake('acme-comando-inexistente', [], {});
  assert.equal(r.ok, false);
  assert.ok(!r.timedOut);
});

test('planSpawn fora do Windows', { skip: WIN && 'só fora do Windows' }, () => {
  const p = planSpawn('npx', ['-y', 'acme@1.0.0'], process.env);
  assert.equal(p.file, 'npx');
  assert.deepEqual(p.args, ['-y', 'acme@1.0.0']);
});

test('windows .cmd resolve via planSpawn', { skip: !WIN && 'só no Windows' }, async (t) => {
  const d = tmp(t);
  const script = path.join(d, 'server.mjs');
  fs.writeFileSync(script, ANSWER_SCRIPT);
  fs.writeFileSync(path.join(d, 'acme-mcp.cmd'), `@node "${script}" %*\r\n`);
  const r = await mcpHandshake('acme-mcp', [], { PATH: `${d}${path.delimiter}${process.env.PATH ?? process.env.Path}` });
  assert.deepEqual(r, { ok: true, serverName: 'Acme' });
});

test('windows mata a árvore no timeout', { skip: !WIN && 'só no Windows' }, async (t) => {
  const d = tmp(t);
  const pidFile = path.join(d, 'pid.txt');
  const long = path.join(d, 'long.mjs');
  fs.writeFileSync(long, `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`.replace('require(', 'process.getBuiltinModule('));
  fs.writeFileSync(path.join(d, 'acme-long.cmd'), `@node "${long}" %*\r\n`);
  const r = await mcpHandshake('acme-long', [], { PATH: `${d}${path.delimiter}${process.env.PATH ?? process.env.Path}` }, { timeoutMs: 1500 });
  assert.equal(r.timedOut, true);
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const until = Date.now() + 3000;
  while (alive() && Date.now() < until) await new Promise((res) => setTimeout(res, 100));
  assert.equal(alive(), false);
});
