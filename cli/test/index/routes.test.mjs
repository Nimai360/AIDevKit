// T007: normalização de rota (research D12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRoute, routeId, routeNodeId, routeLabel } from '../../src/index/routes.mjs';

test('método maiúsculo, path minúsculo sem / final', () => {
  assert.deepEqual(normalizeRoute('post', '/API/Receive/'), { method: 'POST', path: '/api/receive', confidence: 'exact' });
});

test('parâmetros viram {}', () => {
  assert.equal(normalizeRoute('GET', '/api/files/{id:int}').path, '/api/files/{}');
  assert.equal(normalizeRoute('GET', 'api/files/{*rest}').path, '/api/files/{}');
  assert.equal(normalizeRoute('GET', '/users/:id').path, '/users/{}');
  assert.equal(normalizeRoute('GET', '/api/files/{id:int}').confidence, 'exact');
});

test('template de parâmetro', () => {
  assert.deepEqual(normalizeRoute('GET', '/api/files/${id}'), { method: 'GET', path: '/api/files/{}', confidence: 'template' });
});

test('prefixo não resolvido', () => {
  assert.deepEqual(normalizeRoute('POST', '${BASE}/api/receive'), { method: 'POST', path: '/api/receive', confidence: 'template' });
});

test('esquema, host, query e fragmento', () => {
  assert.equal(normalizeRoute('GET', 'https://acme.example/api/x?q=1#f').path, '/api/x');
  assert.equal(normalizeRoute('GET', '/a//b').path, '/a/b');
  assert.equal(normalizeRoute('GET', '/').path, '/');
});

test('sem parte literal → null', () => {
  assert.equal(normalizeRoute('GET', ''), null);
  assert.equal(normalizeRoute('GET', '${url}'), null);
});

test('dica de confiança só piora', () => {
  assert.equal(normalizeRoute('GET', '/api/x', { confidence: 'guess' }).confidence, 'guess');
  assert.equal(normalizeRoute('GET', '/api/files/${id}', { confidence: 'exact' }).confidence, 'template');
});

test('ids e label', () => {
  assert.equal(routeNodeId('GET', '/api/files/{}'), 'http_get_api_files_p');
  assert.equal(routeId('POST', '/api/receive'), 'http:POST /api/receive');
  assert.equal(routeLabel('POST', '/api/receive'), 'POST /api/receive');
});
