// testmap para python, go, rust, java, php e ruby: detecção, descoberta, coleta (python/go com `run` falso,
// sem exigir as ferramentas) e build ponta a ponta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as python from '../../src/testmap/stacks/python.mjs';
import * as go from '../../src/testmap/stacks/go.mjs';
import * as rust from '../../src/testmap/stacks/rust.mjs';
import * as java from '../../src/testmap/stacks/java.mjs';
import * as php from '../../src/testmap/stacks/php.mjs';
import * as ruby from '../../src/testmap/stacks/ruby.mjs';
import { buildTestmap } from '../../src/testmap/build.mjs';
import { parseCoveragePy } from '../../src/testmap/coveragepy.mjs';
import { parseCoverprofile } from '../../src/testmap/gocover.mjs';
import { validateTestmap } from '../../../plugins/aidevkit-core/hooks/lib/testmap.mjs';

function tree(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dk-tm-')));
  for (const [rel, body] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
  }
  return root;
}
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-tm-tmp-'));
const argAfter = (argv, flag) => argv.find((a) => a.startsWith(`${flag}=`))?.slice(flag.length + 1) ?? argv[argv.indexOf(flag) + 1];

const PY = {
  'svc/pyproject.toml': '[project]\nname="svc"\n',
  'svc/app/billing.py': 'def charge_card(n):\n    return n\n',
  'svc/tests/test_billing.py': 'from app.billing import charge_card\n\ndef test_c():\n    assert charge_card(1) == 1\n',
  'lib/requirements.txt': '',
  'lib/x.py': 'x = 1\n',
};

// Relatório do `coverage json` (caminhos relativos ao cwd = projeto, como o coverage grava).
const COVERAGE_JSON = (venv) => JSON.stringify({
  meta: { version: '7.6.1' },
  files: {
    'app/billing.py': { executed_lines: [1, 2], functions: { charge_card: { executed_lines: [2] }, '': { executed_lines: [1] } } },
    'app/unused.py': { executed_lines: [], functions: {} },
    'tests/test_billing.py': { executed_lines: [1, 3, 4] },
    [path.join(venv, 'site-packages', 'pytest', 'x.py')]: { executed_lines: [1] },
  },
});

function fakePythonRun(root, calls, { venv = path.join(root, '.venv', 'Lib') } = {}) {
  return async (argv, opts) => {
    calls.push({ argv, cwd: opts?.cwd });
    if (argv.includes('json')) fs.writeFileSync(argAfter(argv, '-o'), COVERAGE_JSON(venv));
    if (argv.includes('--version')) return { code: 0, stdout: argv.includes('coverage') ? 'Coverage.py, version 7.6.1 with C extension\n' : 'Python 3.12.4\n', stderr: '' };
    return { code: 0, stdout: '1 passed', stderr: '', durationMs: 120 };
  };
}

