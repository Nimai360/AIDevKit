import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildTestmap } from '../../src/testmap/build.mjs';
import { defaultRun } from '../../src/testmap/stacks/common.mjs';
import { selectTests } from '../../../plugins/aidevkit-core/hooks/lib/test-selection.mjs';
import { testArgv } from '../../../plugins/aidevkit-core/hooks/lib/verifiers/dotnet.mjs';
import { localBin } from '../../../plugins/aidevkit-core/hooks/lib/verifiers/node.mjs';
import { DOTNET, TS, fakeRunner, makeRoot, readJson } from '../fixtures/testmap/helpers.mjs';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const REAL = process.env.AIDEVKIT_TOOLCHAIN_TESTS === '1';
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-recall-'));

// Pares (arquivo de código → ids de teste) da verdade-terreno das duas fixtures.
function truthPairs() {
  const dotnet = Object.entries(readJson(path.join(DOTNET, 'truth.json')))
    .map(([file, classes]) => [file, classes.map((c) => `dotnet:${c}`)]);
  const ts = Object.entries(readJson(path.join(TS, 'truth.json')))
    .map(([file, tests]) => [file, tests.map((t) => `ts:${t}`)]);
  return [...dotnet, ...ts];
}

function assertRecall(root, testmap) {
  for (const [file, want] of truthPairs()) {
    const got = selectTests({ root, changedFiles: [file], testmap, now: NOW }).tests.map((t) => t.id);
    const lost = want.filter((id) => !got.includes(id));
    assert.deepEqual(lost, [], `${file}: testes perdidos ${lost.join(', ')}`);
  }
}

test('anti-vácuo: a verdade-terreno de cada fixture tem pares não vazios', () => {
  for (const name of ['dotnet', 'ts']) {
    const truth = readJson(path.join(name === 'dotnet' ? DOTNET : TS, 'truth.json'));
    const pairs = Object.values(truth).filter((tests) => tests.length > 0).length;
    assert.ok(pairs > 0, `fixture ${name} sem pares de verdade`);
  }
  assert.equal(truthPairs().filter(([, want]) => want.length > 0).length, 4);
});

test('recall com cobertura gravada', async () => {
  const root = makeRoot();
  const { testmap, warnings } = await buildTestmap({ root, config: {}, run: fakeRunner(root).run, now: NOW });
  assert.deepEqual(warnings, []);
  assert.ok(testmap.tests.every((t) => t.source === 'coverage'));
  assertRecall(root, testmap);
});

test('recall sem ferramenta de cobertura (só heurístico)', async () => {
  const root = makeRoot();
  const fake = fakeRunner(root, { missing: ['dotnet-coverage'] });
  const run = async (argv, options) => (argv.some((a) => a.startsWith('--coverage.reportsDirectory='))
    ? { code: 1, stdout: '', stderr: "Cannot find dependency '@vitest/coverage-v8'", durationMs: 1 }
    : fake.run(argv, options));
  const { testmap, warnings } = await buildTestmap({ root, config: {}, run, now: NOW });
  assert.ok(warnings.length >= 2);
  assert.ok(testmap.tests.every((t) => t.source === 'heuristic'));
  assertRecall(root, testmap);
});

test('recall com heuristicFallback=false e cobertura gravada', async () => {
  const root = makeRoot();
  const { testmap } = await buildTestmap({ root, config: {}, run: fakeRunner(root).run, now: NOW });
  const config = { testmap: { heuristicFallback: false } };
  for (const [file, want] of truthPairs()) {
    const got = selectTests({ root, changedFiles: [file], testmap, config, now: NOW }).tests.map((t) => t.id);
    assert.deepEqual(want.filter((id) => !got.includes(id)), [], file);
  }
});

// --- mutação com a toolchain real ---
const hasTool = (cmd, args) => {
  try { return spawnSync(cmd, args, { stdio: 'ignore', timeout: 30000 }).status === 0; } catch { return false; }
};

// Troca o corpo do 1º método por um `throw`: expressão (`=> x;`) ou bloco (`{ ... }`).
function mutateCsharp(text) {
  const head = /\b(?:public|internal)\s+[\w<>[\]?]+\s+\w+\s*\([^)]*\)\s*(=>[^;]*;|\{)/.exec(text);
  if (!head) return null;
  const throwing = 'throw new System.Exception("mut");';
  const body = head[1].startsWith('=>') ? `=> ${throwing}` : `{ ${throwing}`;
  return text.slice(0, head.index) + head[0].replace(head[1], body) + text.slice(head.index + head[0].length);
}

function mutateTypescript(text) {
  const arrow = /=>\s*[^;]+;/.exec(text);
  if (!arrow) return null;
  return text.replace(arrow[0], "=> { throw new Error('mut'); };");
}

