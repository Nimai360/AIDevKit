import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  VERIFIERS, resolveGroups, typecheckCommands, fallbackTestCommands, expandOverride, normalizeCommand, artifactsDirFor,
} from './index.mjs';

function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vi-'));
  for (const f of files) {
    const abs = path.join(root, f);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, '');
  }
  return root;
}

function fake(id = 'fake', ext = '.x') {
  return {
    id,
    extensions: [ext],
    detect: (file) => path.dirname(file),
    typecheck: ({ projectDir, files }) => [{ stack: id, kind: 'typecheck', cwd: projectDir, argv: ['tc', ...files], label: 'tc', reason: 'fake' }],
    tests: ({ projectDir }) => [{ stack: id, kind: 'tests', cwd: projectDir, argv: ['t'], label: 't', reason: 'fake' }],
    failures: () => [],
  };
}

const ctxOf = (root, commands = {}) => ({ root, artifactsDir: path.join(root, 'art'), config: { verifyGate: { commands } } });

test('VERIFIERS registra dotnet e node nessa ordem', () => {
  // Os stacks novos (stacks.test.mjs) vêm depois: dotnet e node mantêm a precedência.
  assert.deepEqual(VERIFIERS.map((v) => v.id).slice(0, 2), ['dotnet', 'node']);
});

test('agrupa por projeto', () => {
  const root = tree(['a/1.x', 'a/2.x', 'b/3.x', 'c/4.y']);
  const files = ['a/1.x', 'a/2.x', 'b/3.x', 'c/4.y'].map((f) => path.join(root, f));
  const groups = resolveGroups(files, { root, verifiers: [fake()] });
  assert.equal(groups.length, 2);
  const byDir = Object.fromEntries(groups.map((g) => [path.basename(g.projectDir), g]));
  assert.deepEqual(byDir.a.files, [path.join(root, 'a/1.x'), path.join(root, 'a/2.x')]);
  assert.deepEqual(byDir.b.files, [path.join(root, 'b/3.x')]);
  assert.equal(byDir.a.verifier.id, 'fake');
});

test('fora do root e inexistente ignorados', () => {
  const root = tree(['a/ok.x']);
  const outro = tree(['1.x']);
  const groups = resolveGroups([path.join(outro, '1.x'), path.join(root, 'a/sumiu.x')], { root, verifiers: [fake()] });
  assert.equal(groups.length, 0);
});

test('duplicatas', () => {
  const root = tree(['a/1.x']);
  const f = path.join(root, 'a/1.x');
  const groups = resolveGroups([f, f, f], { root, verifiers: [fake()] });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].files.length, 1);
});

test('empate pela ordem', () => {
  const root = tree(['a/1.x']);
  const groups = resolveGroups([path.join(root, 'a/1.x')], { root, verifiers: [fake('primeiro'), fake('segundo')] });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].verifier.id, 'primeiro');
});

test('sem override → comandos do verificador', () => {
  const root = tree(['a/1.x']);
  const groups = resolveGroups([path.join(root, 'a/1.x')], { root, verifiers: [fake()] });
  const tc = typecheckCommands(groups, ctxOf(root));
  assert.equal(tc.length, 1); assert.equal(tc[0].kind, 'typecheck'); assert.equal(tc[0].stack, 'fake');
  const t = fallbackTestCommands(groups, ctxOf(root));
  assert.equal(t.length, 1); assert.deepEqual(t[0].argv, ['t']);
});

test('override substitui', () => {
  const root = tree(['a/1.x', 'a/2.x']);
  const groups = resolveGroups([path.join(root, 'a/1.x'), path.join(root, 'a/2.x')], { root, verifiers: [fake()] });
  const cmds = fallbackTestCommands(groups, ctxOf(root, { fake: { tests: ['run', '{project}', '{files}'] } }));
  assert.equal(cmds.length, 1);
  assert.deepEqual(cmds[0].argv, ['run', groups[0].projectDir, ...groups[0].files]);
  assert.equal(cmds[0].reason, 'config');
  assert.equal(cmds[0].kind, 'tests');
  assert.equal(cmds[0].stack, 'fake');
  assert.equal(cmds[0].cwd, groups[0].projectDir);
});

