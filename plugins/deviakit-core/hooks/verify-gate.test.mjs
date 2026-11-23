import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { appendChanged, readVerifyState } from './lib/session-state.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, 'verify-gate.mjs');
const FIXTURE = path.join(HERE, 'fixtures', 'verify', 'node');
const OK_SUM = 'export const sum = (a, b) => a + b;\n';
const BROKEN_SUM = 'export const sum = (a, b) => a - b;\n';

// Fixture Node copiada (x.tpl → x) como raiz do projeto + home isolado.
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vg-'));
  const walk = (from, to) => {
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      const a = path.join(from, e.name);
      const b = path.join(to, e.name.replace(/\.tpl$/, ''));
      if (e.isDirectory()) { fs.mkdirSync(b, { recursive: true }); walk(a, b); } else fs.copyFileSync(a, b);
    }
  };
  walk(FIXTURE, root);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vgh-'));
  return { root, home, sum: path.join(root, 'src', 'sum.mjs') };
}

function run({ root, home }, { active = false, raw, env = {}, baseEnv = process.env } = {}) {
  const input = raw ?? JSON.stringify({ hook_event_name: 'Stop', session_id: 's1', cwd: root, stop_hook_active: active });
  const childEnv = { ...baseEnv, DEVIAKIT_HOME: home, ...env };
  delete childEnv.CLAUDE_PROJECT_DIR;
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: childEnv, timeout: 120000 });
  const logFile = path.join(home, '.claude', 'deviakit', 'logs', 'hooks.log');
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { ...r, log };
}

test('sem pendências → allow rápido', () => {
  const t = setup();
  const r = run(t);
  assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.deepEqual(r.log, []);
});

test('teste quebrado → block ≤30 linhas com nome', () => {
  const t = setup();
  fs.writeFileSync(t.sum, BROKEN_SUM);
  appendChanged(t.home, 's1', t.sum);
  const r = run(t);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.decision, 'block');
  assert.ok(out.reason.split('\n').length <= 30, out.reason);
  assert.match(out.reason, /soma 2\+2/);
  assert.match(out.reason, /rodada 1\/2/);
  assert.match(out.reason, /^verify-gate: falhou \(rodada 1\/2\)\. Corrija e termine de novo\.\n\[node tests\] node --test em \./);
  assert.doesNotMatch(out.reason, /\x1b\[/);
  assert.equal(r.log.length, 1);
  assert.equal(r.log[0].hook, 'verify-gate');
  assert.equal(r.log[0].decision, 'block');
  assert.equal(r.log[0].outcome, 'fail');
  assert.equal(r.log[0].round, 1);
  assert.deepEqual(r.log[0].stacks, ['node']);
  assert.equal(typeof r.log[0].durationMs, 'number');
});

test('corrigido → allow e cursor avança', () => {
  const t = setup();
  fs.writeFileSync(t.sum, BROKEN_SUM);
  appendChanged(t.home, 's1', t.sum);
  assert.equal(JSON.parse(run(t).stdout).decision, 'block');
  fs.writeFileSync(t.sum, OK_SUM);
  const r = run(t, { active: true });
  assert.equal(r.stdout, '');
  assert.equal(r.log.length, 2);
  assert.equal(r.log[1].decision, 'allow');
  assert.equal(r.log[1].outcome, 'pass');
  assert.equal(r.log[1].round, 1);
  assert.deepEqual(readVerifyState(t.home, 's1'), { verifiedLines: 1, round: 0 });
  const r3 = run(t, { active: false });
  assert.equal(r3.stdout, '');
  assert.equal(r3.log.length, 2, 'nada pendente não loga');
});

