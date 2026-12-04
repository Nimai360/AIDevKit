import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { collect, detect, discoverTests, testClassesIn, toolVersions } from '../../src/testmap/stacks/dotnet.mjs';
import { defaultRun } from '../../src/testmap/stacks/common.mjs';
import { DOTNET, fakeRunner, makeRoot, readJson } from '../fixtures/testmap/helpers.mjs';

const CLASSES = ['CalcTests', 'FormatterTests', 'PipelineTests', 'SlowTests'];
const FQN = (cls) => `Acme.Calc.Tests.${cls}`;

function setup(runnerOptions) {
  const root = makeRoot({ ts: false });
  const [project] = detect(root);
  const tests = discoverTests(project, root);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-dotnet-'));
  return { root, project, tests, tmp, ...fakeRunner(root, runnerOptions) };
}

const collectWith = (env, extra = {}) => collect({
  project: env.project, tests: env.tests, root: env.root, config: {}, run: env.run, tmp: env.tmp, ...extra,
});

test('detect acha projeto de teste', () => {
  const root = makeRoot({ ts: false });
  const projects = detect(root);
  assert.equal(projects.length, 1);
  const [p] = projects;
  assert.deepEqual(p.references, ['src/Acme.Calc/Acme.Calc.csproj']);
  assert.deepEqual(p.sourceRoots, ['src/Acme.Calc']);
  assert.equal(p.id, 'dotnet:tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj');
  assert.equal(p.stack, 'dotnet');
  assert.equal(p.root, 'tests/Acme.Calc.Tests');
  assert.equal(p.manifest, 'tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj');
});

test('detect: referência transitiva entra e projeto sem Test.Sdk não é projeto de teste', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-dotnet-'));
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  write('lib/A/A.csproj', '<Project><ItemGroup><ProjectReference Include="..\\B\\B.csproj" /></ItemGroup></Project>');
  write('lib/B/B.csproj', '<Project />');
  write('t/T.Tests/T.Tests.csproj',
    '<Project><ItemGroup><PackageReference Include="Microsoft.NET.Test.Sdk" Version="1" />'
    + '<ProjectReference Include="../../lib/A/A.csproj" /></ItemGroup></Project>');
  const [p] = detect(root);
  assert.deepEqual(p.references, ['lib/A/A.csproj', 'lib/B/B.csproj']);
  assert.deepEqual(p.sourceRoots, ['lib/A', 'lib/B']);
  assert.equal(detect(root).length, 1);
  assert.deepEqual(detect(fs.mkdtempSync(path.join(os.tmpdir(), 'dk-dotnet-'))), []);
});

test('discoverTests', () => {
  const { tests } = setup();
  assert.deepEqual(tests.map((t) => t.className), CLASSES);
  for (const t of tests) {
    assert.equal(t.id, `dotnet:${FQN(t.className)}`);
    assert.equal(t.filter, `FullyQualifiedName~${FQN(t.className)}`);
    assert.equal(t.file, `tests/Acme.Calc.Tests/${t.className}.cs`);
    assert.deepEqual(t.files, [t.file]);
  }
});

test('testClassesIn: aninhada, parcial, sem atributo, comentário e string', () => {
  const text = [
    'namespace Acme.A;',
    'public class Helper { public void Nada() { var s = "[Fact] {"; } }',
    '// public class Fantasma { [Fact] void X() {} }',
    'public class Outer',
    '{',
    '    public class Inner { [Xunit.Theory] public void T() { } }',
    '    public void Fora() { }',
    '}',
    'public partial class Dividida { [Fact] public void A() { } }',
  ].join('\n');
  assert.deepEqual(testClassesIn(text).map((c) => c.fqn), ['Acme.A.Outer', 'Acme.A.Dividida']);
});

test('discoverTests: classe parcial em dois arquivos vira uma entrada com files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-dotnet-'));
  const dir = path.join(root, 't');
  fs.mkdirSync(dir);
  const csproj = '<Project><PackageReference Include="Microsoft.NET.Test.Sdk" /></Project>';
  fs.writeFileSync(path.join(dir, 'T.csproj'), csproj);
  fs.writeFileSync(path.join(dir, 'A.cs'), 'namespace N; public partial class PT { [Fact] public void A() {} }');
  fs.writeFileSync(path.join(dir, 'B.cs'), 'namespace N; public partial class PT { [Fact] public void B() {} }');
  const [project] = detect(root);
  const tests = discoverTests(project, root);
  assert.equal(tests.length, 1);
  assert.deepEqual(tests[0].files, ['t/A.cs', 't/B.cs']);
  assert.equal(tests[0].file, 't/A.cs');
});

test('collect com runner falso', async () => {
  const env = setup({ durationMs: 321 });
  const result = await collectWith(env);
  const calls = env.calls.map((c) => c.argv);
  assert.equal(calls.length, 5);
  assert.equal(calls[0][0], 'dotnet');
  assert.equal(calls[0][1], 'build');
  const collects = calls.slice(1);
  for (const argv of collects) {
    assert.equal(argv[0], 'dotnet-coverage');
    assert.deepEqual(argv.slice(1, 4), ['collect', '-f', 'cobertura']);
    assert.match(argv.at(-1), /^dotnet test .*--no-build .*--filter FullyQualifiedName~Acme\.Calc\.Tests\./);
  }
  const files = (id) => result.get(`dotnet:${FQN(id)}`).covers.map((c) => c.file);
  assert.deepEqual(files('PipelineTests'), ['src/Acme.Calc/Calc.cs', 'src/Acme.Calc/Formatter.cs']);
  assert.deepEqual(files('CalcTests'), ['src/Acme.Calc/Calc.cs']);
  assert.deepEqual(files('SlowTests'), []);
  assert.deepEqual(result.get(`dotnet:${FQN('CalcTests')}`).covers[0].methods, ['Add']);
  for (const r of result.values()) assert.deepEqual([r.ok, r.durationMs], [true, 321]);
});

