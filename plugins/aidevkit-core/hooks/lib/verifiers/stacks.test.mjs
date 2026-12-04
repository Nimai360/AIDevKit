// ACCEPT: verificadores do verify-gate para python, go, rust, java, php e ruby.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VERIFIERS, resolveGroups, typecheckCommands, fallbackTestCommands } from './index.mjs';

function project(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ver-')));
  for (const [rel, body] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
  }
  return root;
}
const ctx = (root) => ({ root, config: {}, artifactsDir: path.join(os.tmpdir(), 'dk-art') });
const group = (root, rel) => {
  const g = resolveGroups([path.join(root, rel)], { root });
  assert.equal(g.length, 1, `sem grupo para ${rel}`);
  return g[0];
};
const argvs = (cmds) => cmds.map((c) => c.argv);
const rel = (root, p) => path.relative(root, p).split(path.sep).join('/');

test('registro: um verificador por stack novo, com extensões', () => {
  const ids = VERIFIERS.map((v) => v.id);
  for (const id of ['python', 'go', 'rust', 'java', 'php', 'ruby']) assert.ok(ids.includes(id), id);
  for (const v of VERIFIERS) {
    for (const k of ['detect', 'typecheck', 'tests', 'failures']) assert.equal(typeof v[k], 'function', `${v.id}.${k}`);
  }
  const ext = Object.fromEntries(VERIFIERS.map((v) => [v.id, v.extensions]));
  assert.ok(ext.python.includes('.py'));
  assert.ok(ext.go.includes('.go'));
  assert.ok(ext.rust.includes('.rs'));
  assert.ok(ext.java.includes('.java') && ext.java.includes('.kt'));
  assert.ok(ext.php.includes('.php'));
  assert.ok(ext.ruby.includes('.rb'));
});

test('python: projeto = dir do pyproject; py_compile nos arquivos; pytest via uv quando há uv.lock', () => {
  const root = project({ 'svc/pyproject.toml': '[project]\nname="a"\n', 'svc/uv.lock': '', 'svc/app/x.py': 'x=1\n', 'svc/tests/test_x.py': 'def test_x(): pass\n' });
  const g = group(root, 'svc/app/x.py');
  assert.equal(g.verifier.id, 'python');
  assert.equal(rel(root, g.projectDir), 'svc');
  const tc = typecheckCommands([g], ctx(root));
  assert.deepEqual(argvs(tc), [['python', '-m', 'py_compile', path.join(root, 'svc/app/x.py')]]);
  assert.deepEqual(argvs(fallbackTestCommands([g], ctx(root))), [['uv', 'run', 'pytest', '-q']]);
});

test('python: mypy configurado vira typecheck; poetry.lock → poetry run pytest; sem testes → nenhum teste', () => {
  const root = project({ 'pyproject.toml': '[tool.mypy]\nstrict=true\n[tool.poetry]\nname="a"\n', 'poetry.lock': '', 'a.py': 'x=1\n', 'tests/test_a.py': '' });
  const g = group(root, 'a.py');
  assert.deepEqual(argvs(typecheckCommands([g], ctx(root))), [['mypy', path.join(root, 'a.py')]]);
  assert.deepEqual(argvs(fallbackTestCommands([g], ctx(root))), [['poetry', 'run', 'pytest', '-q']]);
  const bare = project({ 'requirements.txt': '', 'b.py': 'x=1\n' });
  assert.deepEqual(fallbackTestCommands([group(bare, 'b.py')], ctx(bare)), []);
});

test('go: projeto = dir do go.mod; vet e test só nos pacotes alterados', () => {
  const root = project({ 'go.mod': 'module acme\n', 'internal/a/a.go': 'package a\n', 'internal/a/b.go': 'package a\n', 'cmd/x/main.go': 'package main\n' });
  const g = resolveGroups(['internal/a/a.go', 'internal/a/b.go', 'cmd/x/main.go'].map((f) => path.join(root, f)), { root });
  assert.equal(g.length, 1);
  assert.equal(g[0].verifier.id, 'go');
  assert.deepEqual(argvs(typecheckCommands(g, ctx(root))), [['go', 'vet', './cmd/x', './internal/a']]);
  assert.deepEqual(argvs(fallbackTestCommands(g, ctx(root))), [['go', 'test', './cmd/x', './internal/a']]);
});

test('rust: cargo check e cargo test no crate do Cargo.toml mais próximo', () => {
  const root = project({ 'Cargo.toml': '[workspace]\n', 'crates/core/Cargo.toml': '[package]\nname="core"\n', 'crates/core/src/lib.rs': '' });
  const g = group(root, 'crates/core/src/lib.rs');
  assert.equal(g.verifier.id, 'rust');
  assert.equal(rel(root, g.projectDir), 'crates/core');
  assert.deepEqual(argvs(typecheckCommands([g], ctx(root))), [['cargo', 'check', '--quiet']]);
  assert.deepEqual(argvs(fallbackTestCommands([g], ctx(root))), [['cargo', 'test', '--quiet']]);
});