test('detect: um projeto por manifesto com testes, em cada stack', () => {
  const root = tree({
    ...PY,
    'go.mod': 'module acme\n', 'billing/billing_test.go': 'package billing\n', 'tools/go.mod': 'module acme/tools\n', 'tools/t_test.go': '',
    'rs/Cargo.toml': '[package]\n', 'rs/tests/it.rs': '', 'rs/src/lib.rs': '#[cfg(test)]\nmod tests {}\n', 'rs/src/plain.rs': 'fn a() {}\n',
    'jv/pom.xml': '<project/>', 'jv/src/test/java/com/acme/ATest.java': 'package com.acme;\nclass ATest {}\n', 'jv/src/main/java/com/acme/A.java': '',
    'kt/build.gradle.kts': '', 'kt/src/test/kotlin/BTests.kt': 'package b\n',
    'ph/composer.json': '{}', 'ph/tests/ATest.php': '<?php', 'ph/vendor/x/tests/VendorTest.php': '<?php',
    'rb/Gemfile': '', 'rb/spec/a_spec.rb': '', 'rb/test/b_test.rb': '',
  });
  const ids = (m) => m.detect(root).map((p) => p.id);
  assert.deepEqual(ids(python), ['python:svc']);
  assert.deepEqual(ids(go), ['go:.', 'go:tools']);
  assert.deepEqual(ids(rust), ['rust:rs']);
  assert.deepEqual(ids(java), ['java:jv', 'java:kt']);
  assert.deepEqual(ids(php), ['php:ph']);
  assert.deepEqual(ids(ruby), ['ruby:rb']);
  const [py] = python.detect(root);
  assert.deepEqual(py, { id: 'python:svc', stack: 'python', root: 'svc', manifest: 'svc/pyproject.toml', references: [], sourceRoots: ['svc'] });

  const tests = (m, id) => m.discoverTests(m.detect(root).find((p) => p.id === id), root).map((t) => [t.id, t.file, t.filter]);
  assert.deepEqual(tests(python, 'python:svc'), [['python:svc/tests/test_billing.py', 'svc/tests/test_billing.py', 'svc/tests/test_billing.py']]);
  // Módulo aninhado (tools/go.mod) não conta duas vezes.
  assert.deepEqual(tests(go, 'go:.'), [['go:billing/billing_test.go', 'billing/billing_test.go', './billing']]);
  assert.deepEqual(tests(rust, 'rust:rs'), [['rust:rs/src/lib.rs', 'rs/src/lib.rs', 'rs/src/lib.rs'], ['rust:rs/tests/it.rs', 'rs/tests/it.rs', 'rs/tests/it.rs']]);
  assert.deepEqual(tests(java, 'java:jv'), [['java:com.acme.ATest', 'jv/src/test/java/com/acme/ATest.java', 'com.acme.ATest']]);
  assert.deepEqual(tests(java, 'java:kt'), [['java:b.BTests', 'kt/src/test/kotlin/BTests.kt', 'b.BTests']]);
  assert.deepEqual(tests(php, 'php:ph'), [['php:ph/tests/ATest.php', 'ph/tests/ATest.php', 'ph/tests/ATest.php']]);
  assert.deepEqual(tests(ruby, 'ruby:rb').map(([id]) => id), ['ruby:rb/spec/a_spec.rb', 'ruby:rb/test/b_test.rb']);
});

test('python collect: coverage run -m pytest <arquivo> + coverage json no tmp → covers por arquivo', async () => {
  const root = tree(PY);
  const [project] = python.detect(root);
  const tests = python.discoverTests(project, root);
  const calls = [];
  const tmp = tmpDir();
  const got = await python.collect({ project, tests, root, config: {}, run: fakePythonRun(root, calls), tmp });
  const r = got.get('python:svc/tests/test_billing.py');
  assert.equal(r.ok, true, r.warning);
  assert.deepEqual(r.covers, [{ file: 'svc/app/billing.py', methods: ['charge_card'] }]);
  assert.equal(r.durationMs, 120);
  const [runCall, jsonCall] = calls;
  assert.equal(runCall.cwd, path.join(root, 'svc'));
  assert.deepEqual(runCall.argv.slice(0, 4), ['python', '-m', 'coverage', 'run']);
  assert.deepEqual(runCall.argv.slice(5), ['-m', 'pytest', '-q', '-p', 'no:cacheprovider', 'tests/test_billing.py']);
  assert.ok(argAfter(runCall.argv, '--data-file').startsWith(tmp), 'dados de cobertura fora do tmp');
  assert.deepEqual(jsonCall.argv.slice(0, 4), ['python', '-m', 'coverage', 'json']);
  assert.ok(argAfter(jsonCall.argv, '-o').startsWith(tmp), 'relatório fora do tmp');
});

