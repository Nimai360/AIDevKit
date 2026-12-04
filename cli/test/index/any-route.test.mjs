// ACCEPT: rota servida com método ANY liga clientes de qualquer verbo no mesmo caminho.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeBoundaries, joinRoutes } from '../../src/index/merge.mjs';

const route = (m, p) => ({ id: `http:${m} ${p}`, kind: 'route', method: m, path: p });
const method = (id) => ({ id, kind: 'method', name: id });
const doc = (lang, nodes, edges) => ({ version: 1, lang, nodes, edges });

const server = doc('go', [method('go:a.go#legacy'), route('ANY', '/legacy'), method('go:a.go#exact'), route('GET', '/both')], [
  { from: 'go:a.go#legacy', to: 'http:ANY /legacy', kind: 'http_serves', meta: {} },
  { from: 'go:a.go#exact', to: 'http:GET /both', kind: 'http_serves', meta: {} },
]);
const clients = doc('python', [method('py:c.py#post'), method('py:c.py#get'), method('py:c.py#both'), route('POST', '/legacy'), route('GET', '/legacy'), route('GET', '/both')], [
  { from: 'py:c.py#post', to: 'http:POST /legacy', kind: 'http_calls', meta: { confidence: 'exact' } },
  { from: 'py:c.py#get', to: 'http:GET /legacy', kind: 'http_calls', meta: { confidence: 'exact' } },
  { from: 'py:c.py#both', to: 'http:GET /both', kind: 'http_calls', meta: { confidence: 'exact' } },
]);

test('joinRoutes: ANY casa cliente de qualquer verbo; rota exata segue igual', () => {
  const j = joinRoutes(mergeBoundaries([server, clients]));
  const post = j.pairs.find((p) => p.route === 'http:POST /legacy');
  const get = j.pairs.find((p) => p.route === 'http:GET /legacy');
  assert.ok(post && get, JSON.stringify(j));
  assert.deepEqual(post.servers, ['go:a.go#legacy']);
  assert.deepEqual(post.clients, ['py:c.py#post']);
  assert.deepEqual(get.servers, ['go:a.go#legacy']);
  const both = j.pairs.find((p) => p.route === 'http:GET /both');
  assert.deepEqual(both.servers, ['go:a.go#exact']);
  assert.ok(!j.orphans.servers.includes('http:ANY /legacy'), 'ANY com cliente não é órfã');
  assert.deepEqual(j.orphans.clients, []);
});

test('joinRoutes: ANY sem cliente é órfã de servidor', () => {
  const j = joinRoutes(mergeBoundaries([server]));
  assert.ok(j.orphans.servers.includes('http:ANY /legacy'));
});
