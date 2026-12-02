import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { selectTests } from './test-selection.mjs';
import { buildDotnetTestArgv } from './test-commands.mjs';
import { testArgv } from './verifiers/dotnet.mjs';
import { artifactsDirFor, fallbackTestCommands, normalizeCommand, resolveGroups } from './verifiers/index.mjs';
import { parseCobertura } from '../../../../cli/src/testmap/cobertura.mjs';
import { parseIstanbul } from '../../../../cli/src/testmap/istanbul.mjs';
import { DOTNET, TS, makeRoot, readJson } from '../../../../cli/test/fixtures/testmap/helpers.mjs';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const DOTNET_PROJECT = {
  id: 'dotnet:tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj',
  stack: 'dotnet',
  root: 'tests/Acme.Calc.Tests',
  manifest: 'tests/Acme.Calc.Tests/Acme.Calc.Tests.csproj',
  references: ['src/Acme.Calc/Acme.Calc.csproj'],
  sourceRoots: ['src/Acme.Calc'],
};
const TS_PROJECT = {
  id: 'ts:web', stack: 'ts', root: 'web', manifest: 'web/package.json', references: [], sourceRoots: ['web/src'],
};
const CALC = 'src/Acme.Calc/Calc.cs';
const FORMATTER = 'src/Acme.Calc/Formatter.cs';
const UNUSED = 'src/Acme.Calc/Unused.cs';

function hashTree(root) {
  const sources = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(full); continue; }
      const rel = path.relative(root, full).replace(/\\/g, '/');
      sources[rel] = { hash: crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex') };
    }
  };
  for (const dir of ['src', 'tests', 'web']) if (fs.existsSync(path.join(root, dir))) walk(path.join(root, dir));
  return sources;
}

// Testmap montado a partir das coberturas gravadas, com os parsers reais (T008).
function fixtureTestmap(root, { ageDays = 1 } = {}) {
  const tests = [];
  for (const cls of ['CalcTests', 'FormatterTests', 'PipelineTests', 'SlowTests']) {
    const xml = fs.readFileSync(path.join(DOTNET, 'coverage', `${cls}.cobertura.xml`), 'utf8');
    tests.push({
      id: `dotnet:Acme.Calc.Tests.${cls}`,
      project: DOTNET_PROJECT.id,
      file: `tests/Acme.Calc.Tests/${cls}.cs`,
      filter: `FullyQualifiedName~Acme.Calc.Tests.${cls}`,
      source: 'coverage',
      durationMs: cls === 'SlowTests' ? 4500 : 200,
      covers: parseCobertura(xml, { root: '/work' }),
    });
  }
  for (const name of ['math', 'format', 'index', 'slow']) {
    const json = fs.readFileSync(path.join(TS, 'coverage', `${name}.test.json`), 'utf8');
    tests.push({
      id: `ts:web/test/${name}.test.ts`,
      project: TS_PROJECT.id,
      file: `web/test/${name}.test.ts`,
      filter: `web/test/${name}.test.ts`,
      source: 'coverage',
      durationMs: 150,
      covers: parseIstanbul(json, { root: '/work' }),
    });
  }
  const generatedAt = new Date(NOW.getTime() - ageDays * 86400000).toISOString();
  return {
    version: 1,
    generatedAt,
    commit: null,
    tools: {},
    projects: [DOTNET_PROJECT, TS_PROJECT],
    tests,
    sources: hashTree(root),
  };
}

function setup(options) {
  const root = makeRoot();
  return { root, testmap: fixtureTestmap(root, options), artifactsDir: path.join(root, '.art') };
}

const select = (env, changedFiles, extra = {}) => selectTests({
  root: env.root, artifactsDir: env.artifactsDir, testmap: env.testmap, changedFiles, now: NOW, ...extra,
});
const ids = (selection) => selection.tests.map((t) => t.id);
const dotnetId = (fqn) => `dotnet:${fqn}`;
const original = (file) => fs.readFileSync(file, 'utf8');
// readText que devolve `text` para o arquivo cujo caminho termina com `suffix`.
const withText = (suffix, text) => (file) => (file.replace(/\\/g, '/').endsWith(suffix) ? text : original(file));

test('código coberto → coverage', () => {
  const env = setup();
  const selection = select(env, [path.join(env.root, CALC)]);
  const truth = readJson(path.join(DOTNET, 'truth.json'))[CALC].map(dotnetId);
  for (const id of truth) assert.ok(ids(selection).includes(id), id);
  assert.equal(ids(selection).some((id) => id.includes('SlowTests')), false);
  assert.equal(selection.mode, 'testmap');
  assert.equal(selection.perFile[CALC], 'coverage');
  assert.deepEqual(selection.tests.map((t) => t.origin), ['coverage', 'coverage']);
  assert.deepEqual(selection.tests[0].via, [CALC]);
});

