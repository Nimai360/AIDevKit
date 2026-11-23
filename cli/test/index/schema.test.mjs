// T004: esquema boundaries + validador zero-deps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NODE_KINDS, EDGE_KINDS, CONFIDENCE, LIFETIMES, validateBoundaries } from '../../src/index/schema.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

// Cópia do exemplo de data-model.md §1 (sem comentários).
export function example() {
  return {
    version: 1,
    generatedAt: '2026-11-23T12:00:00.000Z',
    commit: null,
    lang: 'dotnet',
    nodes: [
      { id: 'cs:Acme.Receive.Services.FileProcessor', kind: 'type', name: 'FileProcessor', file: 'Acme.Receive/Services.cs', line: 12, lang: 'cs' },
      { id: 'cs:Acme.Receive.Controllers.ReceiveController.Post', kind: 'method', name: 'Post', owner: 'ReceiveController', file: 'Acme.Receive/Controllers.cs', line: 15, lang: 'cs' },
      { id: 'ts:src/api/receive.ts#sendReceive', kind: 'method', name: 'sendReceive', file: 'src/api/receive.ts', line: 3, lang: 'ts' },
      { id: 'http:POST /api/receive', kind: 'route', method: 'POST', path: '/api/receive' },
      { id: 'msg:FileConverted', kind: 'topic', name: 'FileConverted' },
      { id: 'cfg:Converter', kind: 'config', name: 'Converter' },
      { id: 'cs:Acme.Receive.Services.IFileProcessor', kind: 'type', name: 'IFileProcessor' },
      { id: 'cs:Acme.Receive.Services.IFileProcessor.ProcessFile', kind: 'method', name: 'ProcessFile', owner: 'IFileProcessor' },
      { id: 'cs:Acme.Receive.Services.FileProcessor.ProcessFile', kind: 'method', name: 'ProcessFile', owner: 'FileProcessor' },
      { id: 'cs:Acme.Receive.Messaging.ConvertedHandler.Handle', kind: 'method', name: 'Handle', owner: 'ConvertedHandler' },
      { id: 'cs:Acme.Receive.Services.ConverterOptions', kind: 'type', name: 'ConverterOptions' },
    ],
    edges: [
      { from: 'cs:Acme.Receive.Services.IFileProcessor', to: 'cs:Acme.Receive.Services.FileProcessor', kind: 'di_binds', meta: { lifetime: 'Scoped', at: 'Acme.Receive/Program.cs:9', registration: 'AddScoped' } },
      { from: 'cs:Acme.Receive.Services.IFileProcessor.ProcessFile', to: 'cs:Acme.Receive.Services.FileProcessor.ProcessFile', kind: 'di_binds', meta: { member: true, lifetime: 'Scoped', at: 'Acme.Receive/Program.cs:9' } },
      { from: 'cs:Acme.Receive.Controllers.ReceiveController.Post', to: 'http:POST /api/receive', kind: 'http_serves', meta: { request: 'Acme.Receive.Controllers.ReceiveRequest', response: null, at: 'Acme.Receive/Controllers.cs:14' } },
      { from: 'ts:src/api/receive.ts#sendReceive', to: 'http:POST /api/receive', kind: 'http_calls', meta: { confidence: 'exact', at: 'src/api/receive.ts:4', client: 'fetch' } },
      { from: 'cs:Acme.Receive.Services.FileProcessor.ProcessFile', to: 'msg:FileConverted', kind: 'publishes', meta: { pattern: 'IAcmeBus.Publish*', at: 'Acme.Receive/Services.cs:20' } },
      { from: 'msg:FileConverted', to: 'cs:Acme.Receive.Messaging.ConvertedHandler.Handle', kind: 'consumes', meta: { pattern: 'IAcmeHandler<*>.Handle' } },
      { from: 'cs:Acme.Receive.Services.ConverterOptions', to: 'cfg:Converter', kind: 'reads_config', meta: { at: 'Acme.Receive/Program.cs:12' } },
    ],
    stats: { files: 6, unresolved: 0 },
  };
}

const errs = (doc) => validateBoundaries(doc).errors.join(' | ');

test('exemplo do data-model valida', () => {
  const r = validateBoundaries(example());
  assert.deepEqual(r.errors, []);
  assert.equal(r.ok, true);
});

test('kind de aresta desconhecido', () => {
  const d = example();
  d.edges[0].kind = 'calls';
  assert.equal(validateBoundaries(d).ok, false);
  assert.match(errs(d), /edges\[0\]\.kind/);
});

test('http_calls sem confidence', () => {
  const d = example();
  delete d.edges[3].meta.confidence;
  assert.equal(validateBoundaries(d).ok, false);
  assert.match(errs(d), /edges\[3\]\.meta\.confidence/);
});

test('aresta para nó inexistente', () => {
  const d = example();
  d.edges[0].to = 'http:GET /x';
  assert.match(errs(d), /edges\[0\]\.to/);
});

test('version 2', () => {
  const d = example();
  d.version = 2;
  assert.match(errs(d), /version/);
});

test('lifetime inválido e confidence inválida', () => {
  const d = example();
  d.edges[0].meta.lifetime = 'Forever';
  d.edges[3].meta.confidence = 'talvez';
  const e = errs(d);
  assert.match(e, /edges\[0\]\.meta\.lifetime/);
  assert.match(e, /edges\[3\]\.meta\.confidence/);
});

test('enums do schema = enums do código', () => {
  const s = JSON.parse(fs.readFileSync(path.join(ROOT, 'cli', 'schema', 'boundaries.schema.json'), 'utf8'));
  assert.deepEqual(s.properties.nodes.items.properties.kind.enum, NODE_KINDS);
  assert.deepEqual(s.properties.edges.items.properties.kind.enum, EDGE_KINDS);
  assert.deepEqual(s.definitions.confidence.enum, CONFIDENCE);
  assert.deepEqual(s.definitions.lifetime.enum, LIFETIMES);
});
