import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { declaredSymbols, referencingTests, stripComments } from './test-heuristic.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.resolve(HERE, '../../../../cli/test/fixtures/testmap');
const read = (...parts) => fs.readFileSync(path.join(FIXTURES, ...parts), 'utf8');
const testFile = (name) => ({ file: name, text: read('dotnet', 'tests', 'Acme.Calc.Tests', name) });
const csTests = () => ['CalcTests.cs', 'FormatterTests.cs', 'PipelineTests.cs', 'SlowTests.cs'].map(testFile);

test('cs declara tipos', () => {
  assert.deepEqual(declaredSymbols('Calc.cs', read('dotnet', 'src', 'Acme.Calc', 'Calc.cs')), ['Calc']);
  const text = 'public record Money(int V);\ninternal enum Kind { A }\npublic readonly record struct Pair(int A);';
  assert.deepEqual(declaredSymbols('X.cs', text), ['Money', 'Kind', 'Pair']);
});

test('cs: struct, interface e genéricos', () => {
  const text = 'public struct Point {}\npublic interface IThing<T> {}\ninternal sealed class Box<T> : IThing<T> {}';
  assert.deepEqual(declaredSymbols('X.cs', text), ['Point', 'IThing', 'Box']);
});

test('ts declara exports', () => {
  assert.deepEqual(declaredSymbols('math.ts', read('ts', 'web', 'src', 'math.ts')), ['sum', 'mul']);
  assert.deepEqual(declaredSymbols('a.ts', 'export default function foo() {}'), ['foo']);
});

test('ts: class, interface, type, enum, async e lista de exports', () => {
  const text = [
    'export class Alpha {}',
    'export interface Beta {}',
    'export type Gamma = string;',
    'export enum Delta { A }',
    'export async function epsilon() {}',
    'export abstract class Zeta {}',
    'const hidden = 1;',
    "export { hidden as shown, other } from './x';",
  ].join('\n');
  const expected = ['Alpha', 'Beta', 'Gamma', 'Delta', 'epsilon', 'Zeta', 'shown', 'other'];
  assert.deepEqual(declaredSymbols('a.ts', text), expected);
});

test('ts: reexport declara os nomes reexportados', () => {
  assert.deepEqual(declaredSymbols('index.ts', read('ts', 'web', 'src', 'index.ts')), ['sum', 'mul']);
});

test('declaração dentro de comentário não conta', () => {
  assert.deepEqual(declaredSymbols('a.cs', '// class Fantasma\n/* struct Outro */\nclass Real {}'), ['Real']);
});

test('referencia direta', () => {
  const map = referencingTests({ symbols: ['Calc'], testFiles: csTests() });
  assert.deepEqual([...map.keys()], ['CalcTests.cs', 'PipelineTests.cs']);
  assert.deepEqual(map.get('CalcTests.cs'), ['Calc']);
  assert.equal(map.has('SlowTests.cs'), false);
});

test('palavra inteira: CalcTests não cita Calculator', () => {
  const files = [{ file: 'T.cs', text: 'new Calculator();' }];
  assert.equal(referencingTests({ symbols: ['Calc'], testFiles: files }).size, 0);
});

test('ignora comentário', () => {
  const files = [
    { file: 'a.cs', text: '// Calc' },
    { file: 'b.cs', text: '/* Calc\n Calc */ int x;' },
    { file: 'c.cs', text: '  new Calc(); // fim' },
  ];
  assert.deepEqual([...referencingTests({ symbols: ['Calc'], testFiles: files }).keys()], ['c.cs']);
});

test('// dentro de string não esconde o código depois dele', () => {
  const files = [
    { file: 'a.cs', text: 'var u = "http://x"; new Calc();' },
    { file: 'b.cs', text: 'var p = @"C:\\dir\\"; new Calc();' },
    { file: 'c.ts', text: "const u = 'http://x'; sum(1, 2);" },
  ];
  const hits = referencingTests({ symbols: ['Calc', 'sum'], testFiles: files });
  assert.deepEqual([...hits.keys()], ['a.cs', 'b.cs', 'c.ts']);
});

test('stripComments mantém o código e remove só os comentários', () => {
  assert.equal(stripComments('a // b\nc /* d */ e').replace(/\s+/g, ' '), 'a c e');
});

test('reexport: index.test.ts cita sum e referencia math.ts', () => {
  const symbols = declaredSymbols('math.ts', read('ts', 'web', 'src', 'math.ts'));
  const files = ['math.test.ts', 'format.test.ts', 'index.test.ts', 'slow.test.ts']
    .map((name) => ({ file: name, text: read('ts', 'web', 'test', name) }));
  assert.deepEqual([...referencingTests({ symbols, testFiles: files }).keys()], ['math.test.ts', 'index.test.ts']);
});

test('símbolo curto ignorado', () => {
  const files = [{ file: 'a.cs', text: 'var x = new Id(); Db.Run();' }];
  assert.equal(referencingTests({ symbols: ['Id', 'Db'], testFiles: files }).size, 0);
});

test('símbolo com $ é achado como palavra inteira', () => {
  const files = [{ file: 'a.ts', text: 'use($store);' }, { file: 'b.ts', text: 'use(my$store);' }];
  assert.deepEqual([...referencingTests({ symbols: ['$store'], testFiles: files }).keys()], ['a.ts']);
});

test('entradas vazias não lançam', () => {
  assert.equal(referencingTests().size, 0);
  assert.deepEqual(declaredSymbols('a.cs', undefined), []);
});

test('cs: namespace e using não citam o tipo; using static cita', () => {
  const files = [
    { file: 'a.cs', text: 'using Acme.Calc;\nnamespace Acme.Calc.Tests;\nclass X {}' },
    { file: 'b.cs', text: 'using static Acme.Calc.Calc;\nclass Y {}' },
    { file: 'c.cs', text: 'using Alias = Acme.Calc;\nclass Z { Calc c; }' },
  ];
  assert.deepEqual([...referencingTests({ symbols: ['Calc'], testFiles: files }).keys()], ['b.cs', 'c.cs']);
});
