// T024: H8 impact-brief (PreToolUse Edit|MultiEdit; contracts/h8-hook.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { handler } from './impact-brief.mjs';
import { DEFAULTS, loadConfig } from './lib/config.mjs';
import { mergeBoundaries } from '../../../cli/src/index/merge.mjs';
import { buildMergedGraph } from '../../../cli/src/index/graph-merge.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, 'impact-brief.mjs');
const KIT = path.resolve(HERE, '..', '..', '..');
const FIX = path.join(KIT, 'cli', 'test', 'fixtures', 'fronteiras');
const PFX = path.join(HERE, 'fixtures', 'impact-brief');
const AFFECTED = fs.readFileSync(path.join(FIX, 'graphify', 'affected-processfile.txt'), 'utf8');
const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const tmp = (p = 'dk-h8-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const kit = (home) => path.join(home, '.claude', 'deviakit');
const fastRun = async () => ({ code: 0, stdout: AFFECTED, stderr: '' });
const END = 'Resumo de impacto entregue uma vez; a próxima tentativa de edição deste arquivo passa.';

function project({ config } = {}) {
  const root = tmp();
  const b = mergeBoundaries([load('boundaries.dotnet.json'), load('boundaries.ts.json')]);
  fs.mkdirSync(path.join(root, '.deviakit'));
  fs.mkdirSync(path.join(root, 'Acme.Receive'));
  fs.copyFileSync(path.join(KIT, 'adapters', 'dotnet', 'test', 'fixtures', 'Acme.Receive', 'Services.cs'), path.join(root, 'Acme.Receive', 'Services.cs'));
  fs.writeFileSync(path.join(root, 'Acme.Receive', 'Notes.cs'), 'namespace Acme.Receive;\n');
  const old = new Date(Date.now() - 3600 * 1000);
  for (const f of ['Services.cs', 'Notes.cs']) fs.utimesSync(path.join(root, 'Acme.Receive', f), old, old);
  fs.writeFileSync(path.join(root, '.deviakit', 'boundaries.json'), JSON.stringify(b));
  fs.writeFileSync(path.join(root, '.deviakit', 'graph.merged.json'), JSON.stringify(buildMergedGraph({ graph: load('graph.json'), boundaries: b }).merged));
  if (config) fs.writeFileSync(path.join(root, '.deviakit', 'config.json'), JSON.stringify(config));
  return root;
}

const payload = (name, root, sid = 's1') => JSON.parse(fs.readFileSync(path.join(PFX, name), 'utf8').replaceAll('<ROOT>', root.replace(/\\/g, '/')).replace('"s1"', JSON.stringify(sid)));
const cfg = (over = {}) => ({ ...structuredClone(DEFAULTS), impactBrief: { ...DEFAULTS.impactBrief, ...over } });
const call = (p, { home = tmp(), config = cfg(), run = fastRun } = {}) => handler(p, { config, home, cwd: p.cwd }, { run });

function proc(input, { home = tmp(), env = {} } = {}) {
  const r = spawnSync(process.execPath, [HOOK], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, DEVIAKIT_HOME: home, DEVIAKIT_GRAPHIFY: 'nao-existe-graphify-xyz', ...env },
  });
  const logFile = path.join(kit(home), 'logs', 'hooks.log');
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { ...r, log, home };
}

test('1ª edição nega com resumo (aceite §7.1)', async () => {
  const d = await call(payload('edit-services.json', project()));
  assert.equal(d.decision, 'deny');
  assert.match(d.reason, /ReceiveController\.Post/);
  assert.ok(d.reason.endsWith(END), d.reason);
  assert.match(d.reason, /^IMPACT Services\.cs/);
});

test('2ª edição passa; outra sessão nega de novo', async () => {
  const root = project();
  const home = tmp();
  assert.equal((await call(payload('edit-services.json', root), { home })).decision, 'deny');
  assert.equal(await call(payload('edit-services.json', root), { home }), undefined);
  assert.equal((await call(payload('edit-services.json', root, 's2'), { home })).decision, 'deny');
});

test('sem impacto libera e não nega depois', async () => {
  const root = project();
  const home = tmp();
  assert.equal(await call(payload('edit-other.json', root), { home }), undefined);
  assert.equal(await call(payload('edit-other.json', root), { home }), undefined);
});

test('modo additionalContext (processo real)', () => {
  const root = project({ config: { impactBrief: { mode: 'additionalContext' } } });
  const r = proc(payload('edit-services.json', root));
  assert.equal(r.status, 0);
  const out = JSON.parse(r.stdout);
  assert.match(out.hookSpecificOutput.additionalContext, /^IMPACT/);
  assert.equal(out.hookSpecificOutput.permissionDecision, undefined);
});

test('processo real nega com permissionDecision deny (graphify ausente, fronteira via boundaries)', () => {
  const r = proc(payload('edit-services.json', project()));
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /DI IFileProcessor->FileProcessor/);
});

test('desligado', async () => {
  assert.equal(await call(payload('edit-services.json', project()), { config: cfg({ enabled: false }) }), undefined);
  const root = project({ config: { impactBrief: { enabled: false } } });
  assert.equal(proc(payload('edit-services.json', root)).stdout, '');
});

test('fail-open', () => {
  const r = proc(fs.readFileSync(path.join(PFX, 'invalid.txt'), 'utf8'));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.ok(r.log.some((l) => l.hook === 'impact-brief' && l.decision === 'error'), JSON.stringify(r.log));
  const noIndex = tmp();
  const p = payload('edit-services.json', noIndex);
  const r2 = proc(p);
  assert.equal(r2.stdout, '');
});

