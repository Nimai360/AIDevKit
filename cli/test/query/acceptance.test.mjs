// T023: aceites ponta a ponta pela CLI (node cli/bin/deviakit.mjs, cwd = projeto com fixtures indexadas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mergeBoundaries } from '../../src/index/merge.mjs';
import { buildMergedGraph } from '../../src/index/graph-merge.mjs';
import { graphifyVersion } from '../../../plugins/deviakit-core/hooks/lib/graphify.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const BIN = path.join(KIT, 'cli', 'bin', 'deviakit.mjs');
const FIX = path.join(KIT, 'cli', 'test', 'fixtures', 'fronteiras');
const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-acc-'));
const home = tmp();
const cli = (args, cwd) => spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, DEVIAKIT_HOME: home } });

function indexed() {
  const root = tmp();
  const b = mergeBoundaries([load('boundaries.dotnet.json'), load('boundaries.ts.json')]);
  fs.mkdirSync(path.join(root, '.deviakit'));
  fs.writeFileSync(path.join(root, '.deviakit', 'boundaries.json'), JSON.stringify(b));
  fs.writeFileSync(path.join(root, '.deviakit', 'graph.merged.json'), JSON.stringify(buildMergedGraph({ graph: load('graph.json'), boundaries: b }).merged));
  return root;
}

test('tests-for reservado', () => {
  const r = cli(['tests-for', 'x'], tmp());
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Fase 7/);
});

test('comando desconhecido continua exit 2', () => {
  const r = cli(['nada'], tmp());
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Comando desconhecido: nada/);
});

test('route ponta a ponta', () => {
  const r = cli(['route', 'POST', '/api/receive'], indexed());
  assert.equal(r.status, 0, r.stderr);
  for (const s of ['ReceiveController.Post', 'DTO: ReceiveRequest', 'clientes (2)', 'sendReceive', 'uploadAll']) assert.ok(r.stdout.includes(s), s);
  assert.equal(cli(['route', 'GET', '/nada'], indexed()).status, 1);
});

test('impl ponta a ponta', () => {
  const r = cli(['impl', 'IFileProcessor'], indexed());
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /FileProcessor\s+Scoped\s+registrado em Acme\.Receive\/Program\.cs:\d+ \(AddScoped\)/);
});

test('impact ponta a ponta (sem graphify: linha de chamadores some)', () => {
  const root = indexed();
  const r = spawnSync(process.execPath, [BIN, 'impact', 'Acme.Receive/Services.cs'], { cwd: root, encoding: 'utf8', env: { ...process.env, DEVIAKIT_HOME: home, DEVIAKIT_GRAPHIFY: 'nao-existe-graphify-xyz' } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^IMPACT Services\.cs/);
  assert.match(r.stdout, /DI IFileProcessor->FileProcessor \(Scoped\)/);
});

const hasGraphify = await graphifyVersion();
test('flow ponta a ponta', { skip: hasGraphify ? false : 'graphify ausente' }, () => {
  const r = cli(['flow', 'ReceiveController.Post', 'ConvertedHandler.Handle'], indexed());
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /di_binds/);
  assert.match(r.stdout, /publishes/);
});

const hasTsMorph = fs.existsSync(path.join(KIT, 'adapters', 'ts', 'node_modules', 'ts-morph'));
test('index sem mudança < 2 s pela CLI', { skip: hasTsMorph ? false : 'ts-morph ausente', timeout: 120000 }, () => {
  const root = tmp();
  fs.cpSync(path.join(KIT, 'adapters', 'ts', 'test', 'fixtures', 'acme-web'), path.join(root, 'acme-web'), { recursive: true });
  const first = cli(['index'], root);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /ts ✓/);
  const t0 = Date.now();
  const second = cli(['index'], root);
  const ms = Date.now() - t0;
  assert.equal(second.status, 0);
  assert.match(second.stdout, /sem mudanças \(cache\)/);
  assert.ok(ms < 2000, `${ms} ms`);
});