test('collect satisfaz o recall da verdade da fixture', async () => {
  const env = setup();
  const result = await collectWith(env);
  const truth = readJson(path.join(DOTNET, 'truth.json'));
  for (const [source, classes] of Object.entries(truth)) {
    for (const fqn of classes) {
      assert.ok(result.get(`dotnet:${fqn}`).covers.some((c) => c.file === source), `${fqn} não cobre ${source}`);
    }
  }
});

test('falha de uma coleta', async () => {
  const env = setup({ failing: ['SlowTests'] });
  const result = await collectWith(env);
  const slow = result.get(`dotnet:${FQN('SlowTests')}`);
  assert.equal(slow.ok, false);
  assert.match(slow.warning, /SlowTests.*falharam/);
  for (const cls of ['CalcTests', 'FormatterTests', 'PipelineTests']) {
    assert.equal(result.get(`dotnet:${FQN(cls)}`).ok, true, cls);
  }
});

test('ferramenta ausente', async () => {
  const env = setup({ missing: ['dotnet-coverage'] });
  const result = await collectWith(env);
  assert.equal(result.size, 4);
  for (const r of result.values()) {
    assert.equal(r.ok, false);
    assert.match(r.warning, /dotnet-coverage/);
    assert.ok(r.warning.includes('dotnet tool install -g dotnet-coverage --version 18.12.0'));
  }
  assert.equal(env.calls.filter((c) => c.argv[0] === 'dotnet-coverage').length, 1);
});

test('ferramenta ausente via notFound do runner padrão', async () => {
  const env = setup();
  const run = async (argv) => (argv[0] === 'dotnet-coverage' ? { notFound: true } : { code: 0, durationMs: 1 });
  const result = await collectWith(env, { run });
  assert.ok([...result.values()].every((r) => !r.ok && /dotnet-coverage/.test(r.warning)));
});

test('dotnet ausente', async () => {
  const env = setup({ missing: ['dotnet'] });
  const result = await collectWith(env);
  assert.ok([...result.values()].every((r) => !r.ok && /dotnet não encontrado/.test(r.warning)));
});

test('build falho → todas as entradas falham sem lançar', async () => {
  const env = setup();
  const run = async (argv) => (argv[1] === 'build'
    ? { code: 1, stdout: 'Calc.cs(3,1): error CS1002: ; esperado', stderr: '', durationMs: 5 }
    : { code: 0, durationMs: 1 });
  const result = await collectWith(env, { run });
  assert.ok([...result.values()].every((r) => !r.ok && /build.*falhou.*CS1002/.test(r.warning)));
});

test('cobertura corrompida ou ausente → ok:false com aviso', async () => {
  const env = setup();
  let n = 0;
  const run = async (argv) => {
    if (argv[0] !== 'dotnet-coverage') return { code: 0, durationMs: 1 };
    n += 1;
    if (n === 1) fs.mkdirSync(path.dirname(argv[argv.indexOf('-o') + 1]), { recursive: true });
    if (n === 1) fs.writeFileSync(argv[argv.indexOf('-o') + 1], '<coverage>');
    return { code: 0, durationMs: 1 };
  };
  const result = await collectWith(env, { run });
  const states = [...result.values()];
  assert.ok(states.every((r) => !r.ok));
  assert.match(states[0].warning, /Cobertura/);
  assert.match(states[1].warning, /não gerou/);
});

test('coverageTool da config só aceita nome simples', async () => {
  const env = setup();
  await collectWith(env, { config: { testmap: { dotnet: { coverageTool: 'meu-cov' } } } });
  assert.equal(env.calls[1].argv[0], 'meu-cov');
  const other = setup();
  await collectWith(other, { config: { testmap: { dotnet: { coverageTool: 'x; rm -rf' } } } });
  assert.equal(other.calls[1].argv[0], 'dotnet-coverage');
});

test('toolVersions fixa o dotnet-coverage', () => {
  assert.deepEqual(toolVersions(), { 'dotnet-coverage': '18.12.0' });
});

// --- toolchain real: precisa de rede (restore do xunit) e de dotnet-coverage 18.12.0 ---
function hasTool(cmd, args) {
  try { return spawnSync(cmd, args, { stdio: 'ignore', timeout: 30000 }).status === 0; } catch { return false; }
}
const REAL = process.env.AIDEVKIT_TOOLCHAIN_TESTS === '1';

test('toolchain real: collect cobre a verdade', { timeout: 900000 }, async (t) => {
  if (!REAL) return t.skip('defina AIDEVKIT_TOOLCHAIN_TESTS=1');
  if (!hasTool('dotnet', ['--version'])) return t.skip('dotnet ausente');
  if (!hasTool('dotnet-coverage', ['--version'])) return t.skip('dotnet-coverage ausente');
  const root = makeRoot({ ts: false });
  const [project] = detect(root);
  const tests = discoverTests(project, root);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-dotnet-real-'));
  const result = await collect({ project, tests, root, config: {}, run: defaultRun(), tmp });
  const warnings = [...result.values()].map((r) => r.warning).filter(Boolean);
  assert.ok([...result.values()].every((r) => r.ok), warnings.join(' | '));
  const truth = readJson(path.join(DOTNET, 'truth.json'));
  for (const [source, classes] of Object.entries(truth)) {
    for (const fqn of classes) {
      assert.ok(result.get(`dotnet:${fqn}`).covers.some((c) => c.file === source), `${fqn} não cobre ${source}`);
    }
  }
});
