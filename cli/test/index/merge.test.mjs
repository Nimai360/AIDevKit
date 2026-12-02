// T009: merge de boundaries por adapter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeBoundaries, joinRoutes } from '../../src/index/merge.mjs';
import { validateBoundaries } from '../../src/index/schema.mjs';

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'fronteiras');
const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const dotnet = () => load('boundaries.dotnet.json');
const ts = () => load('boundaries.ts.json');

test('merge das fixtures', () => {
  const m = mergeBoundaries([dotnet(), ts()]);
  assert.deepEqual(m.adapters, ['dotnet', 'ts']);
  assert.equal(m.lang, undefined);
  assert.equal(m.nodes.filter((n) => n.id === 'http:POST /api/receive').length, 1);
  assert.deepEqual(validateBoundaries(m).errors, []);
  assert.equal(m.stats.unresolved, 1);
});

test('joinRoutes', () => {
  const j = joinRoutes(mergeBoundaries([dotnet(), ts()]));
  const post = j.pairs.find((p) => p.route === 'http:POST /api/receive');
  assert.deepEqual(post.servers, ['cs:Acme.Receive.Controllers.ReceiveController.Post']);
  assert.equal(post.clients.length, 2);
  const files = j.pairs.find((p) => p.route === 'http:GET /api/files/{}');
  assert.equal(files.servers.length, 1);
  assert.equal(files.clients.length, 1);
  assert.ok(j.orphans.servers.includes('http:GET /api/health'));
  assert.deepEqual(j.orphans.clients, []);
});

test('determinístico', () => {
  assert.equal(JSON.stringify(mergeBoundaries([dotnet(), ts()])), JSON.stringify(mergeBoundaries([ts(), dotnet()])));
});

test('generatedAt = maior dos adapters; aresta duplicada 1×', () => {
  const a = dotnet();
  const b = ts();
  b.generatedAt = '2026-11-24T00:00:00.000Z';
  b.nodes.push(...a.nodes.filter((n) => n.id.endsWith('IFileProcessor') || n.id.endsWith('.FileProcessor')));
  b.edges.push(structuredClone(a.edges.find((e) => e.kind === 'di_binds')));
  const m = mergeBoundaries([a, b]);
  assert.equal(m.generatedAt, '2026-11-24T00:00:00.000Z');
  const e0 = a.edges.find((e) => e.kind === 'di_binds');
  assert.equal(m.edges.filter((e) => e.kind === e0.kind && e.from === e0.from && e.to === e0.to).length, 1);
});

test('nó com file vence nó sem file', () => {
  const a = { version: 1, lang: 'a', nodes: [{ id: 'cs:X', kind: 'type', name: 'X' }], edges: [] };
  const b = { version: 1, lang: 'b', nodes: [{ id: 'cs:X', kind: 'type', name: 'X', file: 'x.cs', line: 1 }], edges: [] };
  assert.equal(mergeBoundaries([a, b]).nodes[0].file, 'x.cs');
});