test('recall total na fixture', () => {
  const env = setup();
  const dotnet = readJson(path.join(DOTNET, 'truth.json'));
  const ts = readJson(path.join(TS, 'truth.json'));
  const expected = [
    ...Object.entries(dotnet).map(([file, classes]) => [file, classes.map(dotnetId)]),
    ...Object.entries(ts).map(([file, files]) => [file, files.map((f) => `ts:${f}`)]),
  ];
  assert.equal(expected.filter(([, want]) => want.length > 0).length, 4);
  for (const [file, want] of expected) {
    const got = ids(select(env, [file]));
    for (const id of want) assert.ok(got.includes(id), `${file}: faltou ${id}`);
  }
});

test('arquivo sem uso → vazio sem projeto inteiro', () => {
  const env = setup();
  for (const file of [UNUSED, 'web/src/unused.ts']) {
    const selection = select(env, [file]);
    assert.equal(selection.mode, 'testmap', file);
    assert.deepEqual(selection.tests, [], file);
    assert.deepEqual(selection.commands, [], file);
    assert.equal(selection.perFile[file], 'none', file);
  }
});

test('código novo sem referência → projeto inteiro (.NET e TS)', () => {
  const env = setup();
  fs.writeFileSync(path.join(env.root, 'src/Acme.Calc/New.cs'), 'namespace Acme.Calc;\npublic class Fresh { }\n');
  fs.writeFileSync(path.join(env.root, 'web/src/fresh.ts'), 'export const fresh = 1;\n');
  const dotnet = select(env, ['src/Acme.Calc/New.cs']);
  assert.equal(dotnet.mode, 'project');
  assert.equal(dotnet.perFile['src/Acme.Calc/New.cs'], 'project');
  assert.equal(dotnet.commands.length, 1);
  const manifest = path.join(env.root, DOTNET_PROJECT.manifest);
  assert.deepEqual(dotnet.commands[0].argv, testArgv(manifest, env.artifactsDir));
  assert.equal(dotnet.commands[0].argv.includes('--filter'), false);
  assert.equal(dotnet.commands[0].cwd, path.join(env.root, DOTNET_PROJECT.root));
  assert.equal(dotnet.tests.length, 4);
  assert.ok(dotnet.tests.every((t) => t.origin === 'project'));
  const ts = select(env, ['web/src/fresh.ts']);
  assert.equal(ts.mode, 'project');
  assert.equal(ts.commands.length, 1);
  assert.equal(ts.commands[0].argv.at(-1), 'run');
  assert.equal(ts.commands[0].stack, 'node');
});

test('código novo com referência → heuristic', () => {
  const env = setup();
  fs.writeFileSync(path.join(env.root, 'src/Acme.Calc/New.cs'), 'namespace Acme.Calc;\npublic class NewThing { }\n');
  const pipeline = original(path.join(env.root, 'tests/Acme.Calc.Tests/PipelineTests.cs'));
  const readText = withText('tests/Acme.Calc.Tests/PipelineTests.cs', `${pipeline}\nvar x = new NewThing();`);
  const selection = select(env, ['src/Acme.Calc/New.cs'], { readText });
  assert.equal(selection.mode, 'heuristic');
  assert.deepEqual(selection.tests, [
    { id: dotnetId('Acme.Calc.Tests.PipelineTests'), origin: 'heuristic', via: ['src/Acme.Calc/New.cs'] },
  ]);
  assert.equal(selection.perFile['src/Acme.Calc/New.cs'], 'heuristic');
});

test('heuristicFallback=false: código novo com referência vira projeto inteiro', () => {
  const env = setup();
  fs.writeFileSync(path.join(env.root, 'src/Acme.Calc/New.cs'), 'namespace Acme.Calc;\npublic class NewThing { }\n');
  const pipeline = original(path.join(env.root, 'tests/Acme.Calc.Tests/PipelineTests.cs'));
  const readText = withText('PipelineTests.cs', `${pipeline}\nvar x = new NewThing();`);
  const config = { testmap: { heuristicFallback: false } };
  const selection = select(env, ['src/Acme.Calc/New.cs'], { readText, config });
  assert.equal(selection.mode, 'project');
  assert.equal(selection.perFile['src/Acme.Calc/New.cs'], 'project');
});

test('teste alterado entra', () => {
  const env = setup();
  const file = 'tests/Acme.Calc.Tests/CalcTests.cs';
  const selection = select(env, [file]);
  assert.deepEqual(selection.tests, [{ id: dotnetId('Acme.Calc.Tests.CalcTests'), origin: 'changed', via: [file] }]);
  assert.equal(selection.perFile[file], 'changed');
  const ts = select(env, ['web/test/math.test.ts']);
  assert.deepEqual(ts.tests.map((t) => [t.id, t.origin]), [['ts:web/test/math.test.ts', 'changed']]);
});

