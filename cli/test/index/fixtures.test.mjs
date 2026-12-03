// T008: fixtures do núcleo (grafo gravado + boundaries esperados).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateBoundaries } from '../../src/index/schema.mjs';

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'fronteiras');
const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));

test('boundaries de fixture validam', () => {
  for (const f of ['boundaries.dotnet.json', 'boundaries.ts.json']) {
    const r = validateBoundaries(load(f));
    assert.deepEqual(r.errors, [], f);
  }
  assert.equal(load('boundaries.dotnet.json').lang, 'dotnet');
  assert.equal(load('boundaries.ts.json').lang, 'ts');
  assert.equal(load('boundaries.ts.json').stats.unresolved, 1);
});

test('conteúdo mínimo dos boundaries (T008)', () => {
  const d = load('boundaries.dotnet.json');
  const typeDi = d.edges.filter((e) => e.kind === 'di_binds' && !e.meta?.member);
  assert.equal(typeDi.length, 4);
  assert.ok(d.edges.some((e) => e.kind === 'di_binds' && e.meta?.member && e.from.endsWith('IFileProcessor.ProcessFile')));
  assert.deepEqual(d.edges.filter((e) => e.kind === 'http_serves').map((e) => e.to).sort(),
    ['http:GET /api/files/{}', 'http:GET /api/health', 'http:POST /api/receive']);
  for (const k of ['publishes', 'consumes', 'reads_config']) assert.equal(d.edges.filter((e) => e.kind === k).length, 1, k);
  const t = load('boundaries.ts.json');
  assert.deepEqual(t.edges.map((e) => [e.from.split('#')[1], e.meta.confidence]).sort(),
    [['getFile', 'template'], ['sendReceive', 'exact'], ['uploadAll', 'template']]);
});

test('graph.json é node-link', () => {
  const g = load('graph.json');
  assert.ok(Array.isArray(g.nodes) && Array.isArray(g.links));
  assert.ok(g.nodes.some((n) => n.label === '.Post()' && String(n.source_file).endsWith('Controllers.cs')));
  assert.ok(g.nodes.some((n) => n.label === 'sendReceive()'));
});

test('cada nó de boundaries com file aponta para source_file existente no grafo', () => {
  const files = new Set(load('graph.json').nodes.map((n) => n.source_file));
  for (const f of ['boundaries.dotnet.json', 'boundaries.ts.json']) {
    for (const n of load(f).nodes.filter((x) => x.file)) assert.ok(files.has(n.file), `${f}: ${n.id} → ${n.file}`);
  }
});

test('sem caminho absoluto', () => {
  const bad = [];
  const walk = (v) => {
    if (typeof v === 'string') { if (/^[A-Za-z]:[\\/]|^\//.test(v)) bad.push(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(load('graph.json'));
  assert.deepEqual(bad, []);
});
