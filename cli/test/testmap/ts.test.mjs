import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { collect, detect, detectRunner, discoverTests, toolVersions } from '../../src/testmap/stacks/ts.mjs';
import { defaultRun } from '../../src/testmap/stacks/common.mjs';
import { TS, fakeRunner, makeRoot, readJson, stubPackage } from '../fixtures/testmap/helpers.mjs';

const TESTS = ['math', 'format', 'index', 'slow'].map((n) => `web/test/${n}.test.ts`);

function setup(runnerOptions) {
  const root = makeRoot({ dotnet: false });
  const [project] = detect(root);
  const tests = discoverTests(project, root);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ts-'));
  return { root, project, tests, tmp, ...fakeRunner(root, runnerOptions) };
}

const collectWith = (env, extra = {}) => collect({
  project: env.project, tests: env.tests, root: env.root, config: {}, run: env.run, tmp: env.tmp, ...extra,
});

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ts-'));

test('detect + runner auto', () => {
  const root = makeRoot({ dotnet: false });
  const projects = detect(root);
  assert.equal(projects.length, 1);
  const [p] = projects;
  assert.deepEqual(
    [p.id, p.stack, p.root, p.manifest, p.runner],
    ['ts:web', 'ts', 'web', 'web/package.json', 'vitest'],
  );
  assert.deepEqual(p.sourceRoots, ['web/src']);
  assert.deepEqual(p.references, []);
});

test('detectRunner: jest, nenhum e config explícita', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { jest: '30.0.0' } }));
  assert.deepEqual(detectRunner(dir), { runner: 'jest' });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { jest: '1', vitest: '1' } }));
  assert.equal(detectRunner(dir).runner, 'vitest');
  assert.equal(detectRunner(dir, { config: { testmap: { ts: { runner: 'jest' } } } }).runner, 'jest');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
  assert.equal(detectRunner(dir).runner, 'vitest');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { express: '4' } }));
  const none = detectRunner(dir);
  assert.equal(none.runner, null);
  assert.match(none.warning, /vitest ou jest/);
  assert.equal(detectRunner(tmpDir()).runner, null);
  fs.writeFileSync(path.join(dir, 'package.json'), '{ quebrado');
  assert.equal(detectRunner(dir).runner, null);
});

test('detect ignora package.json sem runner e node_modules', () => {
  const root = makeRoot({ dotnet: false });
  fs.mkdirSync(path.join(root, 'tools'));
  fs.writeFileSync(path.join(root, 'tools', 'package.json'), '{"name":"tools"}');
  assert.deepEqual(detect(root).map((p) => p.id), ['ts:web']);
});

test('discoverTests', () => {
  const { tests } = setup();
  assert.deepEqual(tests.map((t) => t.file), [...TESTS].sort());
  for (const t of tests) {
    assert.equal(t.filter, t.file);
    assert.equal(t.id, `ts:${t.file}`);
    assert.deepEqual(t.files, [t.file]);
  }
});

test('discoverTests só acha .test/.spec e ignora node_modules', () => {
  const env = setup();
  fs.writeFileSync(path.join(env.root, 'web/test/helper.ts'), '');
  fs.writeFileSync(path.join(env.root, 'web/src/x.spec.tsx'), '');
  fs.mkdirSync(path.join(env.root, 'web/node_modules/pkg'), { recursive: true });
  fs.writeFileSync(path.join(env.root, 'web/node_modules/pkg/a.test.js'), '');
  const files = discoverTests(env.project, env.root).map((t) => t.file);
  assert.equal(files.includes('web/test/helper.ts'), false);
  assert.equal(files.includes('web/src/x.spec.tsx'), true);
  assert.equal(files.some((f) => f.includes('node_modules')), false);
});

test('collect com runner falso', async () => {
  const env = setup();
  const result = await collectWith(env);
  const covers = (name) => result.get(`ts:web/test/${name}.test.ts`).covers;
  assert.deepEqual(covers('index').map((c) => c.file), ['web/src/index.ts', 'web/src/math.ts']);
  assert.deepEqual(covers('math'), [{ file: 'web/src/math.ts', methods: ['sum'] }]);
  assert.deepEqual(covers('slow'), []);
  assert.ok([...result.values()].every((r) => r.ok && r.durationMs === 100));
  assert.equal(env.calls.length, 4);
  const argv = env.calls[0].argv;
  assert.equal(argv[0], process.execPath);
  assert.ok(argv.includes('run'));
  assert.ok(argv.includes('--coverage.provider=v8'));
  assert.ok(argv.some((a) => a.startsWith('--coverage.reportsDirectory=')));
  assert.ok(!argv.includes('--root'), 'o runner usa cwd, não --root');
  assert.ok(argv.some((a) => /^test\/\w+\.test\.ts$/.test(a)), argv.join(' '));
  assert.ok(env.calls.every((c) => c.cwd === path.join(env.root, 'web')), 'cwd = diretório do projeto');
});

test('collect satisfaz o recall da verdade da fixture', async () => {
  const env = setup();
  const result = await collectWith(env);
  const truth = readJson(path.join(TS, 'truth.json'));
  let checked = 0;
  for (const [source, files] of Object.entries(truth)) {
    for (const file of files) {
      assert.ok(result.get(`ts:${file}`).covers.some((c) => c.file === source), `${file} não cobre ${source}`);
      checked += 1;
    }
  }
  assert.equal(checked, 3);
});

