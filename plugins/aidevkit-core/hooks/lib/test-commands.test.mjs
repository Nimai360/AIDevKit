import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildDotnetTestArgv, buildTsTestArgv, pickTsRunner, toCommand } from './test-commands.mjs';
import { normalizeCommand } from './verifiers/index.mjs';
import { testArgv } from './verifiers/dotnet.mjs';

const PROJ = path.resolve('tests', 'Acme.Calc.Tests', 'Acme.Calc.Tests.csproj');
const ART = path.resolve('art');
const CALC = 'Acme.Calc.Tests.CalcTests';
const PIPE = 'Acme.Calc.Tests.PipelineTests';
const dotnet = (classes, config) => buildDotnetTestArgv({ testProject: PROJ, classes, config, artifactsDir: ART });

// node_modules/<pkg>/package.json com `bin`, como nos testes da Fase 3.
function withPackage(name, bin) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-tc-'));
  const pkg = path.join(dir, 'node_modules', name);
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name, bin: { [name]: bin } }));
  return { dir, bin: path.join(pkg, bin) };
}

test('filtro de 2 classes', () => {
  const argv = dotnet([PIPE, CALC]);
  const at = argv.indexOf('--filter');
  assert.equal(argv[at + 1], `FullyQualifiedName~${CALC}|FullyQualifiedName~${PIPE}`);
  assert.equal(argv.length, at + 2);
});

test('prefixo = testArgv da Fase 3', () => {
  const argv = dotnet([CALC]);
  const base = testArgv(PROJ, ART);
  assert.deepEqual(argv.slice(0, base.length), base);
  for (const flag of ['-nologo', '--artifacts-path', ART, '--logger', 'console;verbosity=minimal']) {
    assert.ok(argv.includes(flag), flag);
  }
});

test('classe repetida entra uma vez', () => {
  const argv = dotnet([CALC, CALC]);
  assert.equal(argv.at(-1), `FullyQualifiedName~${CALC}`);
});

test('51 classes → null; 50 → filtro; limite vem da config', () => {
  const names = (n) => Array.from({ length: n }, (_, i) => `Acme.T.C${i}`);
  assert.equal(dotnet(names(51)), null);
  assert.notEqual(dotnet(names(50)), null);
  assert.equal(dotnet(names(11), { testmap: { dotnet: { maxFilterClasses: 10 } } }), null);
  assert.notEqual(dotnet(names(10), { testmap: { dotnet: { maxFilterClasses: 10 } } }), null);
});

test('filtro > 6000 chars → null', () => {
  const names = Array.from({ length: 50 }, (_, i) => `Acme.${'X'.repeat(130)}${i}`);
  assert.equal(dotnet(names), null);
});

test('nome inválido → null', () => {
  for (const bad of ['X;rm', 'A B', 'A|B', 'A&B', 'A(1)', 'A=B', '', 'A\nB']) {
    assert.equal(dotnet([CALC, bad]), null, JSON.stringify(bad));
  }
  assert.notEqual(dotnet(['Acme.Outer+Inner', 'Acme.Gen`1']), null);
});

test('sem classes → null (projeto inteiro é o lado seguro)', () => {
  assert.equal(dotnet([]), null);
  assert.equal(dotnet(undefined), null);
});

test('ts vitest', () => {
  const { dir, bin } = withPackage('vitest', 'vitest.mjs');
  const argv = buildTsTestArgv({ runner: 'vitest', projectDir: dir, files: ['web/test/math.test.ts'] });
  assert.deepEqual(argv, [process.execPath, bin, 'run', 'web/test/math.test.ts']);
  assert.deepEqual(buildTsTestArgv({ runner: 'vitest', projectDir: dir, files: [] }), [process.execPath, bin, 'run']);
});

test('ts jest', () => {
  const { dir, bin } = withPackage('jest', 'bin/jest.js');
  const argv = buildTsTestArgv({ runner: 'jest', projectDir: dir, files: ['web/test/math.test.ts'] });
  assert.deepEqual(argv, [process.execPath, bin, 'web/test/math.test.ts', '--ci']);
});

test('ts sem o pacote instalado → null', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-tc-'));
  assert.equal(buildTsTestArgv({ runner: 'vitest', projectDir: dir, files: ['a.test.ts'] }), null);
  assert.equal(buildTsTestArgv({ runner: 'jest', projectDir: dir, files: ['a.test.ts'] }), null);
});

test('ts: runner desconhecido ou arquivo que parece opção → null', () => {
  const { dir } = withPackage('vitest', 'vitest.mjs');
  assert.equal(buildTsTestArgv({ runner: 'mocha', projectDir: dir, files: ['a.test.ts'] }), null);
  assert.equal(buildTsTestArgv({ runner: 'vitest', projectDir: dir, files: ['--config=evil.js'] }), null);
  assert.equal(buildTsTestArgv({ runner: 'vitest', projectDir: dir, files: [''] }), null);
});

test('pickTsRunner: auto prefere vitest, depois jest', () => {
  const jestOnly = withPackage('jest', 'jest.js');
  const both = withPackage('jest', 'jest.js');
  fs.mkdirSync(path.join(both.dir, 'node_modules', 'vitest'), { recursive: true });
  fs.writeFileSync(path.join(both.dir, 'node_modules', 'vitest', 'package.json'), '{"bin":"vitest.mjs"}');
  const none = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-tc-'));
  assert.equal(pickTsRunner(both.dir), 'vitest');
  assert.equal(pickTsRunner(jestOnly.dir), 'jest');
  assert.equal(pickTsRunner(none), null);
  assert.equal(pickTsRunner(both.dir, 'jest'), 'jest');
});

test('toCommand é compatível com a Fase 3', () => {
  const input = { stack: 'dotnet', cwd: 'tests/x', argv: dotnet([CALC]), reason: '1 classe', estimatedMs: 840 };
  const dotnetCmd = toCommand(input);
  const tsCmd = toCommand({ stack: 'ts', cwd: 'web', argv: [process.execPath, 'x/vitest.mjs', 'run'], reason: 'r' });
  assert.equal(dotnetCmd.stack, 'dotnet');
  assert.equal(tsCmd.stack, 'node');
  for (const cmd of [dotnetCmd, tsCmd]) {
    assert.equal(cmd.kind, 'tests');
    assert.ok(path.isAbsolute(cmd.cwd));
    assert.deepEqual(normalizeCommand(cmd), cmd);
  }
  assert.equal(dotnetCmd.estimatedMs, 840);
  assert.equal('estimatedMs' in tsCmd, false);
  assert.equal(dotnetCmd.label, 'dotnet test');
  assert.equal(tsCmd.label, 'vitest');
});

test('toCommand recusa stack desconhecida', () => {
  // `java` passou a ser stack conhecida (stacks-selection.test.mjs); a recusa vale para qualquer outra.
  assert.throws(() => toCommand({ stack: 'cobol', cwd: '.', argv: ['x'], reason: 'r' }), /stack/);
});
