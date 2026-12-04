import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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
  const childEnv = { ...baseEnv, AIDEVKIT_HOME: home, ...env };
  delete childEnv.CLAUDE_PROJECT_DIR;
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: childEnv, timeout: 120000 });
  const logFile = path.join(home, '.claude', 'aidevkit', 'logs', 'hooks.log');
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
  fs.mkdirSync(path.join(t.root, '.aidevkit'));
  fs.writeFileSync(path.join(t.root, '.aidevkit', 'config.json'), JSON.stringify({ verifyGate: { enabled: false } }));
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
  const r = run(t, { env: { AIDEVKIT_VERIFY_TIMEOUT_MS: '1' } });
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
  fs.writeFileSync(path.join(t.home, '.claude', 'aidevkit', 'state', 's1.verify.json'), '{');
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
  const marker = path.join(t.root, '.aidevkit', 'state', 'graph-dirty');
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

// ---- Fase 7 T013: H10 usa os testes afetados (testmap) ----
// Projeto "ts" com vitest falso (registra o argv e falha se existir o arquivo FAIL).
function setupTestmap({ config } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vgt-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vgth-'));
  const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  w('package.json', '{"name":"acme","private":true,"type":"module"}\n');
  w('node_modules/vitest/package.json', '{"name":"vitest","bin":"cli.mjs"}\n');
  w('node_modules/vitest/cli.mjs',
    "import fs from 'node:fs';\nfs.appendFileSync('argv.log', process.argv.slice(2).join(' ') + String.fromCharCode(10));\n"
    + "if (fs.existsSync('FAIL')) { console.log('FAIL ' + process.argv.slice(2).join(' ')); process.exit(1); }\n");
  w('src/calc.js', 'export const add = (a, b) => a + b;\n');
  w('src/other.js', 'export const x = 1;\n');
  for (const n of ['calc', 'pipeline', 'slow']) w(`test/${n}.test.js`, '// teste\n');
  const hash = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex');
  const mk = (n, src) => ({ id: `ts:test/${n}.test.js`, project: 'web', file: `test/${n}.test.js`, filter: `test/${n}.test.js`, source: 'coverage', covers: [{ file: src }] });
  const testmap = {
    version: 1, generatedAt: new Date().toISOString(), commit: null, tools: {},
    projects: [{ id: 'web', stack: 'ts', root: '.', manifest: 'package.json' }],
    tests: [mk('calc', 'src/calc.js'), mk('pipeline', 'src/calc.js'), mk('slow', 'src/other.js')],
    sources: Object.fromEntries(['src/calc.js', 'src/other.js', 'test/calc.test.js', 'test/pipeline.test.js', 'test/slow.test.js'].map((f) => [f, { hash: hash(f) }])),
  };
  fs.mkdirSync(path.join(root, '.aidevkit'));
  fs.writeFileSync(path.join(root, '.aidevkit', 'testmap.json'), JSON.stringify(testmap));
  if (config) fs.writeFileSync(path.join(root, '.aidevkit', 'config.json'), JSON.stringify(config));
  const file = path.join(root, 'src', 'calc.js');
  appendChanged(home, 's1', file);
  return { root, home, file, argv: () => (fs.existsSync(path.join(root, 'argv.log')) ? fs.readFileSync(path.join(root, 'argv.log'), 'utf8') : '') };
}

test('H10 com testmap roda só os testes afetados', () => {
  const t = setupTestmap();
  const r = run(t);
  assert.equal(r.status, 0, r.stderr);
  const argv = t.argv();
  assert.match(argv, /calc\.test\.js/);
  assert.match(argv, /pipeline\.test\.js/);
  assert.doesNotMatch(argv, /slow\.test\.js/);
});

test('H10 falha de teste afetado bloqueia com o nome', () => {
  const t = setupTestmap();
  fs.writeFileSync(path.join(t.root, 'FAIL'), '');
  const out = JSON.parse(run(t).stdout);
  assert.equal(out.decision, 'block');
  assert.ok(out.reason.split('\n').length <= 30);
  assert.match(out.reason, /calc\.test\.js/);
});

test('H10 testmap corrompido → fail-open com linha no log', () => {
  const t = setupTestmap();
  fs.writeFileSync(path.join(t.root, '.aidevkit', 'testmap.json'), '{');
  const r = run(t);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!t.argv().includes('slow.test.js'));
  assert.ok(r.log.some((l) => /testmap/.test(String(l.testmap ?? ''))), JSON.stringify(r.log));
});

test('H10 testmap.enabled=false ignora o testmap', () => {
  const t = setupTestmap({ config: { testmap: { enabled: false } } });
  run(t);
  // fallback da Fase 3: vitest related <arquivo alterado>
  assert.match(t.argv(), /^related .*calc\.js/);
});

test('H10 sem testmap = fallback da Fase 3', () => {
  const t = setupTestmap();
  fs.rmSync(path.join(t.root, '.aidevkit', 'testmap.json'));
  run(t);
  assert.match(t.argv(), /^related .*calc\.js/);
});