test('python collect: uv.lock → uv run coverage; poetry.lock → poetry run coverage', async () => {
  for (const [lock, prefix] of [['uv.lock', ['uv', 'run', 'coverage']], ['poetry.lock', ['poetry', 'run', 'coverage']]]) {
    const root = tree({ ...PY, [`svc/${lock}`]: '' });
    const [project] = python.detect(root);
    const calls = [];
    await python.collect({ project, tests: python.discoverTests(project, root), root, config: {}, run: fakePythonRun(root, calls), tmp: tmpDir() });
    assert.deepEqual(calls[0].argv.slice(0, 3), prefix);
  }
});

test('python collect: ferramenta ausente ou sem coverage → aviso e heurístico, sem exceção', async () => {
  const root = tree({ ...PY, 'svc/tests/test_more.py': '' });
  const [project] = python.detect(root);
  const tests = python.discoverTests(project, root);
  let calls = 0;
  const missing = async () => { calls += 1; const e = new Error('spawn python ENOENT'); e.code = 'ENOENT'; throw e; };
  const a = await python.collect({ project, tests, root, config: {}, run: missing, tmp: tmpDir() });
  assert.equal(calls, 1, 'não insiste depois da primeira ausência');
  for (const t of tests) {
    assert.equal(a.get(t.id).ok, false);
    assert.match(a.get(t.id).warning, /python não encontrado/);
  }
  const noCoverage = async () => ({ code: 1, stdout: '', stderr: "/usr/bin/python: No module named coverage\n" });
  const b = await python.collect({ project, tests, root, config: {}, run: noCoverage, tmp: tmpDir() });
  assert.match(b.get(tests[0].id).warning, /instale coverage/);
  const notFound = async () => ({ notFound: true });
  const c = await python.collect({ project, tests, root, config: {}, run: notFound, tmp: tmpDir() });
  assert.equal(c.get(tests[0].id).ok, false);
});

test('go collect: go test -coverprofile=<tmp> -coverpkg=./... <pacote>; caminho do módulo → relativo à raiz', async () => {
  const root = tree({
    'svc/go.mod': 'module example.com/acme\n\ngo 1.22\n',
    'svc/billing/billing.go': 'package billing\n', 'svc/billing/billing_test.go': 'package billing\n',
    'svc/billing/extra_test.go': 'package billing\n', 'svc/util/u.go': 'package util\n',
  });
  const [project] = go.detect(root);
  const tests = go.discoverTests(project, root);
  assert.deepEqual(tests.map((t) => t.filter), ['./billing', './billing']);
  const calls = [];
  const run = async (argv, opts) => {
    calls.push({ argv, cwd: opts.cwd });
    fs.writeFileSync(argAfter(argv, '-coverprofile'), [
      'mode: set',
      'example.com/acme/billing/billing.go:3.30,5.2 1 1',
      'example.com/acme/billing/billing_test.go:3.30,5.2 1 1',
      'example.com/acme/util/u.go:1.1,2.2 1 0',
      'example.com/acme/util/u.go:3.1,4.2 1 2',
      'golang.org/x/text/x.go:1.1,2.2 1 5',
      '',
    ].join('\n'));
    return { code: 0, stdout: 'ok', stderr: '', durationMs: 300 };
  };
  const tmp = tmpDir();
  const got = await go.collect({ project, tests, root, config: {}, run, tmp });
  assert.equal(calls.length, 1, 'uma execução por pacote');
  assert.equal(calls[0].cwd, path.join(root, 'svc'));
  assert.equal(calls[0].argv[0], 'go');
  assert.equal(calls[0].argv[1], 'test');
  assert.ok(argAfter(calls[0].argv, '-coverprofile').startsWith(tmp));
  assert.deepEqual(calls[0].argv.slice(3), ['-coverpkg=./...', './billing']);
  for (const t of tests) {
    assert.equal(got.get(t.id).ok, true);
    assert.deepEqual(got.get(t.id).covers, [{ file: 'svc/billing/billing.go', methods: [] }, { file: 'svc/util/u.go', methods: [] }]);
    assert.equal(got.get(t.id).durationMs, 150);
  }
  const missing = await go.collect({ project, tests, root, config: {}, run: async () => ({ notFound: true }), tmp: tmpDir() });
  assert.match(missing.get(tests[0].id).warning, /go não encontrado/);
});

