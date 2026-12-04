import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { git, kitWithOrigin } from '../../../../cli/test/helpers/git-kit.mjs';
import { cmpVersion, latestTag, readCache, writeCache, updateNotice, checkRemote, cachePath, runWorker } from './update-check.mjs';

const tmp = (p = 'acme-upd-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const HOUR = 3600 * 1000;
const NOW = Date.parse('2026-12-04T12:00:00Z');

function configDir({ kitVersion = '1.0.0', cache } = {}) {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'aidevkit'), { recursive: true });
  if (kitVersion) fs.writeFileSync(path.join(dir, 'aidevkit', 'install-state.json'), JSON.stringify({ kitVersion, kitRoot: '/k' }));
  if (cache) fs.writeFileSync(cachePath(dir), JSON.stringify(cache));
  return dir;
}

test('cmpVersion: semver numérico, não lexical', () => {
  assert.equal(cmpVersion('1.10.0', '1.9.9'), 1);
  assert.equal(cmpVersion('v1.0.0', '1.0.0'), 0);
  assert.equal(cmpVersion('0.9.0', '1.0.0'), -1);
});

test('latestTag: lê saída de ls-remote e de tag -l, ignora não-semver e pré-release', () => {
  const lsRemote = [
    'aaa\trefs/tags/v0.9.0', 'bbb\trefs/tags/v1.10.0', 'ccc\trefs/tags/v1.9.0',
    'ddd\trefs/tags/v2.0.0-rc.1', 'eee\trefs/tags/nightly',
  ].join('\n');
  assert.deepEqual(latestTag(lsRemote), { tag: 'v1.10.0', version: '1.10.0' });
  assert.deepEqual(latestTag('v0.9.0\r\nv1.0.0\r\n'), { tag: 'v1.0.0', version: '1.0.0' });
  assert.equal(latestTag(''), null);
  assert.equal(latestTag(null), null);
});

test('updateNotice: cache fresco com versão nova → linha de aviso, sem disparar worker', () => {
  const dir = configDir({ cache: { checkedAt: NOW - HOUR, latest: 'v1.1.0' } });
  let spawned = 0;
  const line = updateNotice({ configDir: dir, now: () => NOW, spawnWorker: () => { spawned++; } });
  assert.equal(line, 'atualização: v1.1.0 disponível (instalada 1.0.0) — `aidevkit update`');
  assert.equal(spawned, 0);
});

test('updateNotice: versão instalada igual ou maior → sem aviso', () => {
  for (const latest of ['v1.0.0', 'v0.9.0']) {
    const dir = configDir({ cache: { checkedAt: NOW, latest } });
    assert.equal(updateNotice({ configDir: dir, now: () => NOW, spawnWorker: () => {} }), null);
  }
});

test('updateNotice: cache velho → dispara worker uma vez e marca a tentativa', () => {
  const dir = configDir({ cache: { checkedAt: NOW - 25 * HOUR, latest: 'v1.1.0' } });
  const calls = [];
  const spawnWorker = (d) => calls.push(d);
  // Usa o valor antigo do cache enquanto o worker atualiza em segundo plano.
  assert.match(updateNotice({ configDir: dir, now: () => NOW, spawnWorker }), /v1\.1\.0/);
  assert.deepEqual(calls, [dir]);
  assert.equal(readCache(dir).attemptAt, NOW);
  // Segunda sessão logo depois (worker offline não gravou checkedAt): não dispara de novo.
  updateNotice({ configDir: dir, now: () => NOW + 60000, spawnWorker });
  assert.equal(calls.length, 1);
});

test('updateNotice: sem cache → dispara worker, sem aviso', () => {
  const dir = configDir();
  const calls = [];
  assert.equal(updateNotice({ configDir: dir, now: () => NOW, spawnWorker: (d) => calls.push(d) }), null);
  assert.equal(calls.length, 1);
});

test('updateNotice: intervalHours vem do chamador', () => {
  const dir = configDir({ cache: { checkedAt: NOW - 2 * HOUR, latest: 'v1.0.0' } });
  const calls = [];
  updateNotice({ configDir: dir, now: () => NOW, intervalHours: 1, spawnWorker: (d) => calls.push(d) });
  assert.equal(calls.length, 1);
});

test('updateNotice: sem install-state → null e não dispara (kit não instalado)', () => {
  const dir = configDir({ kitVersion: null });
  let spawned = 0;
  assert.equal(updateNotice({ configDir: dir, now: () => NOW, spawnWorker: () => { spawned++; } }), null);
  assert.equal(spawned, 0);
});

test('updateNotice: cache corrompido não lança', () => {
  const dir = configDir();
  fs.writeFileSync(cachePath(dir), '{ruim');
  assert.equal(updateNotice({ configDir: dir, now: () => NOW, spawnWorker: () => {} }), null);
});

test('writeCache/readCache: ida e volta', () => {
  const dir = configDir();
  writeCache(dir, { checkedAt: 1, latest: 'v1.0.0' });
  assert.deepEqual(readCache(dir), { checkedAt: 1, latest: 'v1.0.0' });
});

// git real: origin = repositório bare local com tags; sem rede.
test('checkRemote: maior tag semver do origin via git ls-remote', async () => {
  const { kit } = kitWithOrigin(['v1.0.0', 'v1.2.0', 'v1.10.0']);
  assert.deepEqual(await checkRemote(kit), { tag: 'v1.10.0', version: '1.10.0' });
});

test('checkRemote: clone sem origin → null', async () => {
  const kit = tmp('acme-noorigin-');
  git(kit, 'init', '-q');
  assert.equal(await checkRemote(kit), null);
});

test('runWorker: sucesso grava checkedAt e latest; falha mantém o latest anterior', async () => {
  const dir = configDir({ cache: { attemptAt: NOW, latest: 'v1.0.0', checkedAt: 5 } });
  await runWorker(dir, { now: () => NOW, check: async () => ({ tag: 'v1.2.0', version: '1.2.0' }) });
  assert.deepEqual(readCache(dir), { attemptAt: NOW, checkedAt: NOW, latest: 'v1.2.0' });
  await runWorker(dir, { now: () => NOW + 1, check: async () => null });
  assert.deepEqual(readCache(dir), { attemptAt: NOW, checkedAt: NOW, latest: 'v1.2.0' });
});

test('worker (processo): lê kitRoot do install-state e grava o cache com a tag do origin', () => {
  const { kit } = kitWithOrigin(['v1.0.0', 'v1.3.0']);
  const dir = configDir();
  fs.writeFileSync(path.join(dir, 'aidevkit', 'install-state.json'), JSON.stringify({ kitVersion: '1.0.0', kitRoot: kit }));
  const worker = fileURLToPath(new URL('../update-check-worker.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [worker, dir], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readCache(dir).latest, 'v1.3.0');
  assert.equal(updateNotice({ configDir: dir, spawnWorker: () => {} }), 'atualização: v1.3.0 disponível (instalada 1.0.0) — `aidevkit update`');
});
