import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildTestmap } from '../../src/testmap/build.mjs';
import * as dotnet from '../../src/testmap/stacks/dotnet.mjs';
import * as ts from '../../src/testmap/stacks/ts.mjs';
import { loadTestmap, validateTestmap } from '../../../plugins/deviakit-core/hooks/lib/testmap.mjs';
import { fakeRunner, makeRoot } from '../fixtures/testmap/helpers.mjs';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const FILE = (root) => path.join(root, '.deviakit', 'testmap.json');
const DOTNET_CALLS = (calls) => calls.filter((c) => path.basename(c.argv[0]) === 'dotnet-coverage');
const build = (root, runner, extra = {}) => buildTestmap({ root, config: {}, run: runner.run, now: NOW, ...extra });
const byId = (testmap, id) => testmap.tests.find((t) => t.id === id);

function snapshot(root) {
  const out = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== '.deviakit') walk(full); continue; }
      out[path.relative(root, full)] = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    }
  };
  walk(root);
  return out;
}

test('gera testmap válido', async () => {
  const root = makeRoot();
  const runner = fakeRunner(root);
  const result = await build(root, runner);
  assert.equal(result.written, true);
  assert.deepEqual(validateTestmap(result.testmap), { ok: true, errors: [] });
  assert.deepEqual(loadTestmap({ root }).testmap, result.testmap);
  const tests = result.testmap.tests;
  assert.equal(tests.filter((t) => t.id.startsWith('dotnet:')).length, 4);
  assert.equal(tests.filter((t) => t.id.startsWith('ts:')).length, 4);
  assert.ok(tests.every((t) => t.source === 'coverage'));
  assert.deepEqual(result.stats, { collected: 8, cached: 0, heuristicOnly: 0 });
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.testmap.tools, { 'dotnet-coverage': '18.12.0', vitest: '5.1.1' });
  assert.equal(result.testmap.generatedAt, NOW.toISOString());
  const calc = byId(result.testmap, 'dotnet:Acme.Calc.Tests.PipelineTests');
  assert.deepEqual(calc.covers.map((c) => c.file), ['src/Acme.Calc/Calc.cs', 'src/Acme.Calc/Formatter.cs']);
  assert.equal(calc.durationMs, 100);
  assert.equal('files' in calc, false);
  assert.deepEqual(byId(result.testmap, 'ts:web/test/slow.test.ts').covers, []);
  assert.ok(Object.keys(result.testmap.sources).includes('src/Acme.Calc/Unused.cs'));
  assert.equal(Object.keys(result.testmap.sources).some((f) => f.includes('node_modules')), false);
});

test('idempotente', async () => {
  const root = makeRoot();
  const runner = fakeRunner(root);
  await build(root, runner);
  const before = fs.readFileSync(FILE(root));
  const calls = runner.calls.length;
  const again = await build(root, runner, { now: new Date('2027-01-01T00:00:00.000Z') });
  assert.equal(again.written, false);
  assert.equal(again.stats.collected, 0);
  assert.equal(again.stats.cached, 8);
  assert.equal(runner.calls.length, calls);
  assert.ok(before.equals(fs.readFileSync(FILE(root))));
});

test('invalida só o que mudou', async () => {
  const root = makeRoot();
  const runner = fakeRunner(root);
  await build(root, runner);
  fs.appendFileSync(path.join(root, 'src/Acme.Calc/Formatter.cs'), '// mudou\n');
  const before = runner.calls.length;
  const again = await build(root, runner);
  assert.equal(again.stats.collected, 2);
  assert.equal(again.stats.cached, 6);
  const redone = DOTNET_CALLS(runner.calls.slice(before)).map((c) => c.argv.at(-1));
  assert.equal(redone.length, 2);
  assert.ok(redone.some((a) => a.includes('FormatterTests')) && redone.some((a) => a.includes('PipelineTests')));
  assert.equal(again.written, true);
});

test('teste alterado é recoletado; teste removido some', async () => {
  const root = makeRoot();
  const runner = fakeRunner(root);
  await build(root, runner);
  fs.appendFileSync(path.join(root, 'web/test/math.test.ts'), '// mudou\n');
  fs.rmSync(path.join(root, 'web/test/slow.test.ts'));
  const again = await build(root, runner);
  assert.equal(again.stats.collected, 1);
  assert.equal(again.testmap.tests.some((t) => t.id === 'ts:web/test/slow.test.ts'), false);
  assert.equal(Object.keys(again.testmap.sources).includes('web/test/slow.test.ts'), false);
});

test('versão de ferramenta nova invalida o cache', async () => {
  const root = makeRoot();
  const runner = fakeRunner(root);
  await build(root, runner);
  const pkg = path.join(root, 'web/node_modules/vitest/package.json');
  fs.writeFileSync(pkg, JSON.stringify({ version: '5.2.0', bin: { vitest: 'vitest.mjs' } }));
  const again = await build(root, runner);
  assert.equal(again.stats.collected, 4);
  assert.equal(again.stats.cached, 4);
  assert.equal(again.testmap.tools.vitest, '5.2.0');
});

test('--force recoleta tudo', async () => {
  const root = makeRoot();
  const runner = fakeRunner(root);
  await build(root, runner);
  const again = await build(root, runner, { force: true });
  assert.equal(again.stats.collected, 8);
});

