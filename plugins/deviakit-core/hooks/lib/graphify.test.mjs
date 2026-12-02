// T005: execução do graphify + parsers de `path`/`affected` (research D3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePath, parseAffected, graphifyPath, graphifyAffected, graphifyVersion, defaultRun } from './graphify.mjs';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'graphify');
const fx = (f) => fs.readFileSync(path.join(FIX, f), 'utf8');

test('parsePath ok', () => {
  const r = parsePath(fx('path-ok.txt'));
  assert.equal(r.status, 'ok');
  assert.equal(r.hops.length, 2);
  assert.deepEqual(
    { from: r.hops[0].from, to: r.hops[0].to, relation: r.hops[0].relation, confidence: r.hops[0].confidence },
    { from: 'sendReceive()', to: 'POST /api/receive', relation: 'calls', confidence: 'INFERRED' },
  );
  assert.equal(r.hops[1].from, 'POST /api/receive');
  assert.equal(r.hops[1].to, '.Post()');
});

test('parsePath relation/context', () => {
  const r = parsePath('Shortest path (1 hops):\n  A --calls/dispatches_to [INFERRED]--> B\n');
  assert.equal(r.status, 'ok');
  assert.equal(r.hops[0].relation, 'calls');
  assert.equal(r.hops[0].context, 'dispatches_to');
  const c = parsePath('Shortest path (2 hops):\n  A --calls/dispatches_to [EXTRACTED/INFERRED]--> B --calls [EXTRACTED]--> C\n');
  assert.equal(c.hops.length, 2);
  assert.equal(c.hops[0].confidence, 'EXTRACTED');
  assert.equal(c.hops[1].from, 'B');
});

test('parsePath sem caminho e ambíguo', () => {
  assert.equal(parsePath(fx('path-none.txt')).status, 'no-path');
  const amb = parsePath(fx('path-ambiguous.txt'));
  assert.ok(amb.warnings.some((w) => w.includes('ambiguous')));
});

test('parseAffected ok', () => {
  const r = parseAffected(fx('affected-ok.txt'));
  assert.equal(r.status, 'ok');
  assert.equal(r.target, '.Post()');
  assert.equal(r.depth, 2);
  assert.equal(r.nodes.length, 2);
  assert.deepEqual(r.nodes[1], { label: 'sendReceive()', relation: 'calls', file: 'src/client.ts', line: 1 });
  assert.equal(r.nodes[0].file, null);
  assert.equal(r.nodes[0].line, null);
});

test('parseAffected no-match', () => {
  assert.equal(parseAffected(fx('affected-nomatch.txt')).status, 'no-match');
});

test('formato desconhecido', () => {
  assert.equal(parsePath('xyz').status, 'unknown');
  assert.equal(parseAffected('xyz').status, 'unknown');
});

test('graphify ausente', async () => {
  const run = async () => ({ notFound: true });
  assert.deepEqual(await graphifyPath({ from: 'a', to: 'b', graph: 'g.json', run }), { status: 'missing' });
  assert.deepEqual(await graphifyAffected({ label: 'a', graph: 'g.json', run }), { status: 'missing' });
  assert.equal(await graphifyVersion(run), null);
});

test('argumentos exatos', async () => {
  const calls = [];
  const run = async (cmd, args, opts) => { calls.push([cmd, args, opts]); return { code: 0, stdout: fx('affected-ok.txt'), stderr: '' }; };
  const r = await graphifyAffected({ label: 'X()', graph: 'g.json', depth: 1, run });
  assert.equal(calls[0][0], 'graphify');
  assert.deepEqual(calls[0][1], ['affected', 'X()', '--graph', 'g.json', '--depth', '1']);
  assert.equal(r.status, 'ok');
  await graphifyPath({ from: 'A()', to: 'B()', graph: 'g.json', run });
  assert.deepEqual(calls[1][1], ['path', 'A()', 'B()', '--graph', 'g.json']);
});

test('DEVIAKIT_GRAPHIFY troca o comando', async () => {
  const old = process.env.DEVIAKIT_GRAPHIFY;
  process.env.DEVIAKIT_GRAPHIFY = 'meu-graphify';
  try {
    let seen;
    await graphifyVersion(async (cmd) => { seen = cmd; return { code: 0, stdout: 'graphify 0.9.65\n' }; });
    assert.equal(seen, 'meu-graphify');
  } finally {
    if (old === undefined) delete process.env.DEVIAKIT_GRAPHIFY; else process.env.DEVIAKIT_GRAPHIFY = old;
  }
});

test('defaultRun: comando inexistente → notFound sem lançar', async () => {
  const r = await defaultRun('nao-existe-deviakit-xyz', ['--version'], { timeoutMs: 5000 });
  assert.equal(r.notFound, true);
});
