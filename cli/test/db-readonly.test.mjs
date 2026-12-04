// Aceite da fase 6: o DBHub real, configurado pelo dbhub.toml do plugin, recusa DML.
// Baixa o pacote via npx: só roda com AIDEVKIT_TOOLCHAIN_TESTS=1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { planSpawn } from '../src/lib/exec.mjs';
import { killTree } from '../src/lib/mcp-handshake.mjs';

const KIT = fileURLToPath(new URL('../../', import.meta.url));
const TOML = path.join(KIT, 'plugins', 'aidevkit-db', 'dbhub.toml');
const DBHUB = '@bytebase/dbhub@2.1.0';
const TIMEOUT_MS = 120000;
const MIN_NODE = [22, 13]; // o DBHub e o node:sqlite do teste dependem de Node >= 22.13
const DSN = 'sqlite:///./acme.db';

function skipReason() {
  if (process.env.AIDEVKIT_TOOLCHAIN_TESTS !== '1') return 'AIDEVKIT_TOOLCHAIN_TESTS != 1';
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < MIN_NODE[0] || (major === MIN_NODE[0] && minor < MIN_NODE[1])) return `Node ${process.versions.node} < 22.13`;
  if (!fs.existsSync(TOML)) return 'plugins/aidevkit-db/dbhub.toml ausente';
  if (!planSpawn('npx', ['--version'], process.env) && process.platform === 'win32') return 'npx indisponível';
  return false;
}
const SKIP = skipReason();

// SQLite temporário criado em processo filho.
function makeDb(file) {
  const script = [
    "const { DatabaseSync } = require('node:sqlite');",
    `const db = new DatabaseSync(${JSON.stringify(file)});`,
    "db.exec('create table orders(id integer primary key, total real)');",
    "db.exec(\"insert into orders(total) values (10.5), (20)\");",
    'db.close();',
  ].join(' ');
  const r = spawnSync(process.execPath, ['--no-warnings', '-e', script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}

// Cliente MCP mínimo: JSON-RPC por linha sobre stdio.
function startServer(cwd, toml, env) {
  const p = planSpawn('npx', ['-y', DBHUB, '--config', toml], { ...process.env, ...env });
  const child = spawn(p.file, p.args, { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...p.opts });
  const pending = new Map();
  let buf = '';
  let output = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => { output += d; });
  child.stdout.on('data', (d) => {
    output += d;
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      try {
        const msg = JSON.parse(line);
        pending.get(msg.id)?.(msg);
      } catch { /* log do servidor, não JSON-RPC */ }
    }
  });
  const exited = new Promise((resolve) => child.on('close', (code) => resolve(code)));
  let nextId = 0;
  const send = (obj) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...obj })}\n`);
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => reject(new Error(`${method}: sem resposta em ${TIMEOUT_MS} ms\n${output}`)), TIMEOUT_MS);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    send({ id, method, params });
  });
  return {
    child, exited, request, output: () => output, notify: (method) => send({ method }),
    stop: () => killTree(child),
  };
}

const textOf = (res) => (res.result?.content ?? []).map((c) => c.text).join('\n');

test('DBHub real: somente leitura', { skip: SKIP, timeout: TIMEOUT_MS * 3 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-dbhub-'));
  makeDb(path.join(dir, 'acme.db'));
  const toml = path.join(dir, 'dbhub.toml');
  fs.copyFileSync(TOML, toml);
  const srv = startServer(dir, toml, { AIDEVKIT_DB_DSN: DSN });
  t.after(async () => {
    srv.stop();
    await srv.exited;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // o SQLite pode demorar a soltar o arquivo
  });

  const init = await srv.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'acme-test', version: '0' } });
  assert.ok(init.result, JSON.stringify(init));
  srv.notify('notifications/initialized');

  await t.test('tools/list expõe search_objects e execute_sql somente leitura', async () => {
    const list = await srv.request('tools/list', {});
    const tools = list.result.tools;
    const names = tools.map((x) => x.name);
    for (const n of ['execute_sql', 'search_objects']) assert.ok(names.includes(n), names.join(','));
    assert.match(tools.find((x) => x.name === 'execute_sql').description, /READ-ONLY/);
    assert.ok(!names.includes('explain_sql') && !names.includes('health_check'), names.join(','));
  });

  const sql = (statement) => srv.request('tools/call', { name: 'execute_sql', arguments: { sql: statement } });

  await t.test('DML falha com READONLY_VIOLATION', async () => {
    for (const stmt of ['DROP TABLE orders', 'DELETE FROM orders', 'INSERT INTO orders(total) VALUES (9)', 'UPDATE orders SET total=0']) {
      const res = await sql(stmt);
      assert.equal(res.result?.isError, true, `${stmt}: ${JSON.stringify(res)}`);
      assert.match(textOf(res), /READONLY_VIOLATION/, stmt);
    }
  });

  await t.test('dados intactos', async () => {
    const res = await sql('SELECT count(*) AS c FROM orders');
    assert.notEqual(res.result?.isError, true, JSON.stringify(res));
    assert.match(textOf(res), /"c":\s*2/);
  });

  await t.test('search_objects lista a tabela', async () => {
    const res = await srv.request('tools/call', { name: 'search_objects', arguments: { object_type: 'table' } });
    assert.notEqual(res.result?.isError, true, JSON.stringify(res));
    assert.match(textOf(res), /orders/);
  });
});

test('DBHub real: DSN ausente falha no load sem vazar a DSN', { skip: SKIP, timeout: TIMEOUT_MS }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-dbhub-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const toml = path.join(dir, 'dbhub.toml');
  fs.copyFileSync(TOML, toml);
  const env = { ...process.env };
  delete env.AIDEVKIT_DB_DSN;
  const p = planSpawn('npx', ['-y', DBHUB, '--config', toml], env);
  const child = spawn(p.file, p.args, { cwd: dir, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...p.opts });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  t.after(() => killTree(child));
  const code = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve('timeout'), TIMEOUT_MS - 5000);
    child.on('close', (c) => { clearTimeout(timer); resolve(c); });
  });
  assert.notEqual(code, 'timeout', output);
  assert.notEqual(code, 0, output);
  assert.ok(!output.includes(DSN), 'saída vazou a DSN');
});

test('db-readonly: sem toolchain, os casos ficam em skip', { skip: !SKIP && 'toolchain ativa' }, () => {
  assert.ok(SKIP);
});
