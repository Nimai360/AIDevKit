// Ferramenta do stack ausente não reprova o gate (vira skip), e .cmd/.bat rodam sem shell no Windows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runCommand, planSpawn } from './run.mjs';
import { appendChanged } from '../session-state.mjs';

const HOOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../verify-gate.mjs');
const IS_WIN = process.platform === 'win32';
const tmp = (p) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p)));
const cmd = (argv, cwd = os.tmpdir()) => ({ stack: 'go', kind: 'tests', cwd, argv, label: 'x', reason: 'teste' });

test('nome simples fora do PATH → skipped, sem spawn', async () => {
  const empty = tmp('dk-path-');
  const r = await runCommand(cmd(['go', 'test', './...']), { timeoutMs: 5000, env: { ...process.env, PATH: empty, Path: empty } });
  assert.equal(r.skipped, true);
  assert.equal(r.code, null);
});

test('windows: .cmd por nome (PATH) e .bat por caminho absoluto rodam com os argumentos', { skip: !IS_WIN }, async () => {
  const bin = tmp('dk-bin-');
  fs.writeFileSync(path.join(bin, 'fakemvn.cmd'), '@echo off\r\necho ARGS=%*\r\n');
  fs.writeFileSync(path.join(bin, 'gradlew.bat'), '@echo off\r\necho WRAP=%1 %2\r\nexit /b 3\r\n');
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const a = await runCommand(cmd(['fakemvn', '-q', 'test', '-Dtest=com.acme.ATest,B']), { timeoutMs: 10000, env });
  assert.equal(a.code, 0, a.stderr);
  assert.match(a.stdout, /ARGS=-q test "?-Dtest=com\.acme\.ATest,B"?/);
  const b = await runCommand(cmd([path.join(bin, 'gradlew.bat'), '-q', 'classes']), { timeoutMs: 10000, env });
  assert.equal(b.code, 3);
  assert.match(b.stdout, /WRAP=-q classes/);
});

test('windows: argumento com % para .cmd é recusado (não vira expansão do cmd.exe)', { skip: !IS_WIN }, () => {
  const bin = tmp('dk-bin-');
  fs.writeFileSync(path.join(bin, 'x.cmd'), '@echo off\r\n');
  assert.ok(planSpawn([path.join(bin, 'x.cmd'), '%PATH%']).error);
});

test('windows: saída 9009 (stub do WindowsApps / "não reconhecido") → skipped', { skip: !IS_WIN }, async () => {
  const r = await runCommand(cmd([process.execPath, '-e', 'process.exit(9009)']), { timeoutMs: 10000 });
  assert.equal(r.skipped, true);
});

test('H10: projeto Go sem `go` instalado → allow (skip), não bloqueia', () => {
  const root = tmp('dk-vg-go-');
  fs.writeFileSync(path.join(root, 'go.mod'), 'module acme\n');
  fs.mkdirSync(path.join(root, 'a'));
  const file = path.join(root, 'a', 'a.go');
  fs.writeFileSync(file, 'package a\n');
  const home = tmp('dk-vgh-');
  appendChanged(home, 's1', file);
  const empty = tmp('dk-path-');
  const env = { ...process.env, AIDEVKIT_HOME: home, PATH: empty, Path: empty };
  delete env.CLAUDE_PROJECT_DIR;
  const input = JSON.stringify({ hook_event_name: 'Stop', session_id: 's1', cwd: root, stop_hook_active: false });
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env, timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '', `não devia bloquear: ${r.stdout}`);
  const log = fs.readFileSync(path.join(home, '.claude', 'aidevkit', 'logs', 'hooks.log'), 'utf8');
  assert.match(log, /"outcome":"pass"/);
  assert.match(log, /"stacks":\["go"\]/);
});