// Classes com teste falho, lidas do .trx (independe do idioma do console).
function failedClasses(trx) {
  const classOf = new Map();
  for (const m of trx.matchAll(/<UnitTest\b[^>]*\bid="([^"]+)"[\s\S]*?<TestMethod\b[^>]*className="([^"]+)"/g)) {
    classOf.set(m[1], m[2]);
  }
  const failed = new Set();
  for (const m of trx.matchAll(/<UnitTestResult\b[^>]*\btestId="([^"]+)"[^>]*\boutcome="Failed"/g)) {
    if (classOf.has(m[1])) failed.add(`dotnet:${classOf.get(m[1])}`);
  }
  return failed;
}

test('recall por mutação .NET', { timeout: 900000 }, async (t) => {
  if (!REAL) return t.skip('defina AIDEVKIT_TOOLCHAIN_TESTS=1');
  if (!hasTool('dotnet', ['--version'])) return t.skip('dotnet ausente');
  const root = makeRoot({ ts: false });
  const run = defaultRun();
  const { testmap, warnings } = await buildTestmap({ root, config: {}, run, now: NOW });
  const artifacts = path.join(tmpDir(), 'art');
  const manifest = path.join(root, 'tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj');
  let mutated = 0;
  let failingRuns = 0;
  for (const file of Object.keys(readJson(path.join(DOTNET, 'truth.json')))) {
    const abs = path.join(root, file);
    const original = fs.readFileSync(abs, 'utf8');
    const changed = mutateCsharp(original);
    assert.ok(changed, `sem método para mutar em ${file}`);
    fs.writeFileSync(abs, changed);
    try {
      const results = tmpDir();
      const trxArgs = ['--logger', 'trx;LogFileName=out.trx', '--results-directory', results];
      const argv = [...testArgv(manifest, artifacts), ...trxArgs];
      const r = await run(argv, { timeoutMs: 600000 });
      const trxFile = path.join(results, 'out.trx');
      const trx = fs.existsSync(trxFile) ? fs.readFileSync(trxFile, 'utf8') : '';
      const failed = failedClasses(trx);
      if (failed.size > 0) failingRuns += 1;
      else assert.equal(r.code, 0, `${file}: dotnet test falhou sem registrar testes falhos\n${r.stdout}`);
      const got = selectTests({ root, changedFiles: [file], testmap, now: NOW }).tests.map((x) => x.id);
      assert.deepEqual([...failed].filter((id) => !got.includes(id)), [], `${file}: teste quebrado fora da seleção`);
      mutated += 1;
    } finally {
      fs.writeFileSync(abs, original);
    }
  }
  assert.equal(mutated, 3);
  assert.ok(failingRuns >= 2, `só ${failingRuns} mutações quebraram testes (${warnings.join('|')})`);
});

function failedFiles(json, root) {
  const out = new Set();
  for (const r of JSON.parse(json).testResults ?? []) {
    if (r.status === 'failed') out.add(`ts:${path.relative(root, r.name).replace(/\\/g, '/')}`);
  }
  return out;
}

test('recall por mutação TS', { timeout: 900000 }, async (t) => {
  if (!REAL) return t.skip('defina AIDEVKIT_TOOLCHAIN_TESTS=1');
  if (!hasTool('node', ['--version'])) return t.skip('node ausente');
  const root = makeRoot({ dotnet: false, vitest: false });
  const web = path.join(root, 'web');
  const run = defaultRun();
  const install = await run(
    ['npm', 'install', '--no-audit', '--no-fund', '--legacy-peer-deps', '--prefix', web],
    { timeoutMs: 300000 },
  );
  if (install.code !== 0) return t.skip(`npm install falhou (sem rede?): ${install.stderr.slice(0, 120)}`);
  const { testmap } = await buildTestmap({ root, config: {}, run, now: NOW });
  const bin = localBin(web, 'vitest');
  let failingRuns = 0;
  for (const file of Object.keys(readJson(path.join(TS, 'truth.json')))) {
    const abs = path.join(root, file);
    const original = fs.readFileSync(abs, 'utf8');
    const changed = mutateTypescript(original);
    assert.ok(changed, `sem arrow function para mutar em ${file}`);
    fs.writeFileSync(abs, changed);
    try {
      const out = path.join(tmpDir(), 'result.json');
      const argv = [process.execPath, bin, 'run', '--root', web, '--reporter=json', `--outputFile=${out}`];
      await run(argv, { timeoutMs: 300000 });
      const failed = failedFiles(fs.readFileSync(out, 'utf8'), root);
      if (failed.size > 0) failingRuns += 1;
      const got = selectTests({ root, changedFiles: [file], testmap, now: NOW }).tests.map((x) => x.id);
      assert.deepEqual([...failed].filter((id) => !got.includes(id)), [], `${file}: teste quebrado fora da seleção`);
    } finally {
      fs.writeFileSync(abs, original);
    }
  }
  assert.ok(failingRuns >= 2, `só ${failingRuns} mutações quebraram testes`);
});
