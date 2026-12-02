// T020: resolveQuery (consulta do usuário → label único do grafo mesclado, research D4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveQuery } from '../../src/query/resolve.mjs';
import { mergeBoundaries } from '../../src/index/merge.mjs';
import { buildMergedGraph } from '../../src/index/graph-merge.mjs';

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'fronteiras');
const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const merged = buildMergedGraph({
  graph: load('graph.json'),
  boundaries: mergeBoundaries([load('boundaries.dotnet.json'), load('boundaries.ts.json')]),
}).merged;

test('nome qualificado sem e com parênteses', () => {
  for (const q of ['ReceiveController.Post', 'ReceiveController.Post()', 'receivecontroller.post']) {
    const r = resolveQuery(merged, q);
    assert.equal(r.status, 'ok', q);
    assert.equal(r.label, 'ReceiveController.Post()');
  }
});

test('nome simples ambíguo e único', () => {
  const amb = resolveQuery(merged, 'ProcessFile');
  assert.equal(amb.status, 'ambiguous');
  assert.equal(amb.candidates.length, 2);
  assert.deepEqual(amb.candidates.map((c) => c.label).sort(), ['FileProcessor.ProcessFile()', 'IFileProcessor.ProcessFile()']);
  assert.equal(resolveQuery(merged, 'sendReceive').label, 'sendReceive()');
  assert.equal(resolveQuery(merged, 'FileProcessor').label, 'FileProcessor');
});

test('id de boundaries', () => {
  assert.equal(resolveQuery(merged, 'cs:Acme.Receive.Services.FileProcessor.ProcessFile').label, 'FileProcessor.ProcessFile()');
  assert.equal(resolveQuery(merged, 'ts:acme-web/src/upload.ts#uploadAll').label, 'uploadAll()');
});

test('caminho de arquivo', () => {
  const r = resolveQuery(merged, 'Acme.Receive/Services.cs');
  assert.equal(r.status, 'ok');
  assert.equal(r.label, 'Services.cs');
  assert.equal(resolveQuery(merged, 'Acme.Receive\\Services.cs').label, 'Services.cs');
});

test('não encontrado', () => {
  assert.equal(resolveQuery(merged, 'Nada').status, 'none');
});
