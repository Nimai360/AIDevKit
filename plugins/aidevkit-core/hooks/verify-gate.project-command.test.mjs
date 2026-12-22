// Comando de teste declarado pelo projeto (`verifyGate.commands.<stack>.tests` em .aidevkit/config.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { appendChanged, readVerifyState } from './lib/session-state.mjs';
import { testCommandsFor } from './lib/gate-tests.mjs';
import { artifactsDirFor, resolveGroups } from './lib/verifiers/index.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'verify-gate.mjs');
const NODE = process.execPath;

// Projeto PHP com phpunit "do host" que deixa marca se rodar (via `php vendor/bin/phpunit`).
function setup(config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vgp-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vgph-'));
  fs.writeFileSync(path.join(root, 'composer.json'), '{}');
  fs.mkdirSync(path.join(root, 'vendor', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(root, 'vendor', 'bin', 'phpunit'), `<?php file_put_contents(__DIR__ . '/../../phpunit-rodou', '1'); exit(0);\n`);
  const file = path.join(root, 'a.php');
  fs.writeFileSync(file, '<?php\necho 1;\n');
  fs.mkdirSync(path.join(root, '.aidevkit'));
  const cfgFile = path.join(root, '.aidevkit', 'config.json');
  if (config !== undefined) fs.writeFileSync(cfgFile, typeof config === 'string' ? config : JSON.stringify(config));
  appendChanged(home, 's1', file);
  return { root, home, file };
}

function run({ root, home }) {
  const env = { ...process.env, AIDEVKIT_HOME: home };
  delete env.CLAUDE_PROJECT_DIR;
  const input = JSON.stringify({ hook_event_name: 'Stop', session_id: 's1', cwd: root, stop_hook_active: false });
  const r = spawnSync(NODE, [HOOK], { input, encoding: 'utf8', env, timeout: 120000 });
  const logFile = path.join(home, '.claude', 'aidevkit', 'logs', 'hooks.log');
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { ...r, log, out: r.stdout ? JSON.parse(r.stdout) : null };
}

const phpTests = (argv) => ({ verifyGate: { commands: { php: { tests: argv } } } });
const hostPhpunitRan = (t) => fs.existsSync(path.join(t.root, 'phpunit-rodou'));

test('comando declarado roda na raiz do projeto e o phpunit do host não roda', () => {
  const t = setup(phpTests([NODE, '-e', "require('fs').writeFileSync('declarado-rodou', process.cwd())"]));
  const r = run(t);
  assert.equal(r.stdout, '', r.stderr);
  assert.equal(fs.readFileSync(path.join(t.root, 'declarado-rodou'), 'utf8'), fs.realpathSync(t.root));
  assert.equal(hostPhpunitRan(t), false);
  assert.equal(r.log[0].outcome, 'pass');
});

test('declarado sai 0 → allow, cursor avança', () => {
  const t = setup(phpTests([NODE, '-e', 'process.exit(0)']));
  const r = run(t);
  assert.equal(r.stdout, '');
  assert.equal(readVerifyState(t.home, 's1').verifiedLines, 1);
});

test('declarado sai ≠ 0 → block com a saída dele', () => {
  const t = setup(phpTests([NODE, '-e', "console.error('FALHA-DO-PROJETO'); process.exit(3)"]));
  const r = run(t);
  assert.equal(r.out.decision, 'block');
  assert.match(r.out.reason, /FALHA-DO-PROJETO/);
  assert.equal(hostPhpunitRan(t), false);
});

test('sem declaração → phpunit do host, como hoje', () => {
  const t = setup(undefined);
  const r = run(t);
  assert.equal(r.stdout, '', r.stderr);
  assert.equal(hostPhpunitRan(t), true);
});

test('declaração inválida → autodetecção + aviso, sem derrubar', () => {
  for (const bad of [[], 'bash x.sh', [1, 2]]) {
    const t = setup(phpTests(bad));
    const r = run(t);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(hostPhpunitRan(t), true, JSON.stringify(bad));
    assert.match(r.log[0].warnings, /commands\.php\.tests/);
    assert.match(r.out.systemMessage, /commands\.php\.tests/);
  }
});

test('JSON quebrado → autodetecção + erro registrado', () => {
  const t = setup('{ quebrado');
  const r = run(t);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(hostPhpunitRan(t), true);
  assert.ok(r.log.some((l) => /JSON inválido/.test(JSON.stringify(l))), JSON.stringify(r.log));
});

test('declarar php não afeta node', () => {
  const t = setup(phpTests([NODE, '-e', 'process.exit(0)']));
  const groups = resolveGroups([path.join(t.root, 'a.php')], { root: t.root });
  const ctx = { root: t.root, artifactsDir: artifactsDirFor(t.root), config: phpTests(['x']), notes: [] };
  const cmds = testCommandsFor(groups, ctx);
  assert.deepEqual(cmds.map((c) => c.argv), [['x']]);
  fs.writeFileSync(path.join(t.root, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
  fs.writeFileSync(path.join(t.root, 'b.mjs'), 'export {};\n');
  fs.mkdirSync(path.join(t.root, 'node_modules'));
  const nodeGroups = resolveGroups([path.join(t.root, 'b.mjs')], { root: t.root });
  const nodeCmds = testCommandsFor(nodeGroups, ctx);
  assert.ok(nodeCmds.every((c) => c.reason !== 'config'), JSON.stringify(nodeCmds));
});

test('comando declarado inexistente → aviso claro, não aprova em silêncio', () => {
  const t = setup(phpTests(['comando-que-nao-existe-aidevkit', 'x']));
  const r = run(t);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.out.systemMessage, /comando-que-nao-existe-aidevkit/);
  assert.equal(r.log[0].outcome, 'unverified');
  assert.equal(readVerifyState(t.home, 's1').verifiedLines, 0);
});

test('estouro de prazo continua liberando com o aviso', () => {
  const t = setup(phpTests([NODE, '-e', 'setTimeout(()=>{},60000)']));
  const env = { ...process.env, AIDEVKIT_HOME: t.home, AIDEVKIT_VERIFY_TIMEOUT_MS: '1500' };
  delete env.CLAUDE_PROJECT_DIR;
  const input = JSON.stringify({ hook_event_name: 'Stop', session_id: 's1', cwd: t.root, stop_hook_active: false });
  const r = spawnSync(NODE, [HOOK], { input, encoding: 'utf8', env, timeout: 60000 });
  assert.match(JSON.parse(r.stdout).systemMessage, /tempo esgotado/);
});
