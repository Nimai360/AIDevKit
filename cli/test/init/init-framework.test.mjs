import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main, runInit } from '../../src/init.mjs';
import { loadSteps } from '../../src/init/registry.mjs';
import { fakeRunner } from '../helpers/fake-runner.mjs';
import { fakeKit, makeProject, tmpDir, treeHash, write } from './helpers.mjs';

const CLI = fileURLToPath(new URL('../../bin/aidevkit.mjs', import.meta.url));
const step = (id, order, body = 'return { level: "ok", action: "x", target: "y" };', extra = '') =>
  `export const id = ${JSON.stringify(id)}; export const order = ${order}; ${extra} export async function run(ctx) { ${body} }\n`;

function stepsDir(files) {
  const d = tmpDir('acme-steps-');
  for (const [n, c] of Object.entries(files)) write(path.join(d, n), c);
  return d;
}

async function runMain(argv, { dir, root = makeProject(), runner = fakeRunner() } = {}) {
  const out = []; const err = [];
  const code = await main(argv, { out: (l) => out.push(l), err: (l) => err.push(l), cwd: root, stepsDir: dir, runner, kitRoot: fakeKit(), env: {}, os: 'linux' });
  return { code, out, err, root };
}

test('loadSteps ordena por order e desempata por id', async () => {
  const dir = stepsDir({ 'a.mjs': step('a', 30), 'b.mjs': step('b', 10), 'c.mjs': step('a-c', 10) });
  assert.deepEqual((await loadSteps(dir)).map((s) => s.id), ['a-c', 'b', 'a']);
});

test('loadSteps recusa passos inválidos citando o arquivo, em pt-BR', async () => {
  const cases = {
    'dup.mjs': { 'x.mjs': step('dup', 1), 'y.mjs': step('dup', 2) },
    'norun.mjs': { 'norun.mjs': 'export const id = "a"; export const order = 1;\n' },
    'frac.mjs': { 'frac.mjs': step('a', 1.5) },
    'upper.mjs': { 'upper.mjs': step('Abc', 1) },
    'syntax.mjs': { 'syntax.mjs': 'export const id = ;\n' },
  };
  for (const [name, files] of Object.entries(cases)) {
    await assert.rejects(loadSteps(stepsDir(files)), (e) => {
      assert.ok(e instanceof Error);
      assert.ok(e.message.includes(name) || (name === 'dup.mjs' && /[xy]\.mjs/.test(e.message)), e.message);
      assert.match(e.message, /passo do init inválido/);
      return true;
    }, name);
  }
});

test('plugável: passo novo entra na ordem sem tocar o framework', async () => {
  const trace = [];
  const body = (n) => `ctx.shared.trace.push(${n}); return { level: 'ok', action: 'p', target: '${n}' };`;
  const dir = stepsDir({ 'a.mjs': step('a', 40, body(40)), 'b.mjs': step('b', 50, body(50)), 'zz.mjs': step('zz', 45, body(45)) });
  const steps = await loadSteps(dir);
  const out = [];
  const rep = { state: { failed: 0 }, ok: (a, t) => out.push(t), warn() {}, fail() {} };
  await runInit({ steps, rep, io: { out() {} }, flags: {}, shared: { trace } });
  assert.deepEqual(trace, [40, 45, 50]);
});

test('runInit: outcomes viram linhas; passo que lança não impede os seguintes', async () => {
  const dir = stepsDir({
    'a.mjs': step('a', 1, 'return [{ level: "ok", action: "a", target: "um" }, { level: "warn", action: "a", target: "dois" }];'),
    'b.mjs': step('b', 2, 'throw new Error("boom");'),
    'c.mjs': step('c', 3, 'return { level: "ok", action: "c", target: "tres" };'),
  });
  const r = await runMain([], { dir });
  assert.equal(r.code, 1);
  assert.ok(r.out.includes('✓ a um'));
  assert.ok(r.out.includes('⚠ a dois'));
  assert.ok(r.out.some((l) => l.startsWith('✗ b') && l.includes('boom')));
  assert.ok(r.out.includes('✓ c tres'));
  assert.equal(r.out.at(-1), '✗ init concluído — 1 falha(s)');
  const ok = await runMain([], { dir: stepsDir({ 'a.mjs': step('a', 1) }) });
  assert.equal(ok.code, 0);
  assert.equal(ok.out.at(-1), '✓ init concluído — 0 falha(s)');
});

