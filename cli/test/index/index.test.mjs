// T013: comando `aidevkit index` (contracts/cli.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runIndex, main } from '../../src/index.mjs';
import { validateBoundaries } from '../../src/index/schema.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KIT = path.resolve(HERE, '..', '..', '..');
const FAKES = path.join(HERE, '..', 'fixtures', 'fake-adapters');
const GRAPH = path.join(HERE, '..', 'fixtures', 'fronteiras', 'graph.json');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-idx-'));

function project({ graph = true } = {}) {
  const root = tmp();
  fs.writeFileSync(path.join(root, 'x.fake'), 'a');
  if (graph) {
    fs.mkdirSync(path.join(root, 'graphify-out'));
    fs.copyFileSync(GRAPH, path.join(root, 'graphify-out', 'graph.json'));
  }
  return root;
}
const opts = (root, extra = {}) => ({ root, kitRoot: KIT, home: tmp(), adaptersDir: FAKES, ...extra });
const files = (root) => ['.aidevkit/state/boundaries.fake.json', '.aidevkit/boundaries.json', '.aidevkit/graph.merged.json'].map((f) => path.join(root, f));

// main(args, { write }) — evita disputar process.stdout com o reporter do node:test.
async function capture(fn) {
  const out = [];
  const code = await fn((s) => out.push(String(s)));
  return { code, out: out.join('') };
}

test('gera os 3 arquivos', async () => {
  const root = project();
  const r = await runIndex(opts(root));
  assert.equal(r.adapters[0].status, 'ok');
  for (const f of files(root)) assert.ok(fs.existsSync(f), f);
  assert.deepEqual(validateBoundaries(JSON.parse(fs.readFileSync(files(root)[0], 'utf8'))).errors, []);
  assert.deepEqual(validateBoundaries(JSON.parse(fs.readFileSync(files(root)[1], 'utf8'))).errors, []);
  const merged = JSON.parse(fs.readFileSync(files(root)[2], 'utf8'));
  assert.equal(merged.aidevkit.sourceGraph, 'graphify-out/graph.json');
  assert.ok(merged.nodes.some((n) => n.id === 'http_post_api_receive'));
  assert.ok(fs.readFileSync(path.join(root, 'graphify-out', 'graph.json')).equals(fs.readFileSync(GRAPH)), 'graph.json intocado');
  assert.equal(r.merged.written, true);
});

test('idempotente e incremental', async () => {
  const root = project();
  await runIndex(opts(root));
  const mt = files(root).map((f) => fs.statSync(f).mtimeMs);
  const t0 = Date.now();
  const r = await runIndex(opts(root));
  const ms = Date.now() - t0;
  assert.ok(r.adapters.every((a) => a.status === 'cached'));
  assert.equal(r.merged.written, false);
  assert.deepEqual(files(root).map((f) => fs.statSync(f).mtimeMs), mt);
  assert.ok(ms < 2000, `${ms} ms`);
});

test('--force reexecuta', async () => {
  const root = project();
  await runIndex(opts(root));
  const r = await runIndex(opts(root, { force: true }));
  assert.equal(r.adapters[0].status, 'ok');
});

test('mudança de input reexecuta só o necessário', async () => {
  const root = project();
  await runIndex(opts(root));
  const future = new Date(Date.now() + 60000);
  fs.utimesSync(path.join(root, 'x.fake'), future, future);
  const r = await runIndex(opts(root));
  assert.equal(r.adapters[0].status, 'ok');
});

test('graph.json ausente', async () => {
  const root = project({ graph: false });
  const r = await runIndex(opts(root));
  const merged = JSON.parse(fs.readFileSync(files(root)[2], 'utf8'));
  assert.equal(merged.aidevkit.sourceGraph, null);
  assert.match(r.warnings.join('\n'), /graphify update/);
  assert.ok(!fs.existsSync(path.join(root, 'graphify-out')), 'nunca escreve em graphify-out/');
});

test('adapter falho não derruba o index', async () => {
  const root = project();
  process.env.FAKE_EXIT = '1';
  try {
    const r = await runIndex(opts(root));
    assert.equal(r.adapters[0].status, 'failed');
  } finally { delete process.env.FAKE_EXIT; }
});

test('sem adapter aplicável', async () => {
  const root = tmp();
  const { code, out } = await capture((write) => main(['--root', root], { adaptersDir: FAKES, home: tmp(), write }));
  assert.equal(code, 0);
  assert.match(out, /nenhum adapter aplicável/);
  assert.ok(!fs.existsSync(path.join(root, '.aidevkit')));
});

test('saída humana', async () => {
  const root = project();
  const { code, out } = await capture((write) => main(['--root', root], { adaptersDir: FAKES, home: tmp(), write }));
  assert.equal(code, 0);
  assert.match(out, /^index: fake ✓ \(1 arquivos, 1 arestas\)/m);
  assert.match(out, /grafo mesclado: \.aidevkit\/graph\.merged\.json/);
  assert.ok(out.trim().split('\n').length <= 25);
  const again = await capture((write) => main(['--root', root], { adaptersDir: FAKES, home: tmp(), write }));
  assert.match(again.out, /index: sem mudanças \(cache\)/);
});

test('--json', async () => {
  const root = project();
  const { code, out } = await capture((write) => main(['--root', root, '--json'], { adaptersDir: FAKES, home: tmp(), write }));
  assert.equal(code, 0);
  assert.equal(JSON.parse(out).adapters[0].lang, 'fake');
});

test('CLI: index em pasta vazia sai 0', () => {
  const r = spawnSync(process.execPath, [path.join(KIT, 'cli', 'bin', 'aidevkit.mjs'), 'index', '--root', tmp()], { encoding: 'utf8', env: { ...process.env, AIDEVKIT_HOME: tmp() } });
  assert.equal(r.status, 0, r.stderr);
});

test('env CLAUDE_CONFIG_DIR (sem AIDEVKIT_HOME): config de <dir>/aidevkit', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'aidevkit'));
  fs.writeFileSync(path.join(dir, 'aidevkit', 'config.json'), JSON.stringify({ boundaries: { fake: { client: 'acme-http' } } }));
  const root = project();
  const { code } = await capture((write) => main(['--root', root], { adaptersDir: FAKES, env: { CLAUDE_CONFIG_DIR: dir }, write }));
  assert.equal(code, 0);
  assert.match(fs.readFileSync(path.join(root, '.aidevkit', 'boundaries.json'), 'utf8'), /acme-http/);
});