test('teste novo no disco entra', () => {
  const env = setup();
  const newTest = 'using Xunit;\nnamespace Acme.Calc.Tests;\npublic class NewTests { [Fact] public void Ok() { } }\n';
  const known = fs.readdirSync(path.join(env.root, 'tests/Acme.Calc.Tests')).filter((f) => f.endsWith('.cs'));
  const readdir = () => [...known, 'NewTests.cs'];
  const readText = withText('tests/Acme.Calc.Tests/NewTests.cs', newTest);
  const selection = select(env, [CALC], { readdir, readText });
  const added = selection.tests.find((t) => t.id === dotnetId('Acme.Calc.Tests.NewTests'));
  assert.equal(added.origin, 'new');
  const argv = selection.commands[0].argv;
  assert.ok(argv.at(-1).includes('FullyQualifiedName~Acme.Calc.Tests.NewTests'));
  assert.equal(selection.commands[0].reason, '3 classes');
});

test('teste novo alterado (ts) entra sem varrer o disco', () => {
  const env = setup();
  const selection = select(env, ['web/test/novo.test.ts'], { readdir: () => [] });
  const file = 'web/test/novo.test.ts';
  assert.deepEqual(selection.tests, [{ id: `ts:${file}`, origin: 'new', via: [file] }]);
  assert.equal(selection.commands[0].argv.at(-1), 'web/test/novo.test.ts');
});

test('classe .cs nova sem atributo de teste não é teste', () => {
  const env = setup();
  const readText = withText('tests/Acme.Calc.Tests/Helper.cs', 'namespace Acme.Calc.Tests;\npublic class Helper { }\n');
  const selection = select(env, [CALC], { readdir: () => ['Helper.cs'], readText });
  assert.equal(ids(selection).some((id) => id.includes('Helper')), false);
});

test('csproj alterado → projeto inteiro', () => {
  const env = setup();
  const manifest = path.join(env.root, DOTNET_PROJECT.manifest);
  for (const file of ['src/Acme.Calc/Acme.Calc.csproj', DOTNET_PROJECT.manifest]) {
    const selection = select(env, [file]);
    assert.equal(selection.mode, 'project', file);
    assert.deepEqual(selection.commands[0].argv, testArgv(manifest, env.artifactsDir), file);
  }
  const ts = select(env, ['web/package.json']);
  assert.equal(ts.mode, 'project');
  assert.equal(ts.commands[0].argv.at(-1), 'run');
});

test('arquivo que não é código nem configuração de projeto é ignorado', () => {
  const env = setup();
  fs.writeFileSync(path.join(env.root, 'web/README.md'), '# oi');
  const selection = select(env, ['web/README.md', 'docs/notas.md', 'fora/Outro.cs']);
  assert.equal(selection.mode, 'testmap');
  assert.deepEqual(selection.perFile, { 'docs/notas.md': 'none', 'fora/Outro.cs': 'none', 'web/README.md': 'none' });
  assert.deepEqual(selection.commands, []);
});

test('arquivo fora da raiz é ignorado', () => {
  const env = setup();
  const selection = select(env, [path.join(path.dirname(env.root), 'estranho', 'X.cs'), '../Y.cs']);
  assert.deepEqual(selection.perFile, {});
  assert.deepEqual(selection.commands, []);
});

test('testmap null → fallback da Fase 3', () => {
  const env = setup();
  const changed = [path.join(env.root, CALC)];
  const input = { root: env.root, artifactsDir: env.artifactsDir, changedFiles: changed, testmap: null };
  const selection = selectTests(input);
  const ctx = { root: env.root, artifactsDir: env.artifactsDir, config: {} };
  const expected = fallbackTestCommands(resolveGroups(changed, { root: env.root }), ctx);
  assert.equal(selection.mode, 'fallback');
  assert.ok(expected.length > 0);
  assert.deepEqual(selection.commands, expected);
});

test('testmap inválido → fallback com warning', () => {
  const env = setup();
  const changed = [path.join(env.root, CALC)];
  const selection = select(env, changed, { testmap: { version: 2 } });
  assert.equal(selection.mode, 'fallback');
  assert.match(selection.warnings[0], /testmap inválido/);
  assert.ok(selection.commands.length > 0);
});

test('testmap.enabled=false → fallback', () => {
  const env = setup();
  const selection = select(env, [path.join(env.root, CALC)], { config: { testmap: { enabled: false } } });
  assert.equal(selection.mode, 'fallback');
  assert.deepEqual(selection.warnings, []);
});

