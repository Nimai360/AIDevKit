import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run, id, order } from '../../src/init/steps/index.mjs';
import { loadSteps } from '../../src/init/registry.mjs';
import { makeProject, tmpDir } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKES = path.join(HERE, '..', 'fixtures', 'fake-adapters');
const home = tmpDir('acme-home-');
const ctxOf = (root, { stacks = ['fake'], dryRun = false } = {}) => ({ root, stacks, adaptersDir: FAKES, flags: { dryRun, home } });
const projectFake = () => makeProject({ files: { 'x.fake': 'a' } });
const merged = (root) => path.join(root, '.aidevkit', 'graph.merged.json');

test('metadados', () => { assert.equal(id, 'index'); assert.equal(order, 70); });

test('sem adapter: nada escrito', async () => {
  const root = projectFake();
  const o = await run(ctxOf(root, { stacks: ['python'] }));
  assert.deepEqual([o.level, o.action], ['ok', 'index']);
  assert.match(o.detail, /sem adapter/);
  assert.ok(!fs.existsSync(path.join(root, '.aidevkit')));
});

test('dry-run: warn e sem .aidevkit/', async () => {
  const root = projectFake();
  const o = await run(ctxOf(root, { dryRun: true }));
  assert.deepEqual([o.level, o.detail], ['warn', 'dry-run']);
  assert.ok(!fs.existsSync(path.join(root, '.aidevkit')));
});

test('executa: grafo mesclado existe', async () => {
  const root = projectFake();
  const o = await run(ctxOf(root));
  assert.equal(o.level, 'ok');
  assert.ok(fs.existsSync(merged(root)));
});

test('adapter que falha não derruba (warn)', async () => {
  const root = projectFake();
  process.env.FAKE_EXIT = '1';
  try {
    const o = await run(ctxOf(root));
    assert.equal(o.level, 'warn');
  } finally { delete process.env.FAKE_EXIT; }
});

test('registro da Fase 4: index (70) entre gitignore (60) e suggest (80)', async () => {
  const steps = await loadSteps();
  const ids = steps.map((s) => s.id);
  assert.ok(steps.some((s) => s.id === 'index' && s.order === 70));
  assert.ok(ids.indexOf('gitignore') < ids.indexOf('index') && ids.indexOf('index') < ids.indexOf('suggest'));
});
