// doctor `project:testmap` reconhece os manifestos de python, go, rust, java/kotlin, php e ruby (até 3 níveis).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hasTestStack, testmapChecks } from '../src/doctor/testmap-check.mjs';

function tree(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dk-doc-')));
  for (const rel of files) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, '');
  }
  return root;
}

const MANIFESTS = [
  'pyproject.toml', 'setup.py', 'requirements.txt', 'requirements-dev.txt', 'go.mod', 'Cargo.toml',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'composer.json', 'Gemfile',
];

test('hasTestStack: cada manifesto dos stacks novos, até 3 níveis', () => {
  for (const m of MANIFESTS) {
    assert.equal(hasTestStack(tree([m])), true, m);
    assert.equal(hasTestStack(tree([`a/b/c/${m}`])), true, `a/b/c/${m}`);
    assert.equal(hasTestStack(tree([`a/b/c/d/${m}`])), false, `fundo demais: ${m}`);
  }
  assert.equal(hasTestStack(tree(['README.md', 'requirements.md', 'Gemfile.lock.bak'])), false);
});

test('testmapChecks: projeto go sem testmap → warn com a correção', async () => {
  const root = tree(['svc/go.mod', 'svc/a_test.go']);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-doc-home-'));
  const items = await testmapChecks({ cwd: root, configDir: path.join(home, '.claude') });
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'project:testmap');
  assert.equal(items[0].status, 'warn');
  assert.equal(items[0].fix, 'aidevkit index --tests');
});