test('override null desliga', () => {
  const root = tree(['a/1.x']);
  const groups = resolveGroups([path.join(root, 'a/1.x')], { root, verifiers: [fake()] });
  assert.deepEqual(typecheckCommands(groups, ctxOf(root, { fake: { typecheck: null } })), []);
  assert.equal(fallbackTestCommands(groups, ctxOf(root, { fake: { typecheck: null } })).length, 1);
});

test('expandOverride troca {artifacts} e {project} dentro de argumento', () => {
  assert.deepEqual(
    expandOverride(['x', '--out={artifacts}', '{project}/a', '{files}'], { projectDir: '/p', files: ['/p/1', '/p/2'], artifactsDir: '/art' }),
    ['x', '--out=/art', '/p/a', '/p/1', '/p/2'],
  );
});

test('normalizeCommand aceita forma da Fase 7', () => {
  const c = normalizeCommand({ stack: 'node', cwd: '/acme', argv: ['node', '--test'], reason: 'x', estimatedMs: 1 });
  assert.equal(c.kind, 'tests');
  assert.equal(c.label, 'node --test');
  assert.equal(c.stack, 'node'); assert.equal(c.cwd, '/acme'); assert.deepEqual(c.argv, ['node', '--test']);
  assert.equal(c.reason, 'x'); assert.equal(c.estimatedMs, 1);
  const k = normalizeCommand({ stack: 'node', kind: 'typecheck', label: 'tsc', cwd: '/acme', argv: ['node', 'tsc'] });
  assert.equal(k.kind, 'typecheck'); assert.equal(k.label, 'tsc');
});

test('artifactsDirFor estável', () => {
  const a = artifactsDirFor('/acme/repo');
  assert.equal(a, artifactsDirFor('/acme/repo'));
  assert.notEqual(a, artifactsDirFor('/acme/outro'));
  assert.ok(a.startsWith(os.tmpdir()));
  assert.match(path.basename(a), /^[0-9a-f]{12}$/);
});

// Drive em caixa mista no Windows (B:\ vs b:\) quebrava o grupo em dois e o argv do vitest
// saía com b:\, carregando duas instâncias do Vitest ("failed to find the runner").
const flipDrive = (p, up) => (up ? p[0].toUpperCase() : p[0].toLowerCase()) + p.slice(1);
const winOnly = { skip: process.platform !== 'win32' && 'caixa do drive só existe no win32' };

function nodeProject() {
  const root = tree(['src/a.ts', 'tests/x.test.ts']);
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  const vt = path.join(root, 'node_modules', 'vitest');
  fs.mkdirSync(vt, { recursive: true });
  fs.writeFileSync(path.join(vt, 'package.json'), JSON.stringify({ bin: { vitest: 'vitest.mjs' } }));
  return root;
}

test('win32: drive em caixa mista vira 1 grupo com projectDir em maiúscula (A1, A3)', winOnly, () => {
  const root = nodeProject();
  const UP = flipDrive(root, true);
  const lo = flipDrive(root, false);
  const files = [path.join(UP, 'src', 'a.ts'), path.join(lo, 'tests', 'x.test.ts'), path.join(lo, 'src', 'a.ts')];
  const groups = resolveGroups(files, { root: lo });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].verifier.id, 'node');
  assert.equal(groups[0].projectDir, UP);
  assert.deepEqual(groups[0].files, [path.join(UP, 'src', 'a.ts'), path.join(UP, 'tests', 'x.test.ts')]);
});

test('win32: argv do vitest sai com drive em maiúscula (A2)', winOnly, () => {
  const root = nodeProject();
  const UP = flipDrive(root, true);
  const lo = flipDrive(root, false);
  const [g] = resolveGroups([path.join(lo, 'tests', 'x.test.ts')], { root: lo });
  const [cmd] = g.verifier.tests({ projectDir: g.projectDir, files: g.files });
  assert.equal(cmd.argv[1], path.join(UP, 'node_modules', 'vitest', 'vitest.mjs'));
  assert.equal(cmd.cwd, UP);
});
