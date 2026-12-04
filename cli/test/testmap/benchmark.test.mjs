import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildTestmap } from '../../src/testmap/build.mjs';
import { defaultRun } from '../../src/testmap/stacks/common.mjs';
import { loadTestmap } from '../../../plugins/aidevkit-core/hooks/lib/testmap.mjs';
import { selectTests } from '../../../plugins/aidevkit-core/hooks/lib/test-selection.mjs';
import { testArgv } from '../../../plugins/aidevkit-core/hooks/lib/verifiers/dotnet.mjs';
import { localBin } from '../../../plugins/aidevkit-core/hooks/lib/verifiers/node.mjs';
import { fakeRunner, makeRoot } from '../fixtures/testmap/helpers.mjs';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const REAL = process.env.AIDEVKIT_TOOLCHAIN_TESTS === '1';
const CALC = 'src/Acme.Calc/Calc.cs';
// Duração simulada de cada classe de teste; SlowTests = 4500 ms (3 fatos de 1500 ms).
const DURATIONS = { CalcTests: 200, FormatterTests: 150, PipelineTests: 300, SlowTests: 4500 };

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

// Runner da coleta que atribui a duração simulada de cada classe (o resto do fake é o de helpers).
function timedCollector(root) {
  const fake = fakeRunner(root);
  return async (argv, options) => {
    const r = await fake.run(argv, options);
    const cls = Object.keys(DURATIONS).find((c) => argv.join(' ').includes(c));
    return cls ? { ...r, durationMs: DURATIONS[cls] } : r;
  };
}

// Executor simulado do H10: custo do comando = soma da duração dos testes que o filtro seleciona.
function simulatedCost(command, testmap) {
  const tests = testmap.tests.filter((t) => t.id.startsWith('dotnet:'));
  const at = command.argv.indexOf('--filter');
  if (at === -1) return tests.reduce((sum, t) => sum + t.durationMs, 0);
  const wanted = new Set(command.argv[at + 1].split('|').map((f) => f.replace('FullyQualifiedName~', '')));
  return tests.filter((t) => wanted.has(t.filter.replace('FullyQualifiedName~', '')))
    .reduce((sum, t) => sum + t.durationMs, 0);
}

test('benchmark simulado determinístico', async (t) => {
  const root = makeRoot({ ts: false });
  const { testmap } = await buildTestmap({ root, config: {}, run: timedCollector(root), now: NOW });
  const ratios = [];
  for (let i = 0; i < 3; i += 1) {
    const selection = selectTests({ root, changedFiles: [CALC], testmap, now: NOW });
    assert.equal(selection.mode, 'testmap');
    const withMap = selection.commands.reduce((sum, c) => sum + simulatedCost(c, testmap), 0);
    const manifest = path.join(root, 'tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj');
    const whole = simulatedCost({ argv: testArgv(manifest, 'art') }, testmap);
    ratios.push(withMap / whole);
  }
  const ratio = median(ratios);
  t.diagnostic(`razão testmap/projeto inteiro (simulada): ${ratio.toFixed(3)}`);
  assert.ok(ratio <= 0.6, `razão ${ratio}`);
  assert.equal(testmap.tests.find((x) => x.id.endsWith('SlowTests')).durationMs, 4500);
});