test('override do usuário vence', () => {
  const env = setup();
  const changed = [path.join(env.root, CALC)];
  const ctxOf = (config) => ({ root: env.root, artifactsDir: env.artifactsDir, config });
  const config = { verifyGate: { commands: { dotnet: { tests: ['dotnet', 'test', 'X'] } } } };
  const selection = select(env, changed, { config });
  const expected = fallbackTestCommands(resolveGroups(changed, { root: env.root }), ctxOf(config));
  assert.equal(selection.mode, 'fallback');
  assert.deepEqual(selection.commands, expected);
  assert.equal(selection.commands[0].reason, 'config');
  assert.deepEqual(selection.commands[0].argv, ['dotnet', 'test', 'X']);
  assert.equal(selection.perFile[path.relative(env.root, changed[0]).replace(/\\/g, '/')], 'config');
  const off = select(env, changed, { config: { verifyGate: { commands: { dotnet: { tests: null } } } } });
  assert.deepEqual(off.commands, []);
});

test('override de um stack não afeta o outro', () => {
  const env = setup();
  const config = { verifyGate: { commands: { dotnet: { tests: null } } } };
  const selection = select(env, [CALC, 'web/src/math.ts'], { config });
  assert.equal(selection.mode, 'testmap');
  assert.deepEqual(selection.commands.map((c) => c.stack), ['node']);
  assert.deepEqual(ids(selection), ['ts:web/test/index.test.ts', 'ts:web/test/math.test.ts']);
});

test('Command compatível com a Fase 3', () => {
  const env = setup();
  const selection = select(env, [CALC, 'web/src/math.ts', 'web/src/format.ts']);
  assert.equal(selection.commands.length, 2);
  for (const command of selection.commands) {
    assert.ok(['dotnet', 'node'].includes(command.stack), command.stack);
    assert.ok(path.isAbsolute(command.cwd));
    assert.equal(command.kind, 'tests');
    assert.deepEqual(normalizeCommand(command), command);
  }
});

test('selectTests usa buildDotnetTestArgv (integração com T007)', () => {
  const env = setup();
  const selection = select(env, [CALC]);
  const manifest = path.join(env.root, DOTNET_PROJECT.manifest);
  const classes = ['Acme.Calc.Tests.CalcTests', 'Acme.Calc.Tests.PipelineTests'];
  const argv = buildDotnetTestArgv({ testProject: manifest, classes, config: {}, artifactsDir: env.artifactsDir });
  assert.deepEqual(selection.commands[0].argv, argv);
  assert.equal(selection.commands[0].reason, '2 classes');
  assert.equal(selection.commands[0].estimatedMs, 400);
});

test('filtro grande demais → projeto inteiro', () => {
  const env = setup();
  const config = { testmap: { dotnet: { maxFilterClasses: 1 } } };
  const selection = select(env, [CALC], { config });
  assert.equal(selection.mode, 'project');
  assert.equal(selection.commands[0].reason, 'projeto inteiro');
  assert.equal(selection.commands[0].argv.includes('--filter'), false);
});

test('ts: seleção por arquivo com o runner local', () => {
  const env = setup();
  const selection = select(env, ['web/src/math.ts']);
  const argv = selection.commands[0].argv;
  assert.deepEqual(argv.slice(2), ['run', 'web/test/index.test.ts', 'web/test/math.test.ts']);
  assert.equal(selection.commands[0].reason, '2 arquivos');
  assert.equal(selection.commands[0].cwd, path.join(env.root, 'web'));
});

test('ts sem runner instalado → aviso e fallback', () => {
  const env = setup();
  fs.rmSync(path.join(env.root, 'web', 'node_modules'), { recursive: true });
  const selection = select(env, ['web/src/math.ts']);
  assert.match(selection.warnings.join('\n'), /runner de testes não instalado/);
  assert.deepEqual(selection.commands, fallbackTestCommands(
    resolveGroups([path.join(env.root, 'web/src/math.ts')], { root: env.root }),
    { root: env.root, artifactsDir: env.artifactsDir, config: {} },
  ));
});

test('idade', () => {
  const env = setup({ ageDays: 20 });
  const selection = select(env, [CALC], { config: { testmap: { staleAfterDays: 14 } } });
  assert.ok(selection.warnings.some((w) => w.includes('20 dias')), selection.warnings.join('|'));
  assert.deepEqual(select(setup({ ageDays: 3 }), [CALC]).warnings, []);
});

test('determinístico', () => {
  const env = setup();
  const changed = [CALC, FORMATTER, 'web/src/math.ts'];
  assert.deepEqual(select(env, changed), select(env, [...changed].reverse()));
  assert.deepEqual(select(env, changed), select(env, changed));
});

test('artifactsDir default vem do núcleo da Fase 3', () => {
  const env = setup();
  const selection = selectTests({ root: env.root, testmap: env.testmap, changedFiles: [CALC], now: NOW });
  assert.ok(selection.commands[0].argv.includes(artifactsDirFor(env.root)));
});