test('rust/java/php/ruby collect: sem cobertura → heurístico com aviso', async () => {
  for (const m of [rust, java, php, ruby]) {
    const got = await m.collect({ project: { id: `${m.id}:.` }, tests: [{ id: 'x' }], root: '.', config: {}, run: async () => { throw new Error('não deve rodar'); }, tmp: '.' });
    assert.deepEqual(got.get('x'), {
      covers: [], durationMs: 0, ok: false, warning: `cobertura de ${m.id} não suportada sem configurar o projeto; usando o heurístico`,
    });
  }
});

test('toolVersions: python/coverage/go via run injetável; sem projeto → {}', async () => {
  const root = tree(PY);
  const projects = python.detect(root);
  assert.deepEqual(await python.toolVersions({ projects, root, run: fakePythonRun(root, []) }), { python: '3.12.4', coverage: '7.6.1' });
  assert.deepEqual(await python.toolVersions({ projects: [], root, run: fakePythonRun(root, []) }), {});
  const goRun = async () => ({ code: 0, stdout: 'go version go1.22.5 windows/amd64\n', stderr: '' });
  assert.deepEqual(await go.toolVersions({ projects: [{ root: '.' }], root, run: goRun }), { go: '1.22.5' });
  assert.deepEqual(await go.toolVersions({ projects: [{ root: '.' }], root, run: async () => ({ notFound: true }) }), {});
});

test('parsers: coverage json e coverprofile inválidos lançam com mensagem', () => {
  assert.throws(() => parseCoveragePy('{', { root: '/r', projectDir: '/r' }), /coverage\.py inválido/);
  assert.throws(() => parseCoveragePy('{"x":1}', { root: '/r', projectDir: '/r' }), /sem "files"/);
  assert.throws(() => parseCoverprofile('acme/a.go:1.1,2.2 1 1', { modulePath: 'acme', root: '/r' }), /mode:/);
});

test('build: python (cobertura) + ruby (heurístico) num testmap v1 válido', async () => {
  const root = tree({
    ...PY,
    'rb/Gemfile': '',
    'rb/lib/billing.rb': 'module Billing\n  def self.refund(n)\n    n\n  end\nend\n',
    'rb/spec/billing_spec.rb': "RSpec.describe Billing do\n  it { expect(Billing.refund(1)).to eq 1 }\nend\n",
  });
  const r = await buildTestmap({ root, config: {}, run: fakePythonRun(root, []), now: new Date('2026-12-01T00:00:00Z') });
  assert.ok(r.testmap, r.warnings.join('\n'));
  assert.deepEqual(validateTestmap(r.testmap), { ok: true, errors: [] });
  const by = Object.fromEntries(r.testmap.tests.map((t) => [t.id, t]));
  assert.equal(by['python:svc/tests/test_billing.py'].source, 'coverage');
  assert.deepEqual(by['python:svc/tests/test_billing.py'].covers, [{ file: 'svc/app/billing.py', methods: ['charge_card'] }]);
  assert.equal(by['ruby:rb/spec/billing_spec.rb'].source, 'heuristic');
  assert.deepEqual(by['ruby:rb/spec/billing_spec.rb'].covers, [{ file: 'rb/lib/billing.rb', methods: [] }]);
  assert.ok(r.warnings.includes('cobertura de ruby não suportada sem configurar o projeto; usando o heurístico'));
  assert.equal(r.testmap.tools.python, '3.12.4');
  assert.equal(r.testmap.tools.coverage, '7.6.1');
  assert.deepEqual(r.testmap.projects.map((p) => p.stack).sort(), ['python', 'ruby']);
});