test('collect nunca devolve o arquivo de teste nem node_modules', async () => {
  const env = setup();
  const noisy = async (argv, options) => {
    const r = await env.run(argv, options);
    const dir = argv.find((a) => a.startsWith('--coverage.reportsDirectory=')).split('=')[1];
    const file = path.join(dir, 'coverage-final.json');
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    doc[`${env.root.replace(/\\/g, '/')}/web/test/math.test.ts`] = { s: { 0: 1 } };
    fs.writeFileSync(file, JSON.stringify(doc));
    return r;
  };
  const result = await collectWith(env, { run: noisy });
  for (const r of result.values()) assert.equal(r.covers.some((c) => /\.test\.ts$/.test(c.file)), false);
});

test('pacote de cobertura ausente', async () => {
  const env = setup();
  const run = async () => ({
    code: 1, stdout: '', stderr: "Error: Cannot find dependency '@vitest/coverage-v8'", durationMs: 7,
  });
  const result = await collectWith(env, { run });
  for (const r of result.values()) {
    assert.equal(r.ok, false);
    assert.match(r.warning, /@vitest\/coverage-v8@5\.1\.1/);
  }
});

test('falha de um teste e ferramenta ausente', async () => {
  const failing = setup({ failing: ['slow.test.ts'] });
  const result = await collectWith(failing);
  assert.equal(result.get('ts:web/test/slow.test.ts').ok, false);
  assert.equal(result.get('ts:web/test/math.test.ts').ok, true);
  const gone = setup();
  const lost = await collectWith(gone, { run: async () => { const e = new Error('x'); e.code = 'ENOENT'; throw e; } });
  assert.ok([...lost.values()].every((r) => !r.ok && /executável não encontrado/.test(r.warning)));
});

test('cobertura não gerada ou corrompida → ok:false', async () => {
  const env = setup();
  const empty = await collectWith(env, { run: async () => ({ code: 0, durationMs: 1 }) });
  assert.ok([...empty.values()].every((r) => !r.ok && /não gerou/.test(r.warning)));
  const corrupt = await collectWith(setup(), {
    run: async (argv) => {
      const dir = argv.find((a) => a.startsWith('--coverage.reportsDirectory=')).split('=')[1];
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'coverage-final.json'), '{');
      return { code: 0, durationMs: 1 };
    },
  });
  assert.ok([...corrupt.values()].every((r) => !r.ok && /Istanbul/.test(r.warning)));
});

test('runner não instalado → ok:false sem lançar', async () => {
  const root = makeRoot({ dotnet: false, vitest: false });
  const [project] = detect(root);
  const tests = discoverTests(project, root);
  const run = async () => assert.fail('não deve rodar');
  const result = await collect({ project, tests, root, config: {}, run, tmp: tmpDir() });
  assert.ok([...result.values()].every((r) => !r.ok && /vitest não instalado/.test(r.warning)));
});

test('jest: argv próprio', async () => {
  const root = makeRoot({ dotnet: false, vitest: false });
  fs.writeFileSync(path.join(root, 'web/package.json'), JSON.stringify({ devDependencies: { jest: '30.0.0' } }));
  stubPackage(path.join(root, 'web'), 'jest', '30.0.0', 'jest.js');
  const [project] = detect(root);
  const fake = fakeRunner(root);
  const tests = discoverTests(project, root).slice(0, 1);
  await collect({ project, tests, root, config: {}, run: fake.run, tmp: tmpDir() });
  const argv = fake.calls[0].argv;
  assert.ok(argv.includes('--coverage'));
  assert.ok(argv.includes('--coverageReporters=json'));
  assert.ok(argv.includes('--ci'));
  assert.equal(argv.includes('run'), false);
});

test('toolVersions lê a versão instalada do runner', () => {
  const root = makeRoot({ dotnet: false });
  const projects = detect(root);
  assert.deepEqual(toolVersions({ projects, root }), { vitest: '5.1.1' });
  assert.deepEqual(toolVersions({ projects: [], root }), {});
});

// --- toolchain real: precisa de rede (npm install) ---
const REAL = process.env.AIDEVKIT_TOOLCHAIN_TESTS === '1';
const hasNpm = () => {
  const options = { stdio: 'ignore', shell: process.platform === 'win32' };
  try { return spawnSync('npm', ['--version'], options).status === 0; } catch { return false; }
};

test('toolchain real: collect cobre a verdade', { timeout: 600000 }, async (t) => {
  if (!REAL) return t.skip('defina AIDEVKIT_TOOLCHAIN_TESTS=1');
  if (!hasNpm()) return t.skip('npm ausente');
  const root = makeRoot({ dotnet: false, vitest: false });
  const web = path.join(root, 'web');
  // --legacy-peer-deps: o npm 10.9 quebra ao resolver os peers opcionais do vitest 5.
  const run = defaultRun();
  const npmInstall = ['npm', 'install', '--no-audit', '--no-fund', '--legacy-peer-deps', '--prefix', web];
  const install = await run(npmInstall, { timeoutMs: 300000 });
  assert.equal(install.code, 0, install.stderr);
  const [project] = detect(root);
  const tests = discoverTests(project, root);
  const tmp = tmpDir();
  const result = await collect({ project, tests, root, config: {}, run, tmp });
  const warnings = [...result.values()].map((r) => r.warning).filter(Boolean);
  assert.ok([...result.values()].every((r) => r.ok), warnings.join(' | '));
  const truth = readJson(path.join(TS, 'truth.json'));
  for (const [source, files] of Object.entries(truth)) {
    for (const file of files) {
      assert.ok(result.get(`ts:${file}`).covers.some((c) => c.file === source), `${file} não cobre ${source}`);
    }
  }
});
