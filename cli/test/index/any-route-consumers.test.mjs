// Consumidores que ligam servidor↔cliente por id de rota casam também `http:ANY <path>`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookupRoute } from '../../src/route.mjs';
import { buildMergedGraph } from '../../src/index/graph-merge.mjs';

const route = (m, p) => ({ id: `http:${m} ${p}`, kind: 'route', method: m, path: p });
const method = (id, name) => ({ id, kind: 'method', name, file: 'a.go', line: 3, lang: 'go' });
const b = {
  version: 1,
  nodes: [method('go:a.go#legacy', 'legacy'), method('go:a.go#caller', 'caller'), route('ANY', '/legacy'), route('GET', '/legacy')],
  edges: [
    { from: 'go:a.go#legacy', to: 'http:ANY /legacy', kind: 'http_serves', meta: {} },
    { from: 'go:a.go#caller', to: 'http:GET /legacy', kind: 'http_calls', meta: { confidence: 'exact', at: 'a.go:9', client: 'fetch' } },
  ],
};

test('aidevkit route GET /p acha servidor ANY', () => {
  const r = lookupRoute(b, 'GET', '/legacy');
  assert.deepEqual(r.servers.map((s) => s.id), ['go:a.go#legacy']);
  assert.deepEqual(r.clients.map((c) => c.id), ['go:a.go#caller']);
});

test('aidevkit route GET /p acha servidor ANY mesmo sem nó GET', () => {
  const only = { ...b, nodes: b.nodes.filter((n) => n.id !== 'http:GET /legacy'), edges: b.edges.slice(0, 1) };
  const r = lookupRoute(only, 'POST', '/legacy');
  assert.equal(r.servers.length, 1);
  assert.equal(lookupRoute(only, 'POST', '/outra'), null);
});

test('grafo mesclado: rota do cliente liga à rota ANY (caminho cliente→servidor)', () => {
  const { merged } = buildMergedGraph({ graph: null, boundaries: b });
  const get = merged.nodes.find((n) => n.label === 'GET /legacy');
  const any = merged.nodes.find((n) => n.label === 'ANY /legacy');
  assert.ok(merged.links.some((l) => l.source === get.id && l.target === any.id && l.context === 'http_any'));
});
