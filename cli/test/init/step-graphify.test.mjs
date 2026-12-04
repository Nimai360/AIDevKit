import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRunner } from '../../src/lib/exec.mjs';
import { run, id, order } from '../../src/init/steps/graphify.mjs';
import { effectRunner, makeProject, treeHash, write } from './helpers.mjs';
import { hasTool } from '../helpers/has-tool.mjs';

// Emula o graphify com efeitos em disco; `hookInstalled` vira true após `hook install`.
function emu(root, { git = true, extractFails = false } = {}) {
  const state = { hook: false };
  return effectRunner({
    'graphify install --project': { effect: () => write(path.join(root, '.claude', 'skills', 'graphify', 'SKILL.md'), '# graphify\n') },
    'graphify extract . --code-only': extractFails
      ? { code: 1, stderr: 'boom' }
      : { effect: () => write(path.join(root, 'graphify-out', 'graph.json'), '{}') },
    'graphify hook status': () => ({ stdout: git ? `post-commit: ${state.hook ? 'installed' : 'not installed'}\n` : 'Not in a git repository.\n' }),
    'graphify hook install': { effect: () => { state.hook = true; } },
  });
}
const ctxOf = (root, runner, dryRun = false) => ({ root, runner, suggestions: [], flags: { dryRun } });

test('metadados', () => { assert.equal(id, 'graphify'); assert.equal(order, 40); });

test('tudo ausente: chamadas exatas em ordem, extract com timeout 600000, cwd = root', async () => {
  const root = makeProject({ git: true });
  const ctx = ctxOf(root, emu(root));
  await run(ctx);
  assert.deepEqual(ctx.runner.calls, ['graphify install --project', 'graphify extract . --code-only', 'graphify hook status', 'graphify hook install']);
  assert.equal(ctx.runner.callOpts[1].timeoutMs, 600000);
  assert.ok(ctx.runner.callOpts.every((o) => o.cwd === root));
  assert.deepEqual(ctx.suggestions, ['graphify cluster-only . (gera graphify-out/GRAPH_REPORT.md)']);
});

test('2ª execução: só hook status, nenhuma escrita', async () => {
  const root = makeProject({ git: true });
  const runner = emu(root);
  await run(ctxOf(root, runner));
  const h = treeHash(root);
  const second = ctxOf(root, runner);
  runner.calls.length = 0;
  await run(second);
  assert.deepEqual(runner.calls, ['graphify hook status']);
  assert.equal(treeHash(root), h);
});

test('fora de git: install e extract rodam; hook install não; warn "não é repositório git"', async () => {
  const root = makeProject();
  const ctx = ctxOf(root, emu(root, { git: false }));
  const out = await run(ctx);
  assert.deepEqual(ctx.runner.calls, ['graphify install --project', 'graphify extract . --code-only', 'graphify hook status']);
  assert.ok(out.some((o) => o.level === 'warn' && o.detail.includes('não é repositório git')));
});

test('graph.json e SKILL.md existentes dispensam extract e install --project', async () => {
  const root = makeProject({ git: true, files: { 'graphify-out/graph.json': '{}', '.claude/skills/graphify/SKILL.md': 'x' } });
  const ctx = ctxOf(root, emu(root));
  await run(ctx);
  assert.deepEqual(ctx.runner.calls, ['graphify hook status', 'graphify hook install']);
});

test('graphify ausente: 1 warn com aidevkit install, zero escrita', async () => {
  const root = makeProject({ git: true });
  const h = treeHash(root);
  const out = await run(ctxOf(root, effectRunner({})));
  assert.equal(out.length, 1);
  assert.equal(out[0].level, 'warn');
  assert.match(out[0].detail, /aidevkit install/);
  assert.equal(treeHash(root), h);
});

test('extract falha: fail com stderr; hook status e install ainda tentados', async () => {
  const root = makeProject({ git: true });
  const ctx = ctxOf(root, emu(root, { extractFails: true }));
  const out = await run(ctx);
  const f = out.find((o) => o.level === 'fail');
  assert.match(f.detail, /boom/);
  assert.ok(ctx.runner.calls.includes('graphify hook status') && ctx.runner.calls.includes('graphify hook install'));
});