test('java: maven (mvnw preferido) e gradle (gradlew preferido), .kt incluído', () => {
  const mvn = project({ 'pom.xml': '<project/>', 'src/main/java/A.java': 'class A {}' });
  const gm = group(mvn, 'src/main/java/A.java');
  assert.equal(gm.verifier.id, 'java');
  assert.deepEqual(argvs(typecheckCommands([gm], ctx(mvn))), [['mvn', '-q', 'compile']]);
  assert.deepEqual(argvs(fallbackTestCommands([gm], ctx(mvn))), [['mvn', '-q', 'test']]);
  const wrapper = process.platform === 'win32' ? 'gradlew.bat' : 'gradlew';
  const gr = project({ 'build.gradle.kts': '', [wrapper]: '', 'src/main/kotlin/B.kt': 'class B' });
  const gg = group(gr, 'src/main/kotlin/B.kt');
  assert.deepEqual(argvs(typecheckCommands([gg], ctx(gr))), [[path.join(gr, wrapper), '-q', 'classes']]);
  assert.deepEqual(argvs(fallbackTestCommands([gg], ctx(gr))), [[path.join(gr, wrapper), '-q', 'test']]);
});

test('php: php -l por arquivo (phpstan se instalado) e phpunit do vendor', () => {
  const root = project({ 'composer.json': '{}', 'src/A.php': '<?php', 'vendor/bin/phpunit': '' });
  const g = group(root, 'src/A.php');
  assert.equal(g.verifier.id, 'php');
  assert.deepEqual(argvs(typecheckCommands([g], ctx(root))), [['php', '-l', path.join(root, 'src/A.php')]]);
  assert.deepEqual(argvs(fallbackTestCommands([g], ctx(root))), [['php', 'vendor/bin/phpunit']]);
  const stan = project({ 'composer.json': '{}', 'src/A.php': '<?php', 'vendor/bin/phpstan': '' });
  assert.deepEqual(argvs(typecheckCommands([group(stan, 'src/A.php')], ctx(stan))),
    [['php', 'vendor/bin/phpstan', 'analyse', '--no-progress', path.join(stan, 'src/A.php')]]);
  const none = project({ 'composer.json': '{}', 'src/A.php': '<?php' });
  assert.deepEqual(fallbackTestCommands([group(none, 'src/A.php')], ctx(none)), []);
});

test('ruby: ruby -wc por arquivo; rspec com spec/, rake test com test/', () => {
  const rs = project({ Gemfile: '', 'lib/a.rb': '', 'spec/a_spec.rb': '' });
  const g = group(rs, 'lib/a.rb');
  assert.equal(g.verifier.id, 'ruby');
  assert.deepEqual(argvs(typecheckCommands([g], ctx(rs))), [['ruby', '-wc', path.join(rs, 'lib/a.rb')]]);
  assert.deepEqual(argvs(fallbackTestCommands([g], ctx(rs))), [['bundle', 'exec', 'rspec']]);
  const mt = project({ Gemfile: '', 'lib/a.rb': '', 'test/a_test.rb': '' });
  assert.deepEqual(argvs(fallbackTestCommands([group(mt, 'lib/a.rb')], ctx(mt))), [['bundle', 'exec', 'rake', 'test']]);
});

test('arquivo sem manifesto do stack não forma grupo', () => {
  const root = project({ 'loose.py': '', 'loose.go': '', 'loose.rb': '' });
  assert.deepEqual(resolveGroups(['loose.py', 'loose.go', 'loose.rb'].map((f) => path.join(root, f)), { root }), []);
});

test('failures: extrai as linhas de erro de cada ferramenta', () => {
  const by = Object.fromEntries(VERIFIERS.map((v) => [v.id, v]));
  const has = (id, out, needle) => assert.ok(by[id].failures({}, { stdout: out }).some((l) => l.includes(needle)), `${id}: ${needle}`);
  has('python', 'ok\nFAILED tests/test_a.py::test_x - AssertionError\n', 'FAILED tests/test_a.py::test_x');
  has('python', '  File "a.py", line 2\nSyntaxError: invalid syntax\n', 'SyntaxError');
  has('go', '--- FAIL: TestX (0.00s)\n    x_test.go:9: boom\nFAIL\n', '--- FAIL: TestX');
  has('go', './a.go:3:2: undefined: y\n', 'undefined: y');
  has('rust', 'error[E0425]: cannot find value `y`\n', 'error[E0425]');
  has('rust', 'test tests::it_works ... FAILED\n', 'it_works ... FAILED');
  has('java', '[ERROR] /src/A.java:[3,5] cannot find symbol\n', 'cannot find symbol');
  has('php', 'PHP Parse error:  syntax error in a.php on line 2\n', 'Parse error');
  has('php', 'There was 1 failure:\n\n1) Tests\\ATest::testX\nFailed asserting\n', 'ATest::testX');
  has('ruby', 'rspec ./spec/a_spec.rb:3 # A works\n', 'rspec ./spec/a_spec.rb:3');
  has('ruby', 'a.rb:2: syntax error, unexpected end\n', 'syntax error');
});
