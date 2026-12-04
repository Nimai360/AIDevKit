// T010: construção do grafo mesclado (ADR 0001, data-model §2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { qualifyMethodLabels, resolveNode, buildMergedGraph } from '../../src/index/graph-merge.mjs';
import { mergeBoundaries } from '../../src/index/merge.mjs';

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'fronteiras');
const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const boundaries = () => mergeBoundaries([load('boundaries.dotnet.json'), load('boundaries.ts.json')]);
const build = (graph = load('graph.json'), b = boundaries()) =>
  buildMergedGraph({ graph, boundaries: b, sourceGraph: 'graphify-out/graph.json', sourceBuiltAt: '2026-11-23T00:00:00.000Z', boundariesSha1: 'abc' });

const byLabel = (g, label) => g.nodes.filter((n) => n.label === label);
const one = (g, label) => { const r = byLabel(g, label); assert.equal(r.length, 1, `label ${label}: ${r.length}`); return r[0]; };
const link = (g, a, b, extra = {}) => g.links.find((l) => l.source === a && l.target === b && Object.entries(extra).every(([k, v]) => l[k] === v));

test('não muta o original', () => {
  const g = load('graph.json');
  const before = structuredClone(g);
  build(g);
  qualifyMethodLabels(g);
  assert.deepEqual(g, before);
});

test('labels qualificados', () => {
  const { merged } = build();
  const post = one(merged, 'ReceiveController.Post()');
  assert.ok(post.source_file.endsWith('Controllers.cs'));
  assert.equal(post.norm_label, 'receivecontroller.post()');
  one(merged, 'IFileProcessor.ProcessFile()');
  one(merged, 'FileProcessor.ProcessFile()');
  assert.equal(byLabel(merged, '.Post()').length, 0);
});

test('resolveNode por arquivo e nome', () => {
  const g = qualifyMethodLabels(load('graph.json'));
  const id = resolveNode(g, { id: 'cs:Acme.Receive.Services.FileProcessor', kind: 'type', name: 'FileProcessor', file: 'Acme.Receive/Services.cs', line: 10 });
  assert.equal(g.nodes.find((n) => n.id === id).label, 'FileProcessor');
  const m = resolveNode(g, { id: 'x', kind: 'method', name: 'ProcessFile', owner: 'IFileProcessor', file: 'Acme.Receive/Services.cs', line: 7 });
  assert.equal(g.nodes.find((n) => n.id === m).label, 'IFileProcessor.ProcessFile()');
  const ts = resolveNode(g, { id: 'ts:acme-web/src/api/receive.ts#sendReceive', kind: 'method', name: 'sendReceive', file: 'acme-web/src/api/receive.ts', line: 1 });
  assert.equal(g.nodes.find((n) => n.id === ts).label, 'sendReceive()');
  assert.equal(resolveNode(g, { id: 'y', kind: 'type', name: 'Nope', file: 'Acme.Receive/Nope.cs', line: 1 }), null);
});

test('rota injetada', () => {
  const { merged } = build();
  const r = merged.nodes.find((n) => n.id === 'http_post_api_receive');
  assert.ok(r);
  assert.equal(r.label, 'POST /api/receive');
  assert.equal(r._origin, 'aidevkit');
  const send = one(merged, 'sendReceive()').id;
  const post = one(merged, 'ReceiveController.Post()').id;
  assert.ok(link(merged, send, r.id, { relation: 'calls', context: 'http_calls' }));
  assert.ok(link(merged, r.id, post, { relation: 'calls', context: 'http_served_by' }));
});

test('DI', () => {
  const { merged } = build();
  const id = (l) => one(merged, l).id;
  assert.ok(link(merged, id('IFileProcessor'), id('FileProcessor'), { relation: 'implements', context: 'di_binds' }));
  assert.ok(link(merged, id('IFileProcessor.ProcessFile()'), id('FileProcessor.ProcessFile()'), { relation: 'calls', context: 'di_binds' }));
});

test('mensageria', () => {
  const { merged } = build();
  const id = (l) => one(merged, l).id;
  const topic = merged.nodes.find((n) => n.id === 'msg_file_converted');
  assert.equal(topic.label, 'msg FileConverted');
  assert.ok(link(merged, id('FileProcessor.ProcessFile()'), 'msg_file_converted', { context: 'publishes' }));
  assert.ok(link(merged, 'msg_file_converted', id('ConvertedHandler.Handle()'), { context: 'consumes' }));
  const cfg = merged.nodes.find((n) => n.id === 'cfg_converter');
  assert.equal(cfg.label, 'cfg Converter');
  assert.ok(link(merged, id('ConverterOptions'), 'cfg_converter', { relation: 'references', context: 'reads_config' }));
});

test('confiança', () => {
  const { merged } = build();
  const up = one(merged, 'uploadAll()').id;
  const l = merged.links.find((x) => x.source === up);
  assert.equal(l.confidence, 'INFERRED');
  assert.equal(l.confidence_score, 0.7);
  assert.equal(l.aidevkit_confidence, 'template');
  const send = merged.links.find((x) => x.source === one(merged, 'sendReceive()').id && x._origin === 'aidevkit');
  assert.equal(send.confidence_score, 0.9);
  const di = merged.links.find((x) => x.context === 'di_binds');
  assert.equal(di.confidence, 'EXTRACTED');
  assert.equal(di.confidence_score, 1);
  assert.equal(send.source_file, 'acme-web/src/api/receive.ts');
  assert.equal(send.source_location, 'L2');
});

test('topo ganha aidevkit', () => {
  const { merged, stats } = build();
  assert.deepEqual(merged.aidevkit, { version: 1, sourceGraph: 'graphify-out/graph.json', sourceBuiltAt: '2026-11-23T00:00:00.000Z', boundariesSha1: 'abc', unresolved: 0 });
  assert.equal(stats.unresolved, 0);
  assert.ok(stats.addedNodes > 0 && stats.addedLinks > 0);
});

test('sem graph.json', () => {
  const { merged } = buildMergedGraph({ graph: null, boundaries: boundaries(), sourceGraph: null, sourceBuiltAt: null, boundariesSha1: 'abc' });
  assert.ok(merged.nodes.length > 0);
  assert.ok(merged.nodes.every((n) => n._origin === 'aidevkit'));
  assert.equal(merged.aidevkit.sourceGraph, null);
  assert.deepEqual(merged.hyperedges, []);
  assert.equal(merged.directed, false);
});

test('símbolo fora do grafo', () => {
  const b = boundaries();
  b.nodes.push({ id: 'cs:Acme.Receive.Nope', kind: 'type', name: 'Nope', file: 'Acme.Receive/Nope.cs', line: 1, lang: 'cs' });
  b.edges.push({ from: 'cs:Acme.Receive.Nope', to: 'cfg:Converter', kind: 'reads_config', meta: {} });
  const { merged, stats } = build(load('graph.json'), b);
  const n = merged.nodes.find((x) => x.label === 'Nope');
  assert.match(n.id, /^aidevkit_/);
  assert.equal(stats.unresolved, 1);
  assert.equal(merged.aidevkit.unresolved, 1);
});

test('determinístico', () => {
  assert.equal(JSON.stringify(build()), JSON.stringify(build()));
});
