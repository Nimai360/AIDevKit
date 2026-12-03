import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mergeState, readState } from '../src/install/state.mjs';
import { persistState } from '../src/install.mjs';

const SHIM = fileURLToPath(new URL('../../plugins/deviakit-core/bin/deviakit', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'acme shim '));

function fakeKit() {
  const kit = tmp();
  fs.mkdirSync(path.join(kit, 'cli', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(kit, 'cli', 'bin', 'deviakit.mjs'),
    "console.log(JSON.stringify(process.argv.slice(2)));\nprocess.exit(3);\n");
  return kit;
}
function homeWithState(state) {
  const home = tmp();
  fs.mkdirSync(path.join(home, '.claude', 'deviakit'), { recursive: true });
  if (state) fs.writeFileSync(path.join(home, '.claude', 'deviakit', 'install-state.json'), JSON.stringify(state));
  return home;
}
const runShim = (args, env) => spawnSync(process.execPath, [SHIM, ...args], {
  env: { ...process.env, DEVIAKIT_CLI: '', DEVIAKIT_HOME: '', ...env }, encoding: 'utf8',
});

test('mergeState grava kitRoot', () => {
  assert.equal(mergeState(null, { kitVersion: '0.1.0', kitRoot: '/k' }).kitRoot, '/k');
  assert.equal(mergeState({ kitRoot: '/a' }, { kitVersion: '0.1.0' }).kitRoot, '/a');
});

test('persistState grava kitRoot do io', () => {
  const home = tmp();
  persistState({ io: { kitRoot: '/k', now: () => new Date() }, flags: { home }, manifest: { kitVersion: '0.1.0' } }, {});
  assert.equal(readState(path.join(home, '.claude')).kitRoot, '/k');
});

test('shim: encaminha argumentos e exit code', () => {
  const home = homeWithState({ kitRoot: fakeKit() });
  const r = runShim(['doctor', '--json'], { DEVIAKIT_HOME: home });
  assert.equal(r.stdout.trim(), '["doctor","--json"]');
  assert.equal(r.status, 3);
});

test('shim: DEVIAKIT_CLI vence o estado', () => {
  const home = homeWithState({ kitRoot: path.join(tmp(), 'nao-existe') });
  const cli = path.join(fakeKit(), 'cli', 'bin', 'deviakit.mjs');
  const r = runShim(['x'], { DEVIAKIT_HOME: home, DEVIAKIT_CLI: cli });
  assert.equal(r.stdout.trim(), '["x"]');
  assert.equal(r.status, 3);
});

test('shim: argumento com espaço chega inteiro', () => {
  const r = runShim(['a b'], { DEVIAKIT_HOME: homeWithState({ kitRoot: fakeKit() }) });
  assert.equal(r.stdout.trim(), '["a b"]');
});

test('shim: sem estado e sem env', () => {
  const r = runShim(['doctor'], { DEVIAKIT_HOME: homeWithState(null) });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /deviakit install/);
});

test('shim: estado com kitRoot inexistente', () => {
  const missing = path.join(tmp(), 'sem-kit');
  const r = runShim(['doctor'], { DEVIAKIT_HOME: homeWithState({ kitRoot: missing }) });
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes(missing), r.stderr);
});

test('shim: roda como CommonJS (cópia do plugin sem package.json)', () => {
  const dir = tmp();
  const copy = path.join(dir, 'deviakit');
  fs.copyFileSync(SHIM, copy);
  const r = spawnSync(process.execPath, [copy, 'x'], {
    env: { ...process.env, DEVIAKIT_HOME: '', DEVIAKIT_CLI: path.join(fakeKit(), 'cli', 'bin', 'deviakit.mjs') }, encoding: 'utf8',
  });
  assert.equal(r.stdout.trim(), '["x"]');
  assert.equal(r.status, 3);
});
