// Sessão aberta numa pasta que contém vários projetos: vale o .aidevkit/config.json de cada um.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { appendChanged, readVerifyState } from './lib/session-state.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'verify-gate.mjs');
const NODE = process.execPath;

function workspace() {
  return {
    root: fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vgn-'))),
    home: fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vgnh-')),
  };
}

function writeConfig(dir, config) {
  fs.mkdirSync(path.join(dir, '.aidevkit'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.aidevkit', 'config.json'), typeof config === 'string' ? config : JSON.stringify(config));
}

// Projeto Node cujo teste autodetectado (`node --test`) falha: se ele rodar, o gate bloqueia.
function project(ws, rel, config) {
  const dir = path.join(ws.root, rel);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
  fs.writeFileSync(path.join(dir, 'a.mjs'), 'export {};\n');
  fs.writeFileSync(path.join(dir, 'a.test.mjs'), "throw new Error('AUTODETECTADO-RODOU');\n");
  if (config !== undefined) writeConfig(dir, config);
  appendChanged(ws.home, 's1', path.join(dir, 'a.mjs'));
  return dir;
}

const tests = (script, extra = {}) => ({ verifyGate: { ...extra, commands: { node: { tests: [NODE, '-e', script] } } } });
const mark = (name) => `require('fs').writeFileSync('${name}', process.cwd())`;

function run(ws, { cwd = ws.root, env: extra = {} } = {}) {
  const env = { ...process.env, AIDEVKIT_HOME: ws.home, CLAUDE_PROJECT_DIR: ws.root, ...extra };
  if (!('AIDEVKIT_VERIFY_TIMEOUT_MS' in extra)) delete env.AIDEVKIT_VERIFY_TIMEOUT_MS;
  const input = JSON.stringify({ hook_event_name: 'Stop', session_id: 's1', cwd, stop_hook_active: false });
  const r = spawnSync(NODE, [HOOK], { input, encoding: 'utf8', env, timeout: 120000 });
  const logFile = path.join(ws.home, '.claude', 'aidevkit', 'logs', 'hooks.log');
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { ...r, log, out: r.stdout ? JSON.parse(r.stdout) : null };
}

test('projeto dentro da raiz da sessão usa o comando dele', () => {
  const ws = workspace();
  const dir = project(ws, 'eco/app', tests(mark('rodou')));
  const r = run(ws);
  assert.equal(r.stdout, '', r.stderr);
  assert.equal(fs.readFileSync(path.join(dir, 'rodou'), 'utf8'), dir);
  assert.equal(readVerifyState(ws.home, 's1').verifiedLines, 1);
});

test('dois projetos: cada um com o seu, e a falha de um bloqueia', () => {
  const ws = workspace();
  const a = project(ws, 'a', tests(mark('rodou')));
  project(ws, 'b', tests("console.error('FALHA-DO-B'); process.exit(1)"));
  const r = run(ws);
  assert.equal(r.out?.decision, 'block', r.stderr);
  assert.match(r.out.reason, /FALHA-DO-B/);
  assert.doesNotMatch(r.out.reason, /AUTODETECTADO-RODOU/);
  assert.ok(fs.existsSync(path.join(a, 'rodou')));
});

test('a configuração de um projeto não vaza para o vizinho, nem com a sessão parada dentro dele', () => {
  const ws = workspace();
  const a = project(ws, 'a', tests('process.exit(0)'));
  project(ws, 'b');
  const r = run(ws, { cwd: a });
  assert.equal(r.out?.decision, 'block', r.stderr);
  assert.match(r.out.reason, /em b/);
});

test('camadas: a raiz vale para quem não declara, e o projeto vence a raiz', () => {
  const ws = workspace();
  writeConfig(ws.root, tests(mark('da-raiz')));
  const a = project(ws, 'a');
  const b = project(ws, 'b', tests(mark('do-projeto')));
  const r = run(ws);
  assert.equal(r.stdout, '', r.stderr);
  assert.ok(fs.existsSync(path.join(a, 'da-raiz')));
  assert.ok(fs.existsSync(path.join(b, 'do-projeto')));
  assert.equal(fs.existsSync(path.join(b, 'da-raiz')), false);
});

test('enabled: false desliga só aquele projeto', () => {
  const ws = workspace();
  project(ws, 'a', { verifyGate: { enabled: false } });
  const b = project(ws, 'b', tests(mark('rodou')));
  const r = run(ws);
  assert.equal(r.stdout, '', r.stderr);
  assert.ok(fs.existsSync(path.join(b, 'rodou')));
  assert.equal(readVerifyState(ws.home, 's1').verifiedLines, 2);
});

test('timeoutSec do projeto vale mesmo com a raiz mais curta', () => {
  const ws = workspace();
  writeConfig(ws.root, { verifyGate: { timeoutSec: 1 } });
  const dir = project(ws, 'a', tests(`setTimeout(() => { ${mark('rodou')} }, 2500)`, { timeoutSec: 60 }));
  const r = run(ws);
  assert.equal(r.stdout, '', r.stderr);
  assert.ok(fs.existsSync(path.join(dir, 'rodou')));
});

test('JSON quebrado no projeto: autodetecção, com aviso', () => {
  const ws = workspace();
  project(ws, 'a', '{ quebrado');
  const r = run(ws);
  assert.equal(r.out?.decision, 'block', r.stderr);
  assert.match(r.log.at(-1).warnings, /JSON inválido/);
});

test('JSON quebrado na raiz: avisa mesmo com a sessão parada em outra pasta', () => {
  const ws = workspace();
  writeConfig(ws.root, '{ quebrado');
  const a = project(ws, 'a', tests('process.exit(0)'));
  const r = run(ws, { cwd: a });
  assert.match(r.out?.systemMessage ?? '', /JSON inválido/, r.stderr);
  assert.equal(r.log.at(-1).outcome, 'pass');
});