test('--dry-run: flag no ctx, exit 0 com warn, linha final marca dry-run', async () => {
  const dir = stepsDir({ 'a.mjs': step('a', 1, 'ctx.shared.seen = ctx.flags.dryRun; return { level: "warn", action: "a", target: "t", detail: "dry-run" };') });
  const r = await runMain(['--dry-run'], { dir });
  assert.equal(r.code, 0);
  assert.match(r.out.at(-1), /\(dry-run\)/);
  const fail = await runMain(['--dry-run'], { dir: stepsDir({ 'a.mjs': step('a', 1, 'throw new Error("x")') }) });
  assert.equal(fail.code, 0);
});

test('ctx tem os campos do contrato', async () => {
  const root = makeProject();
  const probeDir = stepsDir({ 'a.mjs': step('a', 1, `const fs = await import('node:fs'); fs.writeFileSync(${JSON.stringify(path.join(root, 'ctx.json'))}, JSON.stringify({ keys: Object.keys(ctx), stacks: ctx.stacks, ignore: ctx.ignore, suggestions: ctx.suggestions, shared: ctx.shared, root: ctx.root, hasRunner: typeof ctx.runner.run, hasManifest: !!ctx.manifest.kitVersion, kitRoot: typeof ctx.kitRoot })); return null;`) });
  await runMain([], { dir: probeDir, root });
  const seen = JSON.parse(fs.readFileSync(path.join(root, 'ctx.json'), 'utf8'));
  for (const k of ['root', 'stacks', 'ignore', 'suggestions', 'shared', 'runner', 'manifest', 'kitRoot']) assert.ok(seen.keys.includes(k), k);
  assert.deepEqual([seen.stacks, seen.ignore, seen.suggestions, seen.shared], [[], [], [], {}]);
  assert.equal(seen.hasRunner, 'function');
  assert.equal(seen.hasManifest, true);
});

test('--stack inválido e flag desconhecida → exit 2 com uso', async () => {
  const dir = stepsDir({ 'a.mjs': step('a', 1) });
  for (const argv of [['--stack', 'cobol'], ['--bogus']]) {
    const r = await runMain(argv, { dir });
    assert.equal(r.code, 2, argv.join(' '));
    assert.match(r.err.join('\n'), /uso: aidevkit init/);
  }
});

test('flag declarada por passo', async () => {
  const dir = stepsDir({ 'x.mjs': step('x', 1, 'ctx.shared.v = ctx.flags.withX; return { level: "ok", action: "x", target: String(ctx.flags.withX) };', "export const flags = ['with-x'];") });
  const on = await runMain(['--with-x'], { dir });
  assert.equal(on.code, 0);
  assert.ok(on.out.includes('✓ x true'));
  const off = await runMain([], { dir });
  assert.ok(off.out.includes('✓ x false'));
  const none = await runMain(['--with-x'], { dir: stepsDir({ 'a.mjs': step('a', 1) }) });
  assert.equal(none.code, 2);
});

test('CLI real: init --bogus → status 2 e uso no stderr', () => {
  const r = spawnSync(process.execPath, [CLI, 'init', '--bogus'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /uso: aidevkit init/);
});

test('helpers.treeHash: determinístico, sensível a 1 byte, ignora .git', () => {
  const root = makeProject({ git: true, files: { 'a.txt': 'um' } });
  const h = treeHash(root);
  assert.equal(treeHash(root), h);
  write(path.join(root, '.git', 'extra'), 'x');
  assert.equal(treeHash(root), h);
  write(path.join(root, 'a.txt'), 'uns');
  assert.notEqual(treeHash(root), h);
});
