import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotnet, { testArgv } from './dotnet.mjs';

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/verify');

// Copia a fixture .NET para um diretório temporário (`x.tpl` → `x`, `{{TFM}}` → net10.0; não compila aqui).
function copyFixture() {
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vd-'));
  const walk = (from, to) => {
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      const a = path.join(from, e.name);
      const b = path.join(to, e.name.replace(/\.tpl$/, ''));
      if (e.isDirectory()) { fs.mkdirSync(b, { recursive: true }); walk(a, b); } else fs.writeFileSync(b, fs.readFileSync(a, 'utf8').replaceAll('{{TFM}}', 'net10.0'));
    }
  };
  walk(path.join(FIXTURES, 'dotnet'), dst);
  return dst;
}

const LIB = (tmp) => path.join(tmp, 'src', 'Acme.Calc');
const TESTS = (tmp) => path.join(tmp, 'tests', 'Acme.Calc.Tests');
const input = (tmp, projectDir, files) => ({ projectDir, files, root: tmp, artifactsDir: 'A' });

test('extensões do verificador', () => {
  assert.equal(dotnet.id, 'dotnet');
  assert.deepEqual(dotnet.extensions, ['.cs', '.csproj', '.razor', '.cshtml']);
});

test('detect acha csproj', () => {
  const tmp = copyFixture();
  assert.equal(dotnet.detect(path.join(LIB(tmp), 'Calc.cs'), { root: tmp }), LIB(tmp));
  assert.equal(dotnet.detect(path.join(LIB(tmp), 'Acme.Calc.csproj'), { root: tmp }), LIB(tmp));
});

test('detect sem csproj → null', () => {
  const tmp = copyFixture();
  fs.writeFileSync(path.join(tmp, 'solto.cs'), '');
  assert.equal(dotnet.detect(path.join(tmp, 'solto.cs'), { root: tmp }), null);
});

test('typecheck argv', () => {
  const tmp = copyFixture();
  const cmds = dotnet.typecheck(input(tmp, LIB(tmp), [path.join(LIB(tmp), 'Calc.cs')]));
  assert.equal(cmds.length, 1);
  assert.deepEqual(cmds[0].argv, ['dotnet', 'build', path.join(LIB(tmp), 'Acme.Calc.csproj'), '-nologo', '-v', 'q', '-clp:ErrorsOnly', '--artifacts-path', 'A']);
});

test('tests acha projeto de teste que referencia', () => {
  const tmp = copyFixture();
  const cmds = dotnet.tests(input(tmp, LIB(tmp), [path.join(LIB(tmp), 'Calc.cs')]));
  assert.equal(cmds.length, 1);
  assert.equal(cmds[0].argv[2], path.join(TESTS(tmp), 'Acme.Calc.Tests.csproj'));
  const i = cmds[0].argv.indexOf('--logger');
  assert.ok(i > 0);
  assert.equal(cmds[0].argv[i + 1], 'console;verbosity=minimal');
});

test('csproj de teste testa a si mesmo', () => {
  const tmp = copyFixture();
  const cmds = dotnet.tests(input(tmp, TESTS(tmp), [path.join(TESTS(tmp), 'CalcTests.cs')]));
  assert.equal(cmds.length, 1);
  assert.equal(cmds[0].argv[2], path.join(TESTS(tmp), 'Acme.Calc.Tests.csproj'));
});

test('testArgv', () => {
  const tmp = copyFixture();
  const t = path.join(tmp, 't.csproj');
  const argv = testArgv(t, 'A');
  assert.deepEqual(argv, ['dotnet', 'test', t, '-nologo', '--artifacts-path', 'A', '--logger', 'console;verbosity=minimal']);
  const [cmd] = dotnet.tests(input(tmp, LIB(tmp), [path.join(LIB(tmp), 'Calc.cs')]));
  const base = testArgv(path.join(TESTS(tmp), 'Acme.Calc.Tests.csproj'), 'A');
  assert.deepEqual(cmd.argv.slice(0, base.length), base);
});

test('ignora bin/obj', () => {
  const tmp = copyFixture();
  const bin = path.join(TESTS(tmp), 'bin');
  fs.mkdirSync(bin);
  const csproj = fs.readFileSync(path.join(TESTS(tmp), 'Acme.Calc.Tests.csproj'), 'utf8')
    .replace('..\\..\\src', '..\\..\\..\\src');
  fs.writeFileSync(path.join(bin, 'x.csproj'), csproj);
  fs.mkdirSync(path.join(TESTS(tmp), 'obj'));
  fs.writeFileSync(path.join(TESTS(tmp), 'obj', 'y.csproj'), csproj);
  const cmds = dotnet.tests(input(tmp, LIB(tmp), [path.join(LIB(tmp), 'Calc.cs')]));
  assert.equal(cmds.length, 1);
});

test('failures da saída gravada', () => {
  const stdout = fs.readFileSync(path.join(FIXTURES, 'dotnet-test-failed.txt'), 'utf8');
  const cmd = { stack: 'dotnet', kind: 'tests', argv: testArgv('<root>/t.csproj', 'A') };
  const lines = dotnet.failures(cmd, { stdout, stderr: '', code: 1 });
  assert.ok(lines.some((l) => l.includes('Add_TwoAndTwo_ReturnsFour')), lines.join('\n'));
  assert.ok(lines.length <= 15, lines.join('\n'));
  assert.ok(!lines.some((l) => /^\s+at /.test(l)), lines.join('\n'));
});

test('failures com saída em inglês (Failed <nome>)', () => {
  const stdout = '  Failed Acme.Calc.Tests.CalcTests.Add_TwoAndTwo_ReturnsFour [9 ms]\n  Error Message:\n   Assert.Equal() Failure\nExpected: 4\nActual:   0\n';
  const lines = dotnet.failures({ argv: ['dotnet', 'test'] }, { stdout, stderr: '', code: 1 });
  assert.deepEqual(lines, ['  Failed Acme.Calc.Tests.CalcTests.Add_TwoAndTwo_ReturnsFour [9 ms]', '  Error Message:', '   Assert.Equal() Failure', 'Expected: 4']);
});

test('failures de build', () => {
  const line = '<root>\\src\\Acme.Calc\\Calc.cs(5,49): error CS1002: ; expected [<root>\\src\\Acme.Calc\\Acme.Calc.csproj]';
  const lines = dotnet.failures({ argv: ['dotnet', 'build'] }, { stdout: `${line}\n\nBuild FAILED.\n${line}\n`, stderr: '', code: 1 });
  assert.deepEqual(lines, [line]);
});