test('graphify ausente sem fronteira libera', async () => {
  const run = async () => ({ notFound: true });
  assert.equal(await call(payload('edit-other.json', project()), { run }), undefined);
});

test('session id hostil', () => {
  const home = tmp();
  const root = project();
  const r = proc(payload('edit-services.json', root, '../../x'), { home });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.ok(r.log.some((l) => l.hook === 'impact-brief' && l.decision === 'error'));
  const outside = fs.readdirSync(path.join(home, '.claude', 'deviakit')).filter((f) => !['logs', 'state'].includes(f));
  assert.deepEqual(outside, []);
  assert.ok(!fs.existsSync(path.join(home, 'x.impact.json')));
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'x.impact.json')));
});

test('não toca o estado da Fase 3', async () => {
  const home = tmp();
  const state = path.join(kit(home), 'state');
  fs.mkdirSync(state, { recursive: true });
  fs.writeFileSync(path.join(state, 's1.changed'), 'a\n');
  fs.writeFileSync(path.join(state, 's1.verify.json'), '{"verifiedLines":1,"round":0}');
  await call(payload('edit-services.json', project()), { home });
  assert.equal(fs.readFileSync(path.join(state, 's1.changed'), 'utf8'), 'a\n');
  assert.equal(fs.readFileSync(path.join(state, 's1.verify.json'), 'utf8'), '{"verifiedLines":1,"round":0}');
  const imp = JSON.parse(fs.readFileSync(path.join(state, 's1.impact.json'), 'utf8'));
  assert.equal(imp.version, 1);
  assert.deepEqual(imp.seen, [process.platform === 'win32' ? 'acme.receive/services.cs' : 'Acme.Receive/Services.cs']);
});

test('lição nova invalida o cache', async () => {
  const root = project();
  await call(payload('edit-services.json', root), { home: tmp() });
  const cacheFile = path.join(root, '.deviakit', 'state', 'impact-cache.json');
  assert.ok(fs.existsSync(cacheFile), 'cache gravado');
  fs.writeFileSync(path.join(root, '.deviakit', 'lessons.md'), '## 2026-11-12 · premissa-errada · path sempre absoluto\n- aplicada em: Services.cs\n');
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(path.join(root, '.deviakit', 'lessons.md'), later, later);
  const d = await call(payload('edit-services.json', root), { home: tmp() });
  assert.match(d.reason, /path sempre absoluto/);
});

test('cache válido evita graphify', async () => {
  const root = project();
  await call(payload('edit-services.json', root), { home: tmp() });
  let called = 0;
  const run = async () => { called++; return { code: 0, stdout: AFFECTED }; };
  const d = await call(payload('edit-services.json', root), { home: tmp(), run });
  assert.equal(d.decision, 'deny');
  assert.equal(called, 0);
});

function p95(ms) { const s = [...ms].sort((a, b) => a - b); return s[Math.ceil(s.length * 0.95) - 1]; }

test('latência', { skip: process.env.DEVIAKIT_PERF_TESTS !== '1' && 'benchmark de tempo de parede: rode com DEVIAKIT_PERF_TESTS=1 (instável com a suíte em paralelo)', timeout: 120000 }, async () => {
  const N = 20;
  const base = [];
  const hook = [];
  const noIndex = tmp();
  for (let i = 0; i < N; i++) {
    let t = Date.now(); spawnSync(process.execPath, ['-e', '0']); base.push(Date.now() - t);
    t = Date.now(); proc(payload('edit-services.json', noIndex)); hook.push(Date.now() - t);
  }
  assert.ok(p95(hook) <= p95(base) + 150, `hook p95 ${p95(hook)} vs node -e 0 p95 ${p95(base)}`);
  const warm = [];
  for (let i = 0; i < N; i++) {
    const root = project();
    const t = Date.now();
    await call(payload('edit-services.json', root));
    warm.push(Date.now() - t);
  }
  assert.ok(p95(warm) <= 1500, `com índice p95 ${p95(warm)}`);
});

// --- Fase 5 converge (T034): gate minCallers, com a config lida de .deviakit/config.json pelo loader de produção ---
function noBoundaries(root) {
  const empty = mergeBoundaries([]);
  fs.writeFileSync(path.join(root, '.deviakit', 'boundaries.json'), JSON.stringify(empty));
  fs.writeFileSync(path.join(root, '.deviakit', 'graph.merged.json'), JSON.stringify(buildMergedGraph({ graph: load('graph.json'), boundaries: empty }).merged));
  return root;
}
const callWithProjectConfig = (p, home = tmp()) => call(p, { home, config: loadConfig({ cwd: p.cwd, home }).config });

test('minCallers=3 com 1 chamador e 0 fronteira libera sem deny', async () => {
  const root = noBoundaries(project({ config: { impactBrief: { minCallers: 3 } } }));
  assert.equal(await callWithProjectConfig(payload('edit-services.json', root)), undefined);
});

test('minCallers=3 com 1 chamador e ≥1 aresta de fronteira ainda nega com resumo', async () => {
  const root = project({ config: { impactBrief: { minCallers: 3 } } });
  const d = await callWithProjectConfig(payload('edit-services.json', root));
  assert.equal(d.decision, 'deny');
  assert.equal(d.log.callers, 1);
  assert.ok(d.log.boundaryEdges >= 1);
  assert.match(d.reason, /^IMPACT Services\.cs/);
});

test('minCallers=1 (default) com 1 chamador nega', async () => {
  const root = noBoundaries(project());
  const d = await callWithProjectConfig(payload('edit-services.json', root));
  assert.equal(d.decision, 'deny');
  assert.deepEqual([d.log.callers, d.log.boundaryEdges], [1, 0]);
});
