import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodeVerifier, { localBin } from './node.mjs';
import { runCommand } from './run.mjs';

const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/verify/node');

// Copia a fixture para um diretório temporário trocando `x.tpl` por `x`.
function copyFixture(src = FIXTURE) {
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vn-'));
  const walk = (from, to) => {
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      const a = path.join(from, e.name);
      const b = path.join(to, e.name.replace(/\.tpl$/, ''));
      if (e.isDirectory()) { fs.mkdirSync(b, { recursive: true }); walk(a, b); } else fs.copyFileSync(a, b);
    }
  };
  walk(src, dst);
  return dst;
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj));
}

const input = (tmp, files) => ({ projectDir: tmp, files, root: tmp, artifactsDir: path.join(tmp, 'art') });

test('detect acha package.json mais próximo', () => {
  const tmp = copyFixture();
  assert.equal(nodeVerifier.detect(path.join(tmp, 'src', 'sum.mjs'), { root: tmp }), tmp);
});

test('detect fora de projeto → null', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-vn-'));
  fs.mkdirSync(path.join(tmp, 'a'));
  fs.writeFileSync(path.join(tmp, 'a', 'x.mjs'), '');
  assert.equal(nodeVerifier.detect(path.join(tmp, 'a', 'x.mjs'), { root: tmp }), null);
});

test('extensões do verificador', () => {
  assert.equal(nodeVerifier.id, 'node');
  assert.deepEqual(nodeVerifier.extensions, ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts']);
});

test('tests usa node --test', () => {
  const tmp = copyFixture();
  const cmds = nodeVerifier.tests(input(tmp, [path.join(tmp, 'src', 'sum.mjs')]));
  assert.equal(cmds.length, 1);
  assert.deepEqual(cmds[0].argv, [process.execPath, '--test', '--test-reporter=spec']);
  assert.equal(cmds[0].cwd, tmp);
});

test('tests prefere vitest local', () => {
  const tmp = copyFixture();
  writeJson(path.join(tmp, 'node_modules/vitest/package.json'), { name: 'vitest', bin: { vitest: 'vitest.mjs' } });
  fs.writeFileSync(path.join(tmp, 'node_modules/vitest/vitest.mjs'), '');
  const file = path.join(tmp, 'src', 'sum.mjs');
  const cmds = nodeVerifier.tests(input(tmp, [file]));
  assert.equal(cmds.length, 1);
  assert.deepEqual(cmds[0].argv, [process.execPath, path.join(tmp, 'node_modules/vitest/vitest.mjs'), 'related', file, '--run']);
});

test('tests usa jest', () => {
  const tmp = copyFixture();
  writeJson(path.join(tmp, 'node_modules/jest/package.json'), { name: 'jest', bin: 'bin/jest.js' });
  const file = path.join(tmp, 'src', 'sum.mjs');
  const cmds = nodeVerifier.tests(input(tmp, [file]));
  assert.equal(cmds.length, 1);
  assert.ok(cmds[0].argv.includes('--findRelatedTests'));
  assert.equal(cmds[0].argv[1], path.join(tmp, 'node_modules/jest/bin/jest.js'));
});

test('typecheck JS = node --check', () => {
  const tmp = copyFixture();
  const file = path.join(tmp, 'src', 'sum.mjs');
  const cmds = nodeVerifier.typecheck(input(tmp, [file]));
  assert.equal(cmds.length, 1);
  assert.deepEqual(cmds[0].argv, [process.execPath, '--check', file]);
});

test('typecheck TS = tsc', () => {
  const tmp = copyFixture();
  fs.writeFileSync(path.join(tmp, 'tsconfig.json'), '{}');
  writeJson(path.join(tmp, 'node_modules/typescript/package.json'), { name: 'typescript', bin: { tsc: 'bin/tsc' } });
  fs.writeFileSync(path.join(tmp, 'src', 'a.ts'), 'export const a = 1;\n');
  const cmds = nodeVerifier.typecheck(input(tmp, [path.join(tmp, 'src', 'a.ts'), path.join(tmp, 'src', 'sum.mjs')]));
  assert.equal(cmds.length, 1);
  assert.deepEqual(cmds[0].argv, [process.execPath, path.join(tmp, 'node_modules/typescript/bin/tsc'), '--noEmit', '-p', path.join(tmp, 'tsconfig.json')]);
});

test('sem runner → []', () => {
  const tmp = copyFixture();
  writeJson(path.join(tmp, 'package.json'), { name: 'acme-calc', type: 'module' });
  assert.deepEqual(nodeVerifier.tests(input(tmp, [path.join(tmp, 'src', 'sum.mjs')])), []);
});

test('localBin', () => {
  const tmp = copyFixture();
  writeJson(path.join(tmp, 'node_modules/vitest/package.json'), { name: 'vitest', bin: { vitest: 'vitest.mjs' } });
  fs.writeFileSync(path.join(tmp, 'node_modules/vitest/vitest.mjs'), '');
  writeJson(path.join(tmp, 'node_modules/jest/package.json'), { name: 'jest', bin: 'bin/jest.js' });
  assert.equal(localBin(tmp, 'vitest'), path.join(tmp, 'node_modules/vitest/vitest.mjs'));
  assert.equal(localBin(tmp, 'jest'), path.join(tmp, 'node_modules/jest/bin/jest.js'));
  assert.equal(localBin(tmp, 'acme-nao-existe'), null);
});

test('failures extrai nome do teste (node --test real)', async () => {
  const tmp = copyFixture();
  const file = path.join(tmp, 'src', 'sum.mjs');
  fs.writeFileSync(file, 'export const sum = (a, b) => a - b;\n');
  const [cmd] = nodeVerifier.tests(input(tmp, [file]));
  const r = await runCommand(cmd, { timeoutMs: 60000 });
  assert.notEqual(r.code, 0);
  const lines = nodeVerifier.failures(cmd, r);
  assert.ok(lines.some((l) => l.includes('soma 2+2')), lines.join('\n'));
  assert.ok(!lines.some((l) => /^\s+at /.test(l)), lines.join('\n'));
  assert.ok(lines.length <= 15, `${lines.length} linhas:\n${lines.join('\n')}`);
});

test('failures de --check pega SyntaxError', async () => {
  const tmp = copyFixture();
  const file = path.join(tmp, 'src', 'sum.mjs');
  fs.writeFileSync(file, 'export const sum = (a, b) => a + ;\n');
  const [cmd] = nodeVerifier.typecheck(input(tmp, [file]));
  const r = await runCommand(cmd, { timeoutMs: 60000 });
  assert.notEqual(r.code, 0);
  const lines = nodeVerifier.failures(cmd, r);
  assert.ok(lines.some((l) => l.includes('SyntaxError')), lines.join('\n'));
});

test('failures de tsc pega error TS', () => {
  const cmd = { stack: 'node', kind: 'typecheck', argv: [process.execPath, '/acme/node_modules/typescript/bin/tsc', '--noEmit', '-p', '/acme/tsconfig.json'], label: 'tsc --noEmit' };
  const stdout = 'src/a.ts(1,7): error TS2322: Type \'string\' is not assignable to type \'number\'.\nFound 1 error.\n';
  assert.deepEqual(nodeVerifier.failures(cmd, { stdout, stderr: '', code: 2 }), ['src/a.ts(1,7): error TS2322: Type \'string\' is not assignable to type \'number\'.']);
});
