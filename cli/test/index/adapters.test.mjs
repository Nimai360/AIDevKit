// T012: descoberta/execução de adapters + cache incremental.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverAdapters, detectAdapters, runAdapter, fingerprint, globToRegExp } from '../../src/index/adapters.mjs';
import { readCache, writeCache } from '../../src/index/cache.mjs';
import { createRunner } from '../../src/lib/exec.mjs';
import { loadConfig } from '../../../plugins/deviakit-core/hooks/lib/config.mjs';

const FAKES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'fake-adapters');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-adp-'));
const cfg = () => loadConfig({ cwd: tmp(), home: tmp() }).config;
const fake = () => discoverAdapters(FAKES)[0];

function withEnv(vars, fn) {
  const old = {};
  for (const [k, v] of Object.entries(vars)) { old[k] = process.env[k]; process.env[k] = v; }
  return Promise.resolve().then(fn).finally(() => {
    for (const k of Object.keys(vars)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; }
  });
}

function rootWithFake() {
  const root = tmp();
  fs.writeFileSync(path.join(root, 'x.fake'), 'a');
  return root;
}

const run = (root, extra = {}) => runAdapter({
  descriptor: fake(), root, config: cfg(), out: path.join(root, '.deviakit', 'state', 'boundaries.fake.json'),
  runner: createRunner(), timeoutMs: 30000, kitHome: tmp(), ...extra,
});

test('descobre por adapter.json', () => {
  const d = discoverAdapters(FAKES);
  assert.equal(d.length, 1);
  assert.equal(d[0].lang, 'fake');
  assert.equal(d[0].dir, path.join(FAKES, 'fake'));
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'quebrado'));
  fs.writeFileSync(path.join(dir, 'quebrado', 'adapter.json'), '{ nope');
  const warnings = [];
  assert.deepEqual(discoverAdapters(dir, { warnings }), []);
  assert.match(warnings.join('\n'), /quebrado/);
});

test('detect', () => {
  assert.deepEqual(detectAdapters(rootWithFake(), [fake()]).map((d) => d.lang), ['fake']);
  assert.deepEqual(detectAdapters(tmp(), [fake()]), []);
});

test('glob', () => {
  assert.ok(globToRegExp('**/*.csproj').test('a/b/c.csproj'));
  assert.ok(globToRegExp('**/*.csproj').test('c.csproj'));
  assert.ok(!globToRegExp('*.sln').test('a/b.sln'));
  assert.ok(globToRegExp('**/bin/**').test('src/bin/x.dll'));
  assert.ok(globToRegExp('.git/**').test('.git/HEAD'));
});

test('run real com fake-adapter', async () => {
  const r = await run(rootWithFake());
  assert.equal(r.status, 'ok', r.warnings.join('\n'));
  assert.equal(r.doc.lang, 'fake');
  assert.ok(r.warnings.some((w) => w.includes('adapter falso')));
});

test('saída inválida', () => withEnv({ FAKE_INVALID: '1' }, async () => {
  const r = await run(rootWithFake());
  assert.equal(r.status, 'failed');
  assert.match(r.warnings.join('\n'), /edges\[0\]\.kind/);
}));

test('exit 3', () => withEnv({ FAKE_EXIT: '3' }, async () => {
  const r = await run(rootWithFake());
  assert.equal(r.status, 'failed');
  assert.match(r.warnings.join('\n'), /rode fake restore em projeto\.fake/);
}));

test('requires ausente', async () => {
  const descriptor = { ...fake(), requires: { cmd: 'nao-existe-xyz', versionArgs: ['--version'] } };
  const r = await run(rootWithFake(), { descriptor });
  assert.equal(r.status, 'skipped');
  assert.match(r.warnings.join('\n'), /nao-existe-xyz/);
  const p = await run(rootWithFake(), { descriptor: { ...fake(), requires: { path: '${ADAPTER_DIR}/node_modules/nada' } } });
  assert.equal(p.status, 'skipped');
});

test('fingerprint estável e sensível', () => {
  const root = rootWithFake();
  fs.mkdirSync(path.join(root, 'ignored'));
  fs.writeFileSync(path.join(root, 'ignored', 'y.fake'), 'b');
  const { inputs, exclude } = fake();
  const a = fingerprint(root, inputs, exclude);
  assert.equal(fingerprint(root, inputs, exclude), a);
  fs.writeFileSync(path.join(root, 'ignored', 'y.fake'), 'bbbb');
  assert.equal(fingerprint(root, inputs, exclude), a, 'arquivo em exclude não muda');
  const future = new Date(Date.now() + 60000);
  fs.utimesSync(path.join(root, 'x.fake'), future, future);
  assert.notEqual(fingerprint(root, inputs, exclude), a);
});

test('cache lê e grava', () => {
  const root = tmp();
  assert.deepEqual(readCache(root), { version: 1, adapters: {}, merge: null });
  writeCache(root, { version: 1, adapters: { fake: { fingerprint: 'f', outputSha1: 'o' } }, merge: null });
  assert.equal(readCache(root).adapters.fake.fingerprint, 'f');
  fs.writeFileSync(path.join(root, '.deviakit', 'state', 'index-cache.json'), '{quebrado');
  assert.deepEqual(readCache(root).adapters, {});
});
