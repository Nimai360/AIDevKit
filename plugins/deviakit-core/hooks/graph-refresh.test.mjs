import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, 'graph-refresh.mjs');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z\n$/;

function project({ dotdir = true } = {}) {
  const root = tmp('acme-gr-');
  if (dotdir) fs.mkdirSync(path.join(root, '.deviakit'));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  return root;
}
const marker = (root) => path.join(root, '.deviakit', 'state', 'graph-dirty');
function run(payload, home = tmp('acme-h-'), raw) {
  const r = spawnSync(process.execPath, [HOOK], { input: raw ?? JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, DEVIAKIT_HOME: home } });
  const lf = path.join(home, '.claude', 'deviakit', 'logs', 'hooks.log');
  r.log = fs.existsSync(lf) ? fs.readFileSync(lf, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return r;
}
const ev = (tool, file, cwd) => ({ hook_event_name: 'PostToolUse', tool_name: tool, tool_input: file === undefined ? {} : { file_path: file }, cwd });

test('Edit de src/Foo.cs com .deviakit: cria marcador 1 vez', async () => {
  const root = project();
  const r = run(ev('Edit', path.join(root, 'src', 'Foo.cs'), root));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  const first = fs.readFileSync(marker(root), 'utf8');
  assert.match(first, ISO);
  await new Promise((res) => setTimeout(res, 15));
  run(ev('Edit', path.join(root, 'src', 'Foo.cs'), root));
  assert.equal(fs.readFileSync(marker(root), 'utf8'), first);
});

test('Write/MultiEdit idem; file_path relativo resolve contra cwd', () => {
  for (const tool of ['Write', 'MultiEdit']) {
    const root = project();
    run(ev(tool, 'src/a.ts', root));
    assert.match(fs.readFileSync(marker(root), 'utf8'), ISO, tool);
  }
});

test('cwd em subpasta: marcador na raiz com .deviakit', () => {
  const root = project();
  run(ev('Edit', 'a.ts', path.join(root, 'src')));
  assert.ok(fs.existsSync(marker(root)));
  assert.ok(!fs.existsSync(path.join(root, 'src', '.deviakit')));
});

test('sem marcador nos casos excluídos', () => {
  const root = project();
  const outside = tmp('acme-out-');
  const cases = [
    [ev('Edit', path.join(root, 'README.md'), root)],
    [ev('Edit', path.join(outside, 'a.ts'), root)],
    [ev('Edit', path.join(root, 'node_modules', 'x', 'a.js'), root)],
    [ev('Edit', path.join(root, 'graphify-out', 'a.js'), root)],
    [ev('Edit', path.join(root, '.git', 'a.js'), root)],
    [ev('Edit', undefined, root)],
  ];
  for (const [p] of cases) {
    const r = run(p);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
    assert.ok(!fs.existsSync(marker(root)), JSON.stringify(p.tool_input));
  }
  const bare = project({ dotdir: false });
  const r = run(ev('Edit', path.join(bare, 'src', 'a.ts'), bare));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.ok(!fs.existsSync(path.join(bare, '.deviakit')));
});

test('stdin inválido: exit 0 e erro no hooks.log', () => {
  const r = run(null, tmp('acme-h-'), '{nope');
  assert.equal(r.status, 0);
  assert.ok(r.log.some((l) => l.decision === 'error'));
});

test('hooks.json registra H7 em PostToolUse e mantém H9', () => {
  const j = JSON.parse(fs.readFileSync(path.join(HERE, 'hooks.json'), 'utf8'));
  const post = j.hooks.PostToolUse;
  assert.ok(post.some((e) => e.matcher === 'Edit|Write|MultiEdit' && e.hooks.some((h) => h.command.includes('graph-refresh.mjs'))));
  assert.ok(post.some((e) => e.hooks.some((h) => h.command.includes('change-tracker.mjs'))));
  for (const ev2 of ['SessionStart', 'PreToolUse', 'Stop', 'UserPromptSubmit']) assert.ok(j.hooks[ev2]?.length, ev2);
});

test('latência: p95 de 20 execuções', { skip: process.env.DEVIAKIT_PERF_TESTS !== '1' && 'benchmark de tempo de parede: rode com DEVIAKIT_PERF_TESTS=1 (instável com a suíte em paralelo)' }, () => {
  const root = project();
  const home = tmp('acme-h-');
  const ms = [];
  for (let i = 0; i < 20; i++) {
    const t = process.hrtime.bigint();
    run(ev('Edit', path.join(root, 'src', `f${i}.ts`), root), home);
    ms.push(Number(process.hrtime.bigint() - t) / 1e6);
  }
  ms.sort((a, b) => a - b);
  const p95 = ms[Math.ceil(ms.length * 0.95) - 1];
  console.log(`# graph-refresh p95 = ${Math.round(p95)} ms`);
  assert.ok(p95 <= (process.env.CI ? 1200 : 600), `p95 ${p95}`);
});