// Testmap sintético: 2.000 testes em 100 arquivos, cada teste cobrindo 3 de 300 arquivos de código.
function syntheticRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-bench-'));
  const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const sources = {};
  const tests = [];
  fs.mkdirSync(path.join(root, 'src/Big'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tests/Big.Tests'), { recursive: true });
  for (let i = 0; i < 300; i += 1) {
    const rel = `src/Big/Code${i}.cs`;
    fs.writeFileSync(path.join(root, rel), `namespace Big;\npublic class Code${i} { }\n`);
    sources[rel] = { hash: hash(rel) };
  }
  for (let f = 0; f < 100; f += 1) {
    const rel = `tests/Big.Tests/Group${f}Tests.cs`;
    const classes = [];
    for (let c = 0; c < 20; c += 1) {
      const n = f * 20 + c;
      classes.push(`public class Case${n}Tests { [Fact] public void Run() { new Code${n % 300}(); } }`);
      tests.push({
        id: `dotnet:Big.Tests.Case${n}Tests`,
        project: 'dotnet:tests/Big.Tests/Big.Tests.csproj',
        file: rel,
        filter: `FullyQualifiedName~Big.Tests.Case${n}Tests`,
        source: 'coverage',
        durationMs: 10,
        covers: [0, 1, 2].map((k) => ({ file: `src/Big/Code${(n + k) % 300}.cs`, methods: ['Run'] })),
      });
    }
    fs.writeFileSync(path.join(root, rel), `namespace Big.Tests;\n${classes.join('\n')}\n`);
    sources[rel] = { hash: hash(rel) };
  }
  const testmap = {
    version: 1,
    generatedAt: NOW.toISOString(),
    commit: null,
    tools: {},
    projects: [{
      id: 'dotnet:tests/Big.Tests/Big.Tests.csproj',
      stack: 'dotnet',
      root: 'tests/Big.Tests',
      manifest: 'tests/Big.Tests/Big.Tests.csproj',
      references: ['src/Big/Big.csproj'],
      sourceRoots: ['src/Big'],
    }],
    tests,
    sources,
  };
  fs.mkdirSync(path.join(root, '.aidevkit'));
  fs.writeFileSync(path.join(root, '.aidevkit/testmap.json'), JSON.stringify(testmap));
  return root;
}

test('selectTests + loadTestmap ≤ 50 ms com 2.000 testes', { skip: process.env.AIDEVKIT_PERF_TESTS !== '1' && 'benchmark de tempo de parede: rode com AIDEVKIT_PERF_TESTS=1 (instável com a suíte em paralelo)' }, (t) => {
  const root = syntheticRoot();
  const times = [];
  let selected = 0;
  for (let i = 0; i < 7; i += 1) {
    const started = process.hrtime.bigint();
    const { testmap } = loadTestmap({ root });
    const selection = selectTests({ root, changedFiles: ['src/Big/Code7.cs'], testmap, now: NOW });
    times.push(Number(process.hrtime.bigint() - started) / 1e6);
    selected = selection.tests.length;
  }
  t.diagnostic(`loadTestmap + selectTests (2.000 testes): mediana ${median(times).toFixed(1)} ms`);
  assert.ok(selected >= 3, `seleção inesperada: ${selected}`);
  assert.ok(median(times) <= 50, `mediana ${median(times).toFixed(1)} ms`);
});

// --- toolchain real ---
const hasTool = (cmd, args) => {
  try { return spawnSync(cmd, args, { stdio: 'ignore', timeout: 30000 }).status === 0; } catch { return false; }
};

async function timed(run, argv, timeoutMs) {
  const started = Date.now();
  const r = await run(argv, { timeoutMs });
  return { ms: Date.now() - started, code: r.code, stdout: r.stdout, stderr: r.stderr };
}

// Como o H10 executa um Command: argv direto, com cwd = raiz do projeto.
function timedIn(cwd, argv) {
  const started = Date.now();
  const r = spawnSync(argv[0], argv.slice(1), { cwd, encoding: 'utf8', timeout: 300000 });
  return { ms: Date.now() - started, code: r.status, stdout: r.stdout, stderr: r.stderr };
}

test('benchmark real .NET', { timeout: 900000 }, async (t) => {
  if (!REAL) return t.skip('defina AIDEVKIT_TOOLCHAIN_TESTS=1');
  if (!hasTool('dotnet', ['--version'])) return t.skip('dotnet ausente');
  const root = makeRoot({ ts: false });
  const run = defaultRun();
  const { testmap } = await buildTestmap({ root, config: {}, run, now: NOW });
  const artifacts = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dk-bench-')), 'art');
  const manifest = path.join(root, 'tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj');
  const buildArgv = ['dotnet', 'build', manifest, '-nologo', '-v', 'q', '--artifacts-path', artifacts];
  const build = await timed(run, buildArgv, 600000);
  assert.equal(build.code, 0, build.stdout);
  const selection = selectTests({ root, changedFiles: [CALC], testmap, artifactsDir: artifacts, now: NOW });
  assert.equal(selection.commands.length, 1);
  const noBuild = (argv) => [...argv.slice(0, 3), '--no-build', ...argv.slice(3)];
  const picked = noBuild(selection.commands[0].argv);
  const whole = noBuild(testArgv(manifest, artifacts));
  const ratios = [];
  for (let i = 0; i < 3; i += 1) {
    const a = await timed(run, picked, 300000);
    const b = await timed(run, whole, 300000);
    assert.equal(a.code, 0, a.stdout);
    assert.equal(b.code, 0, b.stdout);
    ratios.push(a.ms / b.ms);
  }
  const shown = ratios.map((r) => r.toFixed(2)).join(', ');
  t.diagnostic(`razão real .NET (seleção/projeto inteiro): ${median(ratios).toFixed(3)} [${shown}]`);
  assert.ok(median(ratios) < 1.0, `razão ${median(ratios)}`);
});

test('benchmark real TS', { timeout: 900000 }, async (t) => {
  if (!REAL) return t.skip('defina AIDEVKIT_TOOLCHAIN_TESTS=1');
  const run = defaultRun();
  const root = makeRoot({ dotnet: false, vitest: false });
  const web = path.join(root, 'web');
  const install = await run(
    ['npm', 'install', '--no-audit', '--no-fund', '--legacy-peer-deps', '--prefix', web],
    { timeoutMs: 300000 },
  );
  if (install.code !== 0) return t.skip(`npm install falhou (sem rede?): ${install.stderr.slice(0, 120)}`);
  const { testmap } = await buildTestmap({ root, config: {}, run, now: NOW });
  const selection = selectTests({ root, changedFiles: ['web/src/format.ts'], testmap, now: NOW });
  assert.equal(selection.commands.length, 1);
  const { argv: picked, cwd } = selection.commands[0];
  assert.equal(picked.at(-1), 'test/format.test.ts');
  assert.equal(cwd, web);
  const whole = [process.execPath, localBin(web, 'vitest'), 'run'];
  const ratios = [];
  for (let i = 0; i < 3; i += 1) {
    const a = timedIn(cwd, picked);
    const b = timedIn(cwd, whole);
    assert.equal(a.code, 0, a.stdout + a.stderr);
    assert.equal(b.code, 0, b.stdout + b.stderr);
    ratios.push(a.ms / b.ms);
  }
  const shown = ratios.map((r) => r.toFixed(2)).join(', ');
  t.diagnostic(`razão real TS (seleção/projeto inteiro): ${median(ratios).toFixed(3)} [${shown}]`);
  assert.ok(median(ratios) < 1.0, `razão ${median(ratios)}`);
});