test('dry-run: só hook status; warn dry-run; nada escrito', async () => {
  const root = makeProject({ git: true });
  const h = treeHash(root);
  const ctx = ctxOf(root, emu(root), true);
  const out = await run(ctx);
  assert.deepEqual(ctx.runner.calls, ['graphify hook status']);
  assert.ok(out.every((o) => o.level === 'warn' && o.detail === 'dry-run'));
  assert.equal(treeHash(root), h);
});

const hasGraphify = hasTool('graphify', ['--help']);
test('graphify real: 2 execuções; treeHash difere no máximo em graphify-out/cache/**', { skip: hasGraphify ? false : 'graphify ausente', timeout: 300000 }, async () => {
  const root = makeProject({ git: true, files: { 'src/a.ts': 'export function a() { return 1; }\nexport function b() { return a() + 1; }\n' } });
  const runner = createRunner();
  const first = await run(ctxOf(root, runner));
  assert.ok(first.every((o) => o.level !== 'fail'), JSON.stringify(first));
  assert.ok(fs.existsSync(path.join(root, 'graphify-out', 'graph.json')));
  assert.ok(fs.existsSync(path.join(root, '.claude', 'skills', 'graphify', 'SKILL.md')));
  const snap = (dir) => {
    const m = new Map();
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name); const rel = path.relative(dir, f).split(path.sep).join('/');
      if (rel === '.git' || rel.startsWith('.git/')) continue;
      if (e.isDirectory()) walk(f); else m.set(rel, fs.readFileSync(f, 'utf8'));
    } };
    walk(dir);
    return m;
  };
  const a = snap(root);
  const second = await run(ctxOf(root, runner));
  assert.ok(second.every((o) => o.level !== 'fail'), JSON.stringify(second));
  const b = snap(root);
  const diff = [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k));
  assert.ok(diff.every((k) => k.startsWith('graphify-out/cache/')), `diferiu fora do cache: ${diff.join(', ')}`);
});

// `graphify install --project` edita o CLAUDE.md do projeto: o init guarda o original antes.
const ORIGINAL = '# Acme\n\nregra do time\n';
const editsClaude = (root, { code = 0 } = {}) => effectRunner({
  'graphify install --project': {
    code,
    effect: () => {
      fs.appendFileSync(path.join(root, 'CLAUDE.md'), '\n## graphify\n');
      if (code === 0) write(path.join(root, '.claude', 'skills', 'graphify', 'SKILL.md'), '# graphify\n');
    },
  },
  'graphify extract . --code-only': { effect: () => write(path.join(root, 'graphify-out', 'graph.json'), '{}') },
  'graphify hook status': { stdout: 'post-commit: installed\n' },
});
const backups = (root) => {
  const dir = path.join(root, '.aidevkit', 'state', 'backups');
  return fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => path.join(dir, f)) : [];
};

test('install --project altera CLAUDE.md: original salvo em .aidevkit/state/backups e citado no resultado', async () => {
  const root = makeProject({ git: true, files: { 'CLAUDE.md': ORIGINAL } });
  const out = await run(ctxOf(root, editsClaude(root)));
  const files = backups(root);
  assert.equal(files.length, 1);
  assert.match(path.basename(files[0]), /^CLAUDE\.md\.\d{8}T\d{6}Z\.bak$/);
  assert.equal(fs.readFileSync(files[0], 'utf8'), ORIGINAL);
  assert.match(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), /## graphify/);
  assert.ok(out.some((o) => o.target === 'CLAUDE.md' && o.detail.includes('.aidevkit/state/backups/')), JSON.stringify(out));
});

test('install --project falha depois de mexer no CLAUDE.md: original restaurado byte a byte', async () => {
  const root = makeProject({ git: true, files: { 'CLAUDE.md': ORIGINAL } });
  const out = await run(ctxOf(root, editsClaude(root, { code: 1 })));
  assert.equal(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), ORIGINAL);
  assert.ok(out.some((o) => o.level === 'fail' && o.target === 'install --project'));
  assert.ok(out.some((o) => o.target === 'CLAUDE.md' && /restaurado/.test(o.detail)), JSON.stringify(out));
});

test('install --project sem CLAUDE.md prévio ou sem alterá-lo: nenhum backup', async () => {
  const root = makeProject({ git: true });
  await run(ctxOf(root, emu(root)));
  assert.deepEqual(backups(root), []);
  const kept = makeProject({ git: true, files: { 'CLAUDE.md': ORIGINAL } });
  await run(ctxOf(kept, emu(kept)));
  assert.deepEqual(backups(kept), []);
});
