import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ageDays, indexTestmap, loadTestmap, validateTestmap } from './testmap.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = path.resolve(HERE, '../../../../specs/007-fase-7-mapa-testes/contracts/testmap.schema.json');
const HASH = 'a'.repeat(64);

// Exemplo de specs/007-fase-7-mapa-testes/data-model.md (hash sha256 preenchido).
const example = () => ({
  version: 1,
  generatedAt: '2026-11-23T12:00:00.000Z',
  commit: null,
  tools: { 'dotnet-coverage': '18.12.0', vitest: '5.1.1' },
  projects: [
    {
      id: 'dotnet:tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj',
      stack: 'dotnet',
      root: 'tests/Acme.Calc.Tests',
      manifest: 'tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj',
      references: ['src/Acme.Calc/Acme.Calc.csproj'],
      sourceRoots: ['src/Acme.Calc'],
    },
    { id: 'ts:web', stack: 'ts', root: 'web', manifest: 'web/package.json', references: [], sourceRoots: ['web/src'] },
  ],
  tests: [
    {
      id: 'dotnet:Acme.Calc.Tests.CalcTests',
      project: 'dotnet:tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj',
      file: 'tests/Acme.Calc.Tests/CalcTests.cs',
      filter: 'FullyQualifiedName~Acme.Calc.Tests.CalcTests',
      source: 'coverage',
      durationMs: 840,
      covers: [{ file: 'src/Acme.Calc/Calc.cs', methods: ['Add', 'Mul'] }],
    },
    {
      id: 'dotnet:Acme.Calc.Tests.PipelineTests',
      project: 'dotnet:tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj',
      file: 'tests/Acme.Calc.Tests/PipelineTests.cs',
      filter: 'FullyQualifiedName~Acme.Calc.Tests.PipelineTests',
      source: 'heuristic',
      covers: [{ file: 'src/Acme.Calc/Calc.cs', methods: [] }],
    },
  ],
  sources: {
    'src/Acme.Calc/Calc.cs': { hash: HASH },
    'tests/Acme.Calc.Tests/CalcTests.cs': { hash: HASH },
  },
});

const without = (doc, mutate) => {
  const copy = structuredClone(doc);
  mutate(copy);
  return copy;
};

// Mini-validador de JSON Schema (draft-07), só o subconjunto que o schema do testmap usa.
function schemaOk(schema, value) {
  if ('const' in schema && value !== schema.const) return false;
  if (schema.enum && !schema.enum.includes(value)) return false;
  const types = schema.type === undefined ? null : [].concat(schema.type);
  const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
  if (types && !types.some((t) => t === typeOf(value) || (t === 'number' && typeof value === 'number'))) return false;
  if (typeof value === 'string' && schema.pattern && !new RegExp(schema.pattern).test(value)) return false;
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) return false;
  if (Array.isArray(value) && schema.items) return value.every((v) => schemaOk(schema.items, v));
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required ?? []) if (!(key in value)) return false;
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      if (key in value && !schemaOk(sub, value[key])) return false;
    }
    if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
      const known = new Set(Object.keys(schema.properties ?? {}));
      for (const [key, v] of Object.entries(value)) {
        if (!known.has(key) && !schemaOk(schema.additionalProperties, v)) return false;
      }
    }
  }
  return true;
}

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dk-testmap-'));
}

function writeTestmap(root, content) {
  fs.mkdirSync(path.join(root, '.deviakit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.deviakit', 'testmap.json'), content);
}

test('valida documento do data-model', () => {
  assert.deepEqual(validateTestmap(example()), { ok: true, errors: [] });
});

test('recusa version 2', () => {
  const r = validateTestmap({ ...example(), version: 2 });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('version')));
});

test('recusa test sem filter', () => {
  const r = validateTestmap(without(example(), (d) => { delete d.tests[0].filter; }));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('tests[0].filter')));
});

