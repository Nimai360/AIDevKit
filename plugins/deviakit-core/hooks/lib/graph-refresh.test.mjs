import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { findProjectRoot, refreshGraphIfDirty, markerPath } from './graph-refresh.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gr-'));

function dirtyRoot() {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.deviakit', 'state'), { recursive: true });
  fs.writeFileSync(markerPath(root), '2026-11-23T12:00:00.000Z\n');
  return root;
}

// spawnFn espião: grava a chamada e emite `event` (spawn | error ENOENT) no próximo tick.
function spy(event = 'spawn') {
  const calls = [];
  const fn = (...args) => {
    calls.push(args);
    const child = new EventEmitter();
    child.unref = () => { child.unrefCalled = true; };
    setImmediate(() => {
      if (event === 'spawn') child.emit('spawn');
      else child.emit('error', Object.assign(new Error('spawn graphify ENOENT'), { code: 'ENOENT' }));
    });
    return child;
  };
  fn.calls = calls;
  return fn;
}

test('findProjectRoot', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.deviakit'));
  const start = path.join(root, 'src', 'a', 'b');
  fs.mkdirSync(start, { recursive: true });
  assert.equal(findProjectRoot(start), root);
  assert.equal(findProjectRoot(root), root);

  // Sem .deviakit: começa fundo o bastante para não sair do diretório temporário em 8 níveis.
  const bare = path.join(tmp(), ...'123456789'.split(''));
  fs.mkdirSync(bare, { recursive: true });
  assert.equal(findProjectRoot(bare), null);

  // .deviakit a 9 níveis acima → fora do alcance.
  const far = tmp();
  fs.mkdirSync(path.join(far, '.deviakit'));
  const deep = path.join(far, ...'123456789'.split(''));
  fs.mkdirSync(deep, { recursive: true });
  assert.equal(findProjectRoot(deep), null);
  assert.equal(findProjectRoot(path.dirname(deep)), far);
});

test('sem marcador → none, sem spawn', async () => {
  const s = spy();
  assert.equal(await refreshGraphIfDirty(tmp(), { spawnFn: s }), 'none');
  assert.equal(s.calls.length, 0);
});

test('com marcador → started, marcador apagado', async () => {
  const root = dirtyRoot();
  const s = spy();
  assert.equal(await refreshGraphIfDirty(root, { spawnFn: s }), 'started');
  assert.deepEqual(s.calls, [['graphify', ['update', '.'], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true }]]);
  assert.equal(fs.existsSync(markerPath(root)), false);
});

test('graphify ausente → missing', async () => {
  const root = dirtyRoot();
  assert.equal(await refreshGraphIfDirty(root, { spawnFn: spy('enoent') }), 'missing');
  assert.equal(fs.existsSync(markerPath(root)), false);
});

test('spawnFn que lança → error, sem throw', async () => {
  const root = dirtyRoot();
  const r = await refreshGraphIfDirty(root, { spawnFn: () => { throw new Error('boom'); } });
  assert.equal(r, 'error');
});
