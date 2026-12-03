import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectStacks, parseStackFlag } from '../../src/init/stacks.mjs';
import { UsageError } from '../../src/install.mjs';
import * as step from '../../src/init/steps/stacks.mjs';

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'acme-stacks-'));
  for (const f of files) {
    const p = path.join(root, f);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, '');
  }
  return root;
}
const stacksOf = (files, opts) => detectStacks(project(files), opts).stacks;

test('.sln na raiz e .csproj em prof. 2 → dotnet', () => {
  assert.deepEqual(stacksOf(['Acme.sln']), ['dotnet']);
  assert.deepEqual(stacksOf(['src/Acme.Core/Acme.Core.csproj']), ['dotnet']);
});

test('package.json sem tsconfig → []; com tsconfig no mesmo dir → ts', () => {
  assert.deepEqual(stacksOf(['package.json']), []);
  assert.deepEqual(stacksOf(['web/package.json', 'web/tsconfig.json']), ['ts']);
  assert.deepEqual(stacksOf(['web/package.json', 'api/tsconfig.json']), [], 'em dirs diferentes não conta');
});

test('pyproject.toml → python (o passo é quem não o põe em ctx.stacks)', () => {
  const r = detectStacks(project(['pyproject.toml']));
  assert.deepEqual(r.stacks, ['python']);
  assert.ok(r.evidence.python);
});

test('ordem fixa dotnet, ts', () => {
  assert.deepEqual(stacksOf(['web/package.json', 'web/tsconfig.json', 'Acme.sln']), ['dotnet', 'ts']);
});

test('diretórios ignorados', () => {
  assert.deepEqual(stacksOf([
    'node_modules/x/package.json', 'node_modules/x/tsconfig.json', 'bin/a.csproj', 'obj/a.csproj',
    'graphify-out/a.csproj', '.serena/a.csproj', '.deviakit/a.csproj', '.git/a.csproj',
  ]), []);
});

test('profundidade: prof. 4 → [], prof. 3 → dotnet', () => {
  assert.deepEqual(stacksOf(['a/b/c/d/x.csproj']), []);
  assert.deepEqual(stacksOf(['a/b/c/x.csproj']), ['dotnet']);
});

test('parseStackFlag', () => {
  assert.equal(parseStackFlag('auto'), null);
  assert.equal(parseStackFlag(undefined), null);
  assert.deepEqual(parseStackFlag('dotnet,ts'), ['dotnet', 'ts']);
  assert.throws(() => parseStackFlag('java'), UsageError);
});

const ctxFor = (root, flags = {}) => ({ root, flags, stacks: [] });

test('passo: id/order e flag vence a detecção', async () => {
  assert.equal(step.id, 'stacks');
  assert.equal(step.order, 10);
  const ctx = ctxFor(project(['Acme.sln']), { stack: ['ts'] });
  const out = await step.run(ctx);
  assert.deepEqual(ctx.stacks, ['ts']);
  assert.equal(out.level, 'ok');
});

test('passo: sem flag usa a detecção', async () => {
  const ctx = ctxFor(project(['Acme.sln', 'web/package.json', 'web/tsconfig.json']));
  const out = await step.run(ctx);
  assert.deepEqual(ctx.stacks, ['dotnet', 'ts']);
  assert.equal(out.level, 'ok');
  assert.match(out.target, /dotnet, ts/);
});

test('passo: nenhum stack → warn', async () => {
  const ctx = ctxFor(project(['README.md']));
  const out = await step.run(ctx);
  assert.deepEqual(ctx.stacks, []);
  assert.equal(out.level, 'warn');
  assert.match(out.target, /nenhum stack detectado/);
});

test('passo: python não entra em ctx.stacks', async () => {
  const ctx = ctxFor(project(['pyproject.toml']));
  const out = await step.run(ctx);
  assert.deepEqual(ctx.stacks, []);
  assert.equal(out.level, 'ok');
  assert.match(out.target, /python detectado \(stack futuro, sem plugin\)/);
});
