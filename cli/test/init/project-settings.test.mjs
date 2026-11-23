import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyMcpHygiene, enableProjectPlugin } from '../../src/init/project-settings.mjs';

function tmp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-pset-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const file = (root) => path.join(root, '.claude', 'settings.json');
const seed = (root, text) => {
  fs.mkdirSync(path.dirname(file(root)), { recursive: true });
  fs.writeFileSync(file(root), text);
};
const bytes = (root) => fs.readFileSync(file(root));

test('cria arquivo', (t) => {
  const root = tmp(t);
  const r = applyMcpHygiene({ root, deny: ['claude.ai Claude Docs'] });
  assert.equal(r.status, 'changed');
  assert.equal(r.id, 'mcp-hygiene');
  assert.equal(fs.readFileSync(file(root), 'utf8'), '{\n  "deniedMcpServers": [\n    {\n      "serverName": "claude.ai Claude Docs"\n    }\n  ]\n}\n');
});

test('preserva o resto e os existentes, sem reordenar', (t) => {
  const root = tmp(t);
  seed(root, '{"model":"x","deniedMcpServers":[{"serverUrl":"https://a.example/*"}]}');
  applyMcpHygiene({ root, deny: ['b'] });
  const data = JSON.parse(bytes(root));
  assert.equal(data.model, 'x');
  assert.deepEqual(data.deniedMcpServers, [{ serverUrl: 'https://a.example/*' }, { serverName: 'b' }]);
});

test('dedupe por serverName e idempotente', (t) => {
  const root = tmp(t);
  seed(root, '{"deniedMcpServers":[{"serverName":"b"}]}\n');
  const r1 = applyMcpHygiene({ root, deny: ['b', 'c', 'c'] });
  assert.equal(r1.status, 'changed');
  assert.deepEqual(JSON.parse(bytes(root)).deniedMcpServers, [{ serverName: 'b' }, { serverName: 'c' }]);
  const before = bytes(root);
  const r2 = applyMcpHygiene({ root, deny: ['b', 'c'] });
  assert.equal(r2.status, 'unchanged');
  assert.ok(bytes(root).equals(before));
});

test('deny vazio não cria arquivo nem diretório', (t) => {
  const root = tmp(t);
  const r = applyMcpHygiene({ root, deny: [] });
  assert.equal(r.status, 'unchanged');
  assert.deepEqual(fs.readdirSync(root), []);
});

test('JSON inválido: failed e bytes intactos', (t) => {
  const root = tmp(t);
  seed(root, '{');
  const before = bytes(root);
  const r = applyMcpHygiene({ root, deny: ['b'] });
  assert.equal(r.status, 'failed');
  assert.ok(bytes(root).equals(before));
  assert.equal(enableProjectPlugin({ root, pluginId: 'p@m' }).status, 'failed');
  assert.ok(bytes(root).equals(before));
});

test('formato inesperado (não-objeto, deniedMcpServers não-array): failed e intacto', (t) => {
  for (const text of ['[]\n', 'null\n', '{"deniedMcpServers":"x"}\n', '{"deniedMcpServers":[null]}\n']) {
    const root = tmp(t);
    seed(root, text);
    const r = applyMcpHygiene({ root, deny: ['b'] });
    assert.equal(r.status, 'failed', text);
    assert.equal(bytes(root).toString(), text);
  }
});

test('CRLF e BOM preservados', (t) => {
  const root = tmp(t);
  seed(root, '﻿{\r\n    "model": "x"\r\n}\r\n');
  applyMcpHygiene({ root, deny: ['b'] });
  const text = bytes(root).toString('utf8');
  assert.ok(text.startsWith('﻿{'));
  assert.ok(!/[^\r]\n/.test(text), 'só CRLF');
  assert.ok(text.endsWith('\r\n'));
  assert.ok(text.includes('\r\n    "model"'), 'indentação de 4 espaços mantida');
});

test('dry-run não escreve', (t) => {
  const root = tmp(t);
  const r = applyMcpHygiene({ root, deny: ['b'], dryRun: true });
  assert.equal(r.status, 'dry-run');
  assert.deepEqual(fs.readdirSync(root), []);
  const r2 = enableProjectPlugin({ root, pluginId: 'p@m', dryRun: true });
  assert.equal(r2.status, 'dry-run');
  assert.deepEqual(fs.readdirSync(root), []);
});

test('enableProjectPlugin', (t) => {
  const root = tmp(t);
  assert.equal(enableProjectPlugin({ root, pluginId: 'deviakit-db@deviakit' }).status, 'changed');
  assert.deepEqual(JSON.parse(bytes(root)).enabledPlugins, { 'deviakit-db@deviakit': true });
  const before = bytes(root);
  assert.equal(enableProjectPlugin({ root, pluginId: 'deviakit-db@deviakit' }).status, 'unchanged');
  assert.ok(bytes(root).equals(before));
  seed(root, '{"enabledPlugins":{"outro@x":false}}\n');
  enableProjectPlugin({ root, pluginId: 'deviakit-db@deviakit' });
  assert.deepEqual(JSON.parse(bytes(root)).enabledPlugins, { 'outro@x': false, 'deviakit-db@deviakit': true });
});

test('enabledPlugins existente com false é ligado', (t) => {
  const root = tmp(t);
  seed(root, '{"enabledPlugins":{"p@m":false}}\n');
  assert.equal(enableProjectPlugin({ root, pluginId: 'p@m' }).status, 'changed');
  assert.equal(JSON.parse(bytes(root)).enabledPlugins['p@m'], true);
});
