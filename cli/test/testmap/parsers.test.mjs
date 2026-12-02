import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseCobertura, relativeTo } from '../../src/testmap/cobertura.mjs';
import { parseIstanbul } from '../../src/testmap/istanbul.mjs';
import { DOTNET, TS } from '../fixtures/testmap/helpers.mjs';

const xml = (name) => fs.readFileSync(path.join(DOTNET, 'coverage', `${name}.cobertura.xml`), 'utf8');
const json = (name) => fs.readFileSync(path.join(TS, 'coverage', `${name}.json`), 'utf8');

const report = (classes) => `<coverage><packages><package><classes>${classes}</classes></package></packages>`
  + '</coverage>';
const cls = (filename, methods) => `<class name="C" filename="${filename}"><methods>${methods}</methods></class>`;
const line = (hits, i) => `<line number="${i + 1}" hits="${hits}" />`;
const method = (name, hits) => `<method name="${name}"><lines>${hits.map(line).join('')}</lines></method>`;

test('cobertura da fixture', () => {
  const calc = parseCobertura(xml('CalcTests'), { root: '/work' });
  assert.deepEqual(calc, [{ file: 'src/Acme.Calc/Calc.cs', methods: ['Add'] }]);
  const pipeline = parseCobertura(xml('PipelineTests'), { root: '/work' });
  assert.deepEqual(pipeline.map((c) => c.file), ['src/Acme.Calc/Calc.cs', 'src/Acme.Calc/Formatter.cs']);
  assert.deepEqual(parseCobertura(xml('SlowTests'), { root: '/work' }), []);
});

test('cobertura ignora hits zero', () => {
  const text = report(cls('/work/src/A.cs', method('Run', [0, 0])) + cls('/work/src/B.cs', method('Run', [0, 3])));
  assert.deepEqual(parseCobertura(text, { root: '/work' }), [{ file: 'src/B.cs', methods: ['Run'] }]);
});

test('cobertura: método só entra se tem linha executada', () => {
  const text = report(cls('/work/src/A.cs', method('Frio', [0]) + method('Quente', [0, 2])));
  assert.deepEqual(parseCobertura(text, { root: '/work' }), [{ file: 'src/A.cs', methods: ['Quente'] }]);
});

test('cobertura: hits com atributos em outra ordem e "00"', () => {
  const text = report(
    '<class filename="/work/src/A.cs"><methods><method name="M"><lines>'
    + '<line hits="0" number="1" /><line hits="00" number="2" /></lines></method></methods></class>'
    + '<class filename="/work/src/B.cs"><methods><method name="N"><lines>'
    + '<line hits="2" number="1" /></lines></method></methods></class>',
  );
  assert.deepEqual(parseCobertura(text, { root: '/work' }), [{ file: 'src/B.cs', methods: ['N'] }]);
});

test('cobertura: dedupe por arquivo (classes aninhadas) e métodos unidos', () => {
  const text = report(cls('/work/src/A.cs', method('Um', [1])) + cls('/work/src/A.cs', method('Dois', [1])));
  assert.deepEqual(parseCobertura(text, { root: '/work' }), [{ file: 'src/A.cs', methods: ['Dois', 'Um'] }]);
});

test('cobertura: elemento <class/> vazio não engole o próximo', () => {
  const text = report(`<class name="Vazio" filename="/work/src/V.cs" />${cls('/work/src/A.cs', method('Run', [1]))}`);
  assert.deepEqual(parseCobertura(text, { root: '/work' }), [{ file: 'src/A.cs', methods: ['Run'] }]);
});

test('cobertura: entidades XML no nome do arquivo', () => {
  const text = report(cls('/work/src/A&amp;B.cs', method('Run', [1])));
  assert.deepEqual(parseCobertura(text, { root: '/work' }), [{ file: 'src/A&B.cs', methods: ['Run'] }]);
});

test('cobertura caminho absoluto Windows', () => {
  const text = report(cls('C:\\proj\\src\\Acme.Calc\\Calc.cs', method('Add', [1])));
  assert.deepEqual(parseCobertura(text, { root: 'C:\\proj' }), [{ file: 'src/Acme.Calc/Calc.cs', methods: ['Add'] }]);
  assert.deepEqual(parseCobertura(text, { root: 'c:/proj/' }), [{ file: 'src/Acme.Calc/Calc.cs', methods: ['Add'] }]);
});

test('cobertura: arquivo fora da raiz é descartado', () => {
  const text = report(cls('/outro/pkg/Lib.cs', method('Run', [1])) + cls('/work-extra/X.cs', method('Run', [1])));
  assert.deepEqual(parseCobertura(text, { root: '/work' }), []);
});

test('cobertura xml inválido', () => {
  for (const bad of ['', 'não é xml', '<coverage><packages>', null, undefined, 42]) {
    assert.throws(() => parseCobertura(bad, { root: '/work' }), /Cobertura/, String(bad));
  }
});

test('istanbul da fixture', () => {
  const math = parseIstanbul(json('math.test'), { root: '/work' });
  assert.deepEqual(math, [{ file: 'web/src/math.ts', methods: ['sum'] }]);
  const files = parseIstanbul(json('index.test'), { root: '/work' }).map((c) => c.file);
  assert.deepEqual(files, ['web/src/index.ts', 'web/src/math.ts']);
  assert.deepEqual(parseIstanbul(json('slow.test'), { root: '/work' }), []);
});

test('istanbul exclui s tudo zero e node_modules', () => {
  const files = parseIstanbul(json('index.test'), { root: '/work' }).map((c) => c.file);
  assert.equal(files.includes('web/src/unused.ts'), false);
  assert.equal(files.some((f) => f.includes('node_modules')), false);
});

test('istanbul sem fnMap/f devolve methods vazio; funções anônimas são ignoradas', () => {
  const doc = {
    '/work/a.ts': { s: { 0: 1 } },
    '/work/b.ts': { s: { 0: 1 }, f: { 0: 1, 1: 1 }, fnMap: { 0: { name: '(anonymous_0)' }, 1: { name: 'run' } } },
  };
  assert.deepEqual(parseIstanbul(JSON.stringify(doc), { root: '/work' }), [
    { file: 'a.ts', methods: [] },
    { file: 'b.ts', methods: ['run'] },
  ]);
});

test('istanbul caminho Windows', () => {
  const doc = { 'C:\\proj\\web\\src\\a.ts': { s: { 0: 1 } } };
  assert.deepEqual(parseIstanbul(JSON.stringify(doc), { root: 'C:\\proj' }), [{ file: 'web/src/a.ts', methods: [] }]);
});

test('istanbul json inválido', () => {
  for (const bad of ['{', '', '[]', '1', 'null']) {
    assert.throws(() => parseIstanbul(bad, { root: '/work' }), /Istanbul/, bad);
  }
});

test('relativeTo mantém caminho já relativo', () => {
  assert.equal(relativeTo('src\\A.cs', '/work'), 'src/A.cs');
  assert.equal(relativeTo('./src/A.cs', '/work'), 'src/A.cs');
});