test('3ª falha seguida libera com aviso', () => {
  const t = setup();
  fs.writeFileSync(t.sum, BROKEN_SUM);
  appendChanged(t.home, 's1', t.sum);
  assert.equal(JSON.parse(run(t, { active: false }).stdout).decision, 'block');
  const second = JSON.parse(run(t, { active: true }).stdout);
  assert.equal(second.decision, 'block');
  assert.match(second.reason, /rodada 2\/2/);
  const r = run(t, { active: true });
  const out = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(out), ['systemMessage']);
  assert.match(out.systemMessage, /3ª falha/);
  const last = r.log.at(-1);
  assert.equal(last.decision, 'allow'); assert.equal(last.outcome, 'giveup'); assert.equal(last.round, 3);
  assert.equal(readVerifyState(t.home, 's1').verifiedLines, 0);
});

test('nova cadeia zera rodada', () => {
  const t = setup();
  fs.writeFileSync(t.sum, BROKEN_SUM);
  appendChanged(t.home, 's1', t.sum);
  run(t, { active: false });
  const out = JSON.parse(run(t, { active: false }).stdout);
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /rodada 1\/2/);
});

test('desligado', () => {
  const t = setup();
  fs.writeFileSync(t.sum, BROKEN_SUM);
  appendChanged(t.home, 's1', t.sum);
  fs.mkdirSync(path.join(t.root, '.deviakit'));
  fs.writeFileSync(path.join(t.root, '.deviakit', 'config.json'), JSON.stringify({ verifyGate: { enabled: false } }));
  const r = run(t);
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
});

test('arquivo sem stack → marca verificado', () => {
  const t = setup();
  const readme = path.join(t.root, 'README.md');
  fs.writeFileSync(readme, '# Acme\n');
  appendChanged(t.home, 's1', readme);
  const r = run(t);
  assert.equal(r.stdout, '');
  assert.equal(readVerifyState(t.home, 's1').verifiedLines, 1);
});

test('timeout → allow com aviso, não conta rodada', () => {
  const t = setup();
  fs.writeFileSync(t.sum, BROKEN_SUM);
  appendChanged(t.home, 's1', t.sum);
  const r = run(t, { env: { DEVIAKIT_VERIFY_TIMEOUT_MS: '1' } });
  const out = JSON.parse(r.stdout);
  assert.match(out.systemMessage, /tempo esgotado/);
  assert.equal(r.log.at(-1).outcome, 'timeout');
  assert.equal(r.log.at(-1).decision, 'allow');
  assert.deepEqual(readVerifyState(t.home, 's1'), { verifiedLines: 0, round: 0 });
});

test('estado corrompido → fail-open', () => {
  const t = setup();
  fs.writeFileSync(t.sum, BROKEN_SUM);
  appendChanged(t.home, 's1', t.sum);
  fs.writeFileSync(path.join(t.home, '.claude', 'deviakit', 'state', 's1.verify.json'), '{');
  const r = run(t, { active: true });
  const out = JSON.parse(r.stdout);
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /rodada 1\/2/);
  assert.match(r.log.at(-1).stateError, /ilegível/);
});

test('JSON inválido → allow', () => {
  const t = setup();
  const r = run(t, { raw: 'lixo' });
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  assert.equal(r.log[0].decision, 'error');
});

test('hook Stop com marcador e sem pendências', () => {
  const t = setup();
  const marker = path.join(t.root, '.deviakit', 'state', 'graph-dirty');
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, '2026-11-23T12:00:00.000Z\n');
  // PATH sem graphify (no Windows a chave costuma ser `Path`).
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH'));
  const r = run(t, { baseEnv: env, env: { PATH: '' } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(fs.existsSync(marker), false);
  assert.equal(r.log.length, 1);
  assert.equal(r.log[0].outcome, 'graph-refresh');
  assert.equal(r.log[0].result, 'missing');
});

test('hooks.json registra Stop', () => {
  const { hooks } = JSON.parse(fs.readFileSync(path.join(HERE, 'hooks.json'), 'utf8'));
  const item = hooks.Stop.flatMap((e) => e.hooks).find((h) => h.command.endsWith('verify-gate.mjs"'));
  assert.ok(item, 'Stop sem verify-gate');
  assert.equal(item.type, 'command');
  assert.equal(item.timeout, 600);
});
