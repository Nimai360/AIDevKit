import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DOTNET, TS, readJson } from '../fixtures/testmap/helpers.mjs';

const TESTS_DIR = path.join(DOTNET, 'tests', 'Acme.Calc.Tests');
const read = (file) => fs.readFileSync(file, 'utf8');

test('fixture dotnet consistente', () => {
  const truth = readJson(path.join(DOTNET, 'truth.json'));
  const csFiles = fs.readdirSync(TESTS_DIR).filter((f) => f.endsWith('.cs'));
  const testSources = csFiles.map((f) => read(path.join(TESTS_DIR, f)));
  assert.ok(Object.keys(truth).length > 0);
  for (const [source, classes] of Object.entries(truth)) {
    assert.ok(fs.existsSync(path.join(DOTNET, source)), `fonte ausente: ${source}`);
    for (const fqn of classes) {
      const name = fqn.split('.').pop();
      const file = path.join(TESTS_DIR, `${name}.cs`);
      assert.ok(fs.existsSync(file), `teste ausente: ${name}.cs`);
      assert.match(read(file), new RegExp(`class ${name}(?![A-Za-z0-9_])`), `${name}.cs não declara class ${name}`);
    }
  }
  assert.equal(testSources.some((text) => /\bUnused\b/.test(text)), false, 'Unused citado por um teste');
});

test('fixture ts consistente', () => {
  const truth = readJson(path.join(TS, 'truth.json'));
  const testsDir = path.join(TS, 'web', 'test');
  const testSources = fs.readdirSync(testsDir).map((f) => read(path.join(testsDir, f)));
  for (const [source, tests] of Object.entries(truth)) {
    assert.ok(fs.existsSync(path.join(TS, source)), `fonte ausente: ${source}`);
    for (const file of tests) assert.ok(fs.existsSync(path.join(TS, file)), `teste ausente: ${file}`);
  }
  assert.equal(testSources.some((text) => /\bunused\b/.test(text)), false, 'unused.ts importado por um teste');
});

test('coverage gravada cobre a verdade', () => {
  const dotnet = readJson(path.join(DOTNET, 'truth.json'));
  const ts = readJson(path.join(TS, 'truth.json'));
  let pairs = 0;
  for (const [source, classes] of Object.entries(dotnet)) {
    for (const fqn of classes) {
      const xml = read(path.join(DOTNET, 'coverage', `${fqn.split('.').pop()}.cobertura.xml`));
      const names = [...xml.matchAll(/filename="([^"]+)"/g)].map((m) => m[1]);
      assert.ok(names.some((n) => n.endsWith(source)), `${fqn} não cobre ${source}`);
      pairs += 1;
    }
  }
  for (const [source, tests] of Object.entries(ts)) {
    for (const file of tests) {
      const json = readJson(path.join(TS, 'coverage', `${path.basename(file, '.ts')}.json`));
      assert.ok(Object.keys(json).some((k) => k.endsWith(source)), `${file} não cobre ${source}`);
      pairs += 1;
    }
  }
  assert.equal(pairs, 7);
});