test('sem dotnet-coverage', async () => {
  const root = makeRoot();
  const runner = fakeRunner(root, { missing: ['dotnet-coverage'] });
  const result = await build(root, runner);
  const dotnetTests = result.testmap.tests.filter((t) => t.id.startsWith('dotnet:'));
  assert.equal(dotnetTests.length, 4);
  assert.ok(dotnetTests.every((t) => t.source === 'heuristic'));
  assert.ok(result.warnings.some((w) => w.includes('dotnet-coverage')));
  assert.equal(result.warnings.length, 1);
  const calc = byId(result.testmap, 'dotnet:Acme.Calc.Tests.CalcTests');
  assert.ok(calc.covers.some((c) => c.file === 'src/Acme.Calc/Calc.cs'));
  assert.equal(calc.covers.some((c) => c.file === 'src/Acme.Calc/Formatter.cs'), false);
  const pipeline = byId(result.testmap, 'dotnet:Acme.Calc.Tests.PipelineTests');
  assert.deepEqual(pipeline.covers.map((c) => c.file), ['src/Acme.Calc/Calc.cs', 'src/Acme.Calc/Formatter.cs']);
  assert.deepEqual(byId(result.testmap, 'dotnet:Acme.Calc.Tests.SlowTests').covers, []);
  assert.ok(result.testmap.tests.filter((t) => t.id.startsWith('ts:')).every((t) => t.source === 'coverage'));
  assert.equal(result.stats.heuristicOnly, 4);
});

test('entradas heurísticas são recoletadas no build seguinte (ferramenta instalada depois)', async () => {
  const root = makeRoot();
  await build(root, fakeRunner(root, { missing: ['dotnet-coverage'] }));
  const runner = fakeRunner(root);
  const again = await build(root, runner);
  assert.equal(again.stats.collected, 4);
  assert.ok(again.testmap.tests.every((t) => t.source === 'coverage'));
});

test('heurístico do ts quando o pacote de cobertura falta', async () => {
  const root = makeRoot();
  const fake = fakeRunner(root);
  const run = async (argv, options) => (argv.some((a) => a.startsWith('--coverage.reportsDirectory='))
    ? { code: 1, stdout: '', stderr: "Cannot find dependency '@vitest/coverage-v8'", durationMs: 1 }
    : fake.run(argv, options));
  const result = await buildTestmap({ root, config: {}, run, now: NOW });
  const index = byId(result.testmap, 'ts:web/test/index.test.ts');
  assert.equal(index.source, 'heuristic');
  assert.ok(index.covers.some((c) => c.file === 'web/src/math.ts'));
  assert.ok(index.covers.some((c) => c.file === 'web/src/index.ts'));
  assert.ok(result.warnings.some((w) => w.includes('@vitest/coverage-v8')));
});

test('um módulo de stack que lança não derruba o build', async () => {
  const root = makeRoot();
  const broken = { ...ts, collect: async () => { throw new Error('boom'); } };
  const runner = fakeRunner(root);
  const result = await buildTestmap({ root, config: {}, stacks: [dotnet, broken], run: runner.run, now: NOW });
  assert.ok(result.testmap.tests.filter((t) => t.id.startsWith('dotnet:')).every((t) => t.source === 'coverage'));
  assert.ok(result.testmap.tests.filter((t) => t.id.startsWith('ts:')).every((t) => t.source === 'heuristic'));
  assert.ok(result.warnings.some((w) => w.includes('boom')));
});

test('só um stack: o outro não aparece', async () => {
  const root = makeRoot({ ts: false });
  const runner = fakeRunner(root);
  const result = await build(root, runner);
  assert.equal(result.testmap.projects.length, 1);
  assert.deepEqual(result.testmap.tools, { 'dotnet-coverage': '18.12.0' });
});

test('sem projeto de teste: não escreve e avisa', async () => {
  const root = makeRoot({ dotnet: false, ts: false });
  const runner = fakeRunner(root);
  const result = await build(root, runner);
  assert.equal(result.written, false);
  assert.equal(result.testmap, null);
  assert.match(result.warnings[0], /nenhum projeto de teste/);
  assert.equal(fs.existsSync(FILE(root)), false);
});

test('não toca o projeto', async () => {
  const root = makeRoot();
  const before = snapshot(root);
  const runner = fakeRunner(root);
  await build(root, runner);
  assert.deepEqual(snapshot(root), before);
  assert.ok(fs.existsSync(FILE(root)));
});

test('incremental < 2 s', async () => {
  const root = makeRoot();
  const runner = fakeRunner(root);
  await build(root, runner);
  const started = Date.now();
  await build(root, runner);
  assert.ok(Date.now() - started < 2000, `levou ${Date.now() - started} ms`);
});

test('escrita atômica', async (t) => {
  const root = makeRoot();
  const runner = fakeRunner(root);
  await build(root, runner);
  const before = fs.readFileSync(FILE(root));
  fs.appendFileSync(path.join(root, 'src/Acme.Calc/Calc.cs'), '// mudou\n');
  const rename = t.mock.method(fs, 'renameSync', () => { throw new Error('disco cheio'); });
  await assert.rejects(build(root, runner), /não foi possível gravar testmap\.json.*disco cheio/);
  rename.mock.restore();
  assert.ok(before.equals(fs.readFileSync(FILE(root))));
  assert.deepEqual(fs.readdirSync(path.dirname(FILE(root))).filter((f) => f.endsWith('.tmp')), []);
  assert.deepEqual(loadTestmap({ root }).warnings, []);
});

test('o tmp da coleta é removido', async () => {
  const root = makeRoot();
  const seen = [];
  const onCall = (argv) => { if (argv.includes('-o')) seen.push(argv[argv.indexOf('-o') + 1]); };
  const runner = fakeRunner(root, { onCall });
  await build(root, runner);
  assert.ok(seen.length > 0);
  assert.equal(fs.existsSync(path.dirname(seen[0])), false);
});
