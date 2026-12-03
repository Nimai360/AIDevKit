import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCommand, summarize } from './run.mjs';

const js = (code) => ({ stack: 'node', kind: 'tests', cwd: os.tmpdir(), argv: [process.execPath, '-e', code], label: 'node -e', reason: 'teste' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('exit 0 captura stdout', async () => {
  const r = await runCommand(js("console.log('ok')"), { timeoutMs: 10000 });
  assert.equal(r.code, 0); assert.equal(r.stdout, 'ok\n');
  assert.equal(r.timedOut, false); assert.equal(r.skipped, false);
  assert.ok(r.durationMs >= 0);
});

test('exit 1 captura stderr', async () => {
  const r = await runCommand(js("console.error('ruim');process.exit(1)"), { timeoutMs: 10000 });
  assert.equal(r.code, 1); assert.match(r.stderr, /ruim/);
});

test('timeout mata filho e neto', async () => {
  const pidFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dk-run-')), 'neto.pid');
  const code = `const { spawn } = require('node:child_process');
    const c = spawn(process.execPath, ['-e', 'setInterval(()=>{},1e3)'], { stdio: 'inherit' });
    require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));
    setInterval(() => {}, 1e3);`;
  const t0 = Date.now();
  // O neto precisa nascer ANTES do timeout. Com 500 ms, sob a suíte em paralelo, o filho
  // às vezes nem tinha subido o neto quando o taskkill rodou (flake). 3 s cobre a partida
  // de dois node.exe sob carga; o limite de tempo abaixo segue provando que o timeout corta.
  const r = await runCommand(js(code), { timeoutMs: 3000 });
  assert.equal(r.timedOut, true);
  assert.ok(Date.now() - t0 < 10000, `demorou ${Date.now() - t0} ms`);
  assert.ok(fs.existsSync(pidFile), 'neto não nasceu antes do timeout (máquina sob carga extrema?)');
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  assert.ok(pid > 0);
  await sleep(1000);
  assert.throws(() => process.kill(pid, 0));
});

test('binário ausente → skipped', async () => {
  const r = await runCommand({ stack: 'node', kind: 'tests', cwd: os.tmpdir(), argv: ['deviakit-nao-existe-xyz'] }, { timeoutMs: 5000 });
  assert.equal(r.skipped, true);
});

test('ANSI e CR removidos', async () => {
  const r = await runCommand(js(String.raw`process.stdout.write("\x1b[31mX\x1b[0m\r\n")`), { timeoutMs: 10000 });
  assert.equal(r.stdout, 'X\n');
});

test('maxBytes corta', async () => {
  const r = await runCommand(js("process.stdout.write('x'.repeat(3*1024*1024))"), { timeoutMs: 20000, maxBytes: 1024 });
  assert.ok(r.stdout.length <= 1024, String(r.stdout.length));
  assert.equal(r.code, 0);
});

test('NODE_TEST_CONTEXT não vaza para o comando', async () => {
  const r = await runCommand(js('console.log(String(process.env.NODE_TEST_CONTEXT))'), { timeoutMs: 10000, env: { ...process.env, NODE_TEST_CONTEXT: 'child-v8' } });
  assert.equal(r.stdout, 'undefined\n');
});

const lines = (n, p) => Array.from({ length: n }, (_, i) => `${p}${i}`);

test('summarize ≤ max', () => {
  const s = summarize('cab', [{ title: '[a]', lines: lines(40, 'a') }, { title: '[b]', lines: lines(40, 'b') }], 30);
  const out = s.split('\n');
  assert.equal(out.length, 30);
  assert.equal(out[0], 'cab');
  assert.match(out[29], /^… \+\d+ linhas omitidas$/);
});

test('summarize cabe inteiro', () => {
  const s = summarize('cab', [{ title: '[a]', lines: ['1', '2', '3'] }]);
  assert.deepEqual(s.split('\n'), ['cab', '[a]', '1', '2', '3']);
  assert.ok(!s.includes('omitidas'));
});