test('concorda com o JSON Schema', () => {
  const schema = JSON.parse(fs.readFileSync(SCHEMA, 'utf8'));
  const docs = [
    ['válido: exemplo', example(), true],
    ['válido: commit string e sem tools', without(example(), (d) => { d.commit = 'abc'; delete d.tools; }), true],
    ['válido: sem covers.methods', without(example(), (d) => { delete d.tests[0].covers[0].methods; }), true],
    ['inválido: version 2', { ...example(), version: 2 }, false],
    ['inválido: stack desconhecida', without(example(), (d) => { d.projects[0].stack = 'java'; }), false],
    ['inválido: hash curto', without(example(), (d) => { d.sources['src/Acme.Calc/Calc.cs'].hash = 'abc'; }), false],
    ['inválido: durationMs negativo', without(example(), (d) => { d.tests[0].durationMs = -1; }), false],
    ['inválido: durationMs fracionário', without(example(), (d) => { d.tests[0].durationMs = 1.5; }), false],
    ['inválido: cover sem file', without(example(), (d) => { d.tests[0].covers[0] = { methods: [] }; }), false],
    ['inválido: methods com número', without(example(), (d) => { d.tests[0].covers[0].methods = [1]; }), false],
    ['inválido: tools com número', without(example(), (d) => { d.tools.vitest = 5; }), false],
    ['inválido: source desconhecido', without(example(), (d) => { d.tests[0].source = 'magic'; }), false],
    ['inválido: sem sources', without(example(), (d) => { delete d.sources; }), false],
    ['inválido: raiz é array', [], false],
  ];
  for (const [name, doc, expected] of docs) {
    const viaSchema = schemaOk(schema, doc);
    assert.equal(viaSchema, expected, `mini-validador diverge da expectativa em "${name}"`);
    assert.equal(validateTestmap(doc).ok, viaSchema, `validateTestmap diverge do schema em "${name}"`);
  }
});

test('validateTestmap não lança com tipos errados', () => {
  for (const doc of [null, undefined, 1, 'x', [], { version: 1, projects: 'x', tests: 3, sources: [] }]) {
    assert.equal(validateTestmap(doc).ok, false);
  }
  const r = validateTestmap(without(example(), (d) => { d.tests[0] = null; d.projects[1] = 'x'; }));
  assert.equal(r.ok, false);
});

test('loadTestmap ausente', () => {
  assert.deepEqual(loadTestmap({ root: tmpRoot() }), { testmap: null, warnings: [] });
});

test('loadTestmap corrompido', () => {
  const root = tmpRoot();
  writeTestmap(root, '{');
  const r = loadTestmap({ root });
  assert.equal(r.testmap, null);
  assert.match(r.warnings[0], /testmap/);
});

test('loadTestmap inválido (version 2) avisa e devolve null', () => {
  const root = tmpRoot();
  writeTestmap(root, JSON.stringify({ ...example(), version: 2 }));
  const r = loadTestmap({ root });
  assert.equal(r.testmap, null);
  assert.match(r.warnings[0], /testmap inválido.*version/);
});

test('loadTestmap com BOM', () => {
  const root = tmpRoot();
  writeTestmap(root, `﻿${JSON.stringify(example())}`);
  assert.equal(loadTestmap({ root }).testmap.version, 1);
});

test('loadTestmap nunca lança (raiz inválida, caminho é diretório)', () => {
  assert.deepEqual(loadTestmap(), { testmap: null, warnings: [] });
  const root = tmpRoot();
  fs.mkdirSync(path.join(root, '.deviakit', 'testmap.json'), { recursive: true });
  const r = loadTestmap({ root });
  assert.equal(r.testmap, null);
  assert.match(r.warnings[0], /testmap/);
});

test('indexa byCoveredFile', () => {
  const doc = without(example(), (d) => { d.tests[1].covers = [{ file: 'src/Acme.Calc/Calc.cs' }]; });
  const index = indexTestmap(doc);
  assert.equal(index.byCoveredFile.get('src/Acme.Calc/Calc.cs').length, 2);
  assert.equal(index.byTestId.get('dotnet:Acme.Calc.Tests.CalcTests').file, 'tests/Acme.Calc.Tests/CalcTests.cs');
  assert.equal(index.byTestFile.get('tests/Acme.Calc.Tests/CalcTests.cs').id, 'dotnet:Acme.Calc.Tests.CalcTests');
  assert.equal(index.projectsById.get('ts:web').root, 'web');
});

test('indexa classe parcial por todos os arquivos', () => {
  const doc = without(example(), (d) => { d.tests[0].files = ['tests/A/CalcTests.cs', 'tests/A/CalcTests.Extra.cs']; });
  const index = indexTestmap(doc);
  assert.equal(index.byTestFile.get('tests/A/CalcTests.Extra.cs').id, 'dotnet:Acme.Calc.Tests.CalcTests');
});

test('indexa teste que cobre o mesmo arquivo duas vezes só uma vez', () => {
  const doc = without(example(), (d) => { d.tests[0].covers.push({ file: 'src/Acme.Calc/Calc.cs' }); });
  assert.equal(indexTestmap(doc).byCoveredFile.get('src/Acme.Calc/Calc.cs').length, 2);
});

test('ageDays', () => {
  const now = new Date('2026-12-13T12:00:00.000Z');
  assert.equal(ageDays({ generatedAt: '2026-11-23T12:00:00.000Z' }, now), 20);
  assert.equal(ageDays({ generatedAt: 'ontem' }, now), Number.POSITIVE_INFINITY);
});
