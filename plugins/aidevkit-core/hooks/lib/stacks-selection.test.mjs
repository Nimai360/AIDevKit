// Seleção de testes (H10, tests-for) para python, go, rust, java, php e ruby: comando por stack,
// fallback sem testmap e heurístico por símbolo declarado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { selectTests } from './test-selection.mjs';
import { testCommandsFor } from './gate-tests.mjs';
import { buildStackTestArgv, stackTestEntries, toCommand } from './test-commands.mjs';
import { declaredSymbols, referencingTests, stripCommentsFor } from './test-heuristic.mjs';
import { resolveGroups } from './verifiers/index.mjs';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const IS_WIN = process.platform === 'win32';

function project(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dk-sel-')));
  for (const [rel, body] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
  }
  return root;
}

const sha = (root, rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex');

// Testmap v1 com um projeto do stack na raiz `dir` e os testes dados.
function testmapFor(root, { stack, dir = '.', manifest, tests, sources = [] }) {
  const id = `${stack}:${dir}`;
  const all = [...new Set([...tests.map((t) => t.file), ...sources])];
  return {
    version: 1,
    generatedAt: NOW.toISOString(),
    commit: null,
    tools: {},
    projects: [{ id, stack, root: dir, manifest, references: [], sourceRoots: [dir] }],
    tests: tests.map((t) => ({ project: id, source: 'heuristic', covers: [], ...t })),
    sources: Object.fromEntries(all.map((rel) => [rel, { hash: sha(root, rel) }])),
  };
}

const select = (root, changed, testmap) => selectTests({
  root, changedFiles: changed.map((f) => path.join(root, f)), testmap, now: NOW, artifactsDir: path.join(root, '.art'),
});

test('a) toCommand aceita os 6 stacks novos sem "stack desconhecido"', () => {
  for (const stack of ['python', 'go', 'rust', 'java', 'php', 'ruby']) {
    const c = toCommand({ stack, cwd: '.', argv: ['x', 'y'], reason: 'r', label: 'l' });
    assert.equal(c.stack, stack);
    assert.equal(c.kind, 'tests');
  }
});

test('a) sem testmap: .py alterado num projeto pytest → comando de teste do verificador python', () => {
  const root = project({ 'pyproject.toml': '[project]\nname="a"\n', 'app/x.py': 'x=1\n', 'tests/test_x.py': 'def test_x(): pass\n' });
  const sel = select(root, ['app/x.py'], undefined);
  assert.equal(sel.mode, 'fallback');
  assert.deepEqual(sel.commands.map((c) => [c.stack, c.cwd, c.argv]), [['python', root, ['python', '-m', 'pytest', '-q']]]);
  // Mesmo caminho do H10 (gate-tests): testmap ausente → fallback do verificador.
  const groups = resolveGroups([path.join(root, 'app/x.py')], { root });
  const viaGate = testCommandsFor(groups, { root, config: {}, notes: [] });
  assert.deepEqual(viaGate.map((c) => c.argv), [['python', '-m', 'pytest', '-q']]);
});

test('b) python: [uv|poetry] pytest -q <arquivos>; arquivo começando com "-" é recusado', () => {
  const uv = project({ 'pyproject.toml': '', 'uv.lock': '' });
  assert.deepEqual(buildStackTestArgv({ stack: 'python', projectDir: uv, filters: ['tests/test_b.py', 'tests/test_a.py'] }),
    { argv: ['uv', 'run', 'pytest', '-q', 'tests/test_a.py', 'tests/test_b.py'], whole: false });
  const poetry = project({ 'pyproject.toml': '', 'poetry.lock': '' });
  assert.deepEqual(buildStackTestArgv({ stack: 'python', projectDir: poetry, filters: ['t/test_a.py'] }).argv,
    ['poetry', 'run', 'pytest', '-q', 't/test_a.py']);
  assert.equal(buildStackTestArgv({ stack: 'python', projectDir: uv, filters: ['--collect-only'] }), null);
  assert.equal(buildStackTestArgv({ stack: 'php', projectDir: uv, filters: ['-x'] }), null);
});

test('b) go test <pacotes>; rust cargo test --quiet (crate inteiro)', () => {
  const root = project({ 'go.mod': 'module acme\n' });
  assert.deepEqual(buildStackTestArgv({ stack: 'go', projectDir: root, filters: ['./b', './a', './a'] }),
    { argv: ['go', 'test', './a', './b'], whole: false });
  assert.deepEqual(buildStackTestArgv({ stack: 'go', projectDir: root, whole: true }).argv, ['go', 'test', './...']);
  assert.deepEqual(buildStackTestArgv({ stack: 'rust', projectDir: root, filters: ['tests/it.rs'] }),
    { argv: ['cargo', 'test', '--quiet'], whole: true });
});

test('b) java: maven -Dtest=A,B; gradle (wrapper) --tests A --tests B', () => {
  const mvn = project({ 'pom.xml': '<project/>' });
  assert.deepEqual(buildStackTestArgv({ stack: 'java', projectDir: mvn, filters: ['com.acme.BTest', 'com.acme.ATest'] }).argv,
    ['mvn', '-q', 'test', '-Dtest=com.acme.ATest,com.acme.BTest']);
  const wrapper = IS_WIN ? 'gradlew.bat' : 'gradlew';
  const gr = project({ 'settings.gradle.kts': '', [wrapper]: '', 'app/build.gradle.kts': '' });
  const app = path.join(gr, 'app');
  assert.deepEqual(buildStackTestArgv({ stack: 'java', projectDir: app, root: gr, filters: ['a.ATest', 'a.BTest'] }).argv,
    [path.join(gr, wrapper), '-q', 'test', '--tests', 'a.ATest', '--tests', 'a.BTest']);
  assert.equal(buildStackTestArgv({ stack: 'java', projectDir: mvn, filters: ['a;rm'] }), null);
});

test('b) php: 1 arquivo → phpunit <arquivo>; mais de 1 → suíte; sem phpunit → null', () => {
  const root = project({ 'composer.json': '{}', 'vendor/bin/phpunit': '' });
  assert.deepEqual(buildStackTestArgv({ stack: 'php', projectDir: root, filters: ['tests/ATest.php'] }),
    { argv: ['php', 'vendor/bin/phpunit', 'tests/ATest.php'], whole: false });
  assert.deepEqual(buildStackTestArgv({ stack: 'php', projectDir: root, filters: ['tests/ATest.php', 'tests/BTest.php'] }),
    { argv: ['php', 'vendor/bin/phpunit'], whole: true });
  assert.equal(buildStackTestArgv({ stack: 'php', projectDir: project({ 'composer.json': '{}' }), filters: ['tests/ATest.php'] }), null);
});

test('b) ruby: rspec <arquivos>; 1 minitest → ruby -Itest; mais → rake test', () => {
  const root = project({ Gemfile: '', 'spec/a_spec.rb': '', 'test/a_test.rb': '' });
  assert.deepEqual(buildStackTestArgv({ stack: 'ruby', projectDir: root, filters: ['spec/b_spec.rb', 'spec/a_spec.rb'] }).argv,
    ['bundle', 'exec', 'rspec', 'spec/a_spec.rb', 'spec/b_spec.rb']);
  assert.deepEqual(buildStackTestArgv({ stack: 'ruby', projectDir: root, filters: ['test/a_test.rb'] }).argv,
    ['bundle', 'exec', 'ruby', '-Itest', 'test/a_test.rb']);
  assert.deepEqual(buildStackTestArgv({ stack: 'ruby', projectDir: root, filters: ['test/a_test.rb', 'test/b_test.rb'] }),
    { argv: ['bundle', 'exec', 'rake', 'test'], whole: true });
});

test('b) com testmap (cobertura): python roda só o arquivo que cobre o alterado; go roda o pacote', () => {
  const py = project({ 'svc/pyproject.toml': '', 'svc/app/billing.py': 'x=1\n', 'svc/tests/test_billing.py': '', 'svc/tests/test_other.py': '' });
  const tm = testmapFor(py, {
    stack: 'python', dir: 'svc', manifest: 'svc/pyproject.toml',
    tests: [
      { id: 'python:svc/tests/test_billing.py', file: 'svc/tests/test_billing.py', filter: 'svc/tests/test_billing.py', source: 'coverage', covers: [{ file: 'svc/app/billing.py', methods: [] }] },
      { id: 'python:svc/tests/test_other.py', file: 'svc/tests/test_other.py', filter: 'svc/tests/test_other.py' },
    ],
    sources: ['svc/app/billing.py'],
  });
  const sel = select(py, ['svc/app/billing.py'], tm);
  assert.equal(sel.mode, 'testmap');
  assert.deepEqual(sel.commands.map((c) => [c.stack, c.cwd, c.argv]),
    [['python', path.join(py, 'svc'), ['python', '-m', 'pytest', '-q', 'tests/test_billing.py']]]);

  const go = project({ 'go.mod': 'module acme\n', 'billing/billing.go': 'package billing\n', 'billing/billing_test.go': '', 'other/other_test.go': '' });
  const gm = testmapFor(go, {
    stack: 'go', manifest: 'go.mod',
    tests: [
      { id: 'go:billing/billing_test.go', file: 'billing/billing_test.go', filter: './billing', source: 'coverage', covers: [{ file: 'billing/billing.go', methods: [] }] },
      { id: 'go:other/other_test.go', file: 'other/other_test.go', filter: './other' },
    ],
    sources: ['billing/billing.go'],
  });
  assert.deepEqual(select(go, ['billing/billing.go'], gm).commands.map((c) => c.argv), [['go', 'test', './billing']]);
});

test('b) manifesto do stack alterado → projeto inteiro', () => {
  const root = project({ 'go.mod': 'module acme\n', 'a/a_test.go': '' });
  const tm = testmapFor(root, { stack: 'go', manifest: 'go.mod', tests: [{ id: 'go:a/a_test.go', file: 'a/a_test.go', filter: './a' }] });
  const sel = select(root, ['go.mod'], tm);
  assert.equal(sel.mode, 'project');
  assert.deepEqual(sel.commands.map((c) => c.argv), [['go', 'test', './...']]);
});

test('c) heurístico python: def charge_card em app/billing.py seleciona o teste que chama charge_card(', () => {
  const root = project({
    'pyproject.toml': '',
    'app/billing.py': '# def ghost(): comentário não declara\ndef charge_card(amount):\n    return amount\n',
    'tests/test_billing.py': 'from app.billing import charge_card\n\ndef test_charge():\n    assert charge_card(1) == 1\n',
    'tests/test_other.py': '# charge_card só em comentário\ndef test_other():\n    assert "url#x" != 1  # charge_card\n',
  });
  const tm = testmapFor(root, {
    stack: 'python', manifest: 'pyproject.toml',
    tests: ['test_billing', 'test_other'].map((n) => ({ id: `python:tests/${n}.py`, file: `tests/${n}.py`, filter: `tests/${n}.py` })),
  });
  const sel = select(root, ['app/billing.py'], tm);
  assert.equal(sel.mode, 'heuristic');
  assert.deepEqual(sel.tests.map((t) => t.id), ['python:tests/test_billing.py']);
  assert.deepEqual(sel.commands.map((c) => c.argv), [['python', '-m', 'pytest', '-q', 'tests/test_billing.py']]);
});

test('c) heurístico go: func ChargeCard seleciona o _test.go que chama ChargeCard(', () => {
  const root = project({
    'go.mod': 'module acme\n',
    'billing/billing.go': 'package billing\n\n// func Ghost() {}\nfunc ChargeCard(n int) int { return n }\n',
    'billing/billing_test.go': 'package billing\n\nfunc TestCharge(t *testing.T) { ChargeCard(1) }\n',
    'other/other_test.go': 'package other\n\n// ChargeCard citado só em comentário\nfunc TestOther(t *testing.T) {}\n',
  });
  const tm = testmapFor(root, {
    stack: 'go', manifest: 'go.mod',
    tests: [
      { id: 'go:billing/billing_test.go', file: 'billing/billing_test.go', filter: './billing' },
      { id: 'go:other/other_test.go', file: 'other/other_test.go', filter: './other' },
    ],
  });
  const sel = select(root, ['billing/billing.go'], tm);
  assert.deepEqual(sel.tests.map((t) => t.id), ['go:billing/billing_test.go']);
  assert.deepEqual(sel.commands.map((c) => c.argv), [['go', 'test', './billing']]);
});

test('c) heurístico ruby: def charge_card seleciona o spec que chama charge_card', () => {
  const root = project({
    Gemfile: '',
    'lib/billing.rb': "=begin\ndef ghost\n=end\nmodule Billing\n  def self.charge_card(n) # def fantasma\n    n\n  end\nend\n",
    'spec/billing_spec.rb': "require 'billing'\nRSpec.describe Billing do\n  it { expect(Billing.charge_card(1)).to eq 1 }\nend\n",
    'spec/other_spec.rb': "# charge_card\nRSpec.describe 'x' do\nend\n",
  });
  const tm = testmapFor(root, {
    stack: 'ruby', manifest: 'Gemfile',
    tests: ['billing', 'other'].map((n) => ({ id: `ruby:spec/${n}_spec.rb`, file: `spec/${n}_spec.rb`, filter: `spec/${n}_spec.rb` })),
  });
  const sel = select(root, ['lib/billing.rb'], tm);
  assert.deepEqual(sel.tests.map((t) => t.id), ['ruby:spec/billing_spec.rb']);
  assert.deepEqual(sel.commands.map((c) => c.argv), [['bundle', 'exec', 'rspec', 'spec/billing_spec.rb']]);
});

test('c) declaredSymbols por linguagem, ignorando comentários', () => {
  assert.deepEqual(declaredSymbols('a.py', 'class Card:\n    def __init__(self): pass\n    async def charge(self): pass\n# def ghost\n"""\ndef in_doc\n"""'),
    ['charge', 'in_doc', 'Card']);
  assert.deepEqual(declaredSymbols('a.go', 'package a\n// func Ghost()\ntype Card struct{}\nfunc (c *Card) Charge() {}\nfunc New() *Card { return nil }\n/* type Old int */'),
    ['Charge', 'New', 'Card']);
  assert.deepEqual(declaredSymbols('a.rs', '// fn ghost()\npub struct Card;\npub enum Kind { A }\npub trait Pay {}\npub fn charge() {}\n/* fn old() */'),
    ['Card', 'Kind', 'Pay', 'charge']);
  assert.deepEqual(declaredSymbols('A.java', 'package a;\n// class Ghost\npublic class Card {\n  public int charge(int n) throws Exception {\n    if (n > 0) {\n      return n;\n    }\n  }\n}'),
    ['Card', 'charge']);
  assert.deepEqual(declaredSymbols('A.kt', 'class Card {\n  fun charge(n: Int): Int = n\n}\nfun String.slug() = this\ninterface Pay'),
    ['Card', 'Pay', 'charge', 'slug']);
  assert.deepEqual(declaredSymbols('a.php', '<?php\n# function ghost1() {}\n// function ghost2() {}\n/* class Ghost3 */\nclass Card {\n  public function charge() {}\n}\n$x = Card::class;'),
    ['charge', 'Card']);
  assert.deepEqual(declaredSymbols('a.rb', "module Billing\n  class Card\n    def valid?; end\n    def initialize; end\n  end\nend\n# def ghost"),
    ['valid?', 'Billing', 'Card']);
});

test('c) stripCommentsFor respeita literais com # e //', () => {
  assert.equal(stripCommentsFor('a.py', 'x = "#nao"  # sim').trimEnd(), 'x = "#nao"');
  assert.equal(stripCommentsFor('a.php', "$u = 'http://x'; // c\n# d\n").trim(), "$u = 'http://x';");
  assert.equal(stripCommentsFor('a.rb', "a = '#{x}' # c").trimEnd(), "a = '#{x}'");
});

test('c) referencingTests: package do Go/Java não conta como citação', () => {
  const hits = referencingTests({ symbols: ['billing'], testFiles: [{ file: 'b/x_test.go', text: 'package billing\nfunc TestX() {}\n' }] });
  assert.equal(hits.size, 0);
});

test('d) convenções de arquivo de teste por stack (fonte única da descoberta)', () => {
  const e = (stack, rel, text = '', projectRoot = '.') => stackTestEntries(stack, { rel, projectRoot, read: () => text });
  assert.deepEqual(e('python', 'tests/test_a.py'), [{ id: 'python:tests/test_a.py', filter: 'tests/test_a.py' }]);
  assert.deepEqual(e('python', 'pkg/a_test.py'), [{ id: 'python:pkg/a_test.py', filter: 'pkg/a_test.py' }]);
  assert.deepEqual(e('python', 'app/a.py'), []);
  assert.deepEqual(e('go', 'svc/a/b/x_test.go', '', 'svc'), [{ id: 'go:svc/a/b/x_test.go', filter: './a/b' }]);
  assert.deepEqual(e('go', 'x_test.go'), [{ id: 'go:x_test.go', filter: '.' }]);
  assert.deepEqual(e('rust', 'tests/it.rs'), [{ id: 'rust:tests/it.rs', filter: 'tests/it.rs' }]);
  assert.deepEqual(e('rust', 'src/lib.rs', '#[cfg(test)]\nmod tests {}'), [{ id: 'rust:src/lib.rs', filter: 'src/lib.rs' }]);
  assert.deepEqual(e('rust', 'src/lib.rs', 'fn a() {}'), []);
  assert.deepEqual(e('java', 'm/src/test/java/a/ATest.java', 'package com.acme;\n', 'm'), [{ id: 'java:com.acme.ATest', filter: 'com.acme.ATest' }]);
  assert.deepEqual(e('java', 'src/test/kotlin/BTests.kt', 'package b\n'), [{ id: 'java:b.BTests', filter: 'b.BTests' }]);
  assert.deepEqual(e('java', 'src/main/java/ATest.java', 'package a;'), []);
  assert.deepEqual(e('php', 'tests/ATest.php'), [{ id: 'php:tests/ATest.php', filter: 'tests/ATest.php' }]);
  assert.deepEqual(e('ruby', 'spec/a_spec.rb'), [{ id: 'ruby:spec/a_spec.rb', filter: 'spec/a_spec.rb' }]);
  assert.deepEqual(e('ruby', 'test/a_test.rb'), [{ id: 'ruby:test/a_test.rb', filter: 'test/a_test.rb' }]);
});

test('teste novo (fora do testmap) entra na seleção: python', () => {
  const root = project({ 'pyproject.toml': '', 'tests/test_a.py': 'def test_a(): pass\n', 'tests/test_new.py': 'def test_n(): pass\n' });
  const tm = testmapFor(root, { stack: 'python', manifest: 'pyproject.toml', tests: [{ id: 'python:tests/test_a.py', file: 'tests/test_a.py', filter: 'tests/test_a.py' }] });
  const sel = select(root, ['tests/test_new.py'], tm);
  assert.deepEqual(sel.tests.map((t) => [t.id, t.origin]), [['python:tests/test_new.py', 'new']]);
  assert.deepEqual(sel.commands.map((c) => c.argv), [['python', '-m', 'pytest', '-q', 'tests/test_new.py']]);
});
