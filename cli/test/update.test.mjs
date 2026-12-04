import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main } from '../src/update.mjs';
import { createRunner } from '../src/lib/exec.mjs';
import { git, kitWithOrigin } from './helpers/git-kit.mjs';

const manifestFor = (t) => ({ 'aidevkit.manifest.json': JSON.stringify({ kitVersion: t.slice(1) }) });

// Clone na tag `at` (HEAD destacado, como no README), origin com todas as tags.
function kitAt(at, tags = ['v1.0.0', 'v1.1.0']) {
  const { kit } = kitWithOrigin(tags, manifestFor);
  git(kit, 'checkout', '-q', at);
  return kit;
}

// git de verdade; `node` (install/doctor) só registrado, com o código pedido.
function runner({ install = 0, doctor = 0 } = {}) {
  const real = createRunner();
  const nodeCalls = [];
  return {
    nodeCalls,
    run(cmd, args, opts) {
      if (cmd !== process.execPath) return real.run(cmd, args, opts);
      nodeCalls.push(args.slice(1));
      const code = args[1] === 'install' ? install : doctor;
      return Promise.resolve({ code, stdout: `${args[1]} saída\n`, stderr: '', notFound: false });
    },
  };
}

async function update(kit, argv = [], r = runner()) {
  const out = [];
  const err = [];
  const code = await main(argv, { kitRoot: kit, runner: r, out: (l) => out.push(l), err: (l) => err.push(l) });
  return { code, out: out.join('\n'), err: err.join('\n'), nodeCalls: r.nodeCalls };
}
const head = (kit) => git(kit, 'describe', '--tags', '--exact-match');

test('tag nova: checkout da tag, install --yes e doctor do clone, lembrete do init', async () => {
  const kit = kitAt('v1.0.0');
  const r = await update(kit);
  assert.equal(r.code, 0, r.err);
  assert.equal(head(kit), 'v1.1.0');
  assert.deepEqual(r.nodeCalls, [['install', '--yes'], ['doctor']]);
  assert.match(r.out, /1\.0\.0 → v1\.1\.0/);
  assert.match(r.out, /install saída/);
  assert.match(r.out, /aidevkit init/);
});

test('já na mais nova: não faz checkout nem install', async () => {
  const kit = kitAt('v1.1.0');
  const r = await update(kit);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.nodeCalls, []);
  assert.match(r.out, /já está na versão mais nova \(1\.1\.0\)/);
});

test('--check: só informa, sem checkout nem install', async () => {
  const kit = kitAt('v1.0.0');
  const r = await update(kit, ['--check']);
  assert.equal(r.code, 0, r.err);
  assert.equal(head(kit), 'v1.0.0');
  assert.deepEqual(r.nodeCalls, []);
  assert.match(r.out, /v1\.1\.0 disponível \(atual 1\.0\.0\)/);
});

test('--dry-run: mostra o plano, sem checkout nem install', async () => {
  const kit = kitAt('v1.0.0');
  const r = await update(kit, ['--dry-run']);
  assert.equal(r.code, 0, r.err);
  assert.equal(head(kit), 'v1.0.0');
  assert.deepEqual(r.nodeCalls, []);
  assert.match(r.out, /dry-run/);
});

test('alteração local no clone: aborta antes de mexer', async () => {
  const kit = kitAt('v1.0.0');
  fs.writeFileSync(path.join(kit, 'version.txt'), 'editado\n');
  const r = await update(kit);
  assert.equal(r.code, 1);
  assert.equal(head(kit), 'v1.0.0');
  assert.deepEqual(r.nodeCalls, []);
  assert.match(r.err, /alterações locais/);
});

test('clone num branch (sem tag fixa): pull --ff-only e install', async () => {
  const { kit } = kitWithOrigin(['v1.0.0', 'v1.1.0'], manifestFor);
  git(kit, 'reset', '-q', '--hard', 'v1.0.0');
  git(kit, 'branch', '-q', '-u', 'origin/main');
  const r = await update(kit);
  assert.equal(r.code, 0, r.err);
  assert.equal(head(kit), 'v1.1.0');
  assert.deepEqual(r.nodeCalls.map((a) => a[0]), ['install', 'doctor']);
});

test('clone num branch já em dia: nada a fazer', async () => {
  const { kit } = kitWithOrigin(['v1.0.0'], manifestFor);
  git(kit, 'branch', '-q', '-u', 'origin/main');
  const r = await update(kit);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.nodeCalls, []);
  assert.match(r.out, /em dia/);
});

test('repassa --config-dir, --profile e --skip-deps ao install', async () => {
  const kit = kitAt('v1.0.0');
  const r = await update(kit, ['--config-dir', 'a', '--config-dir', 'b', '--profile', 'minimal', '--skip-deps']);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.nodeCalls[0], ['install', '--yes', '--profile', 'minimal', '--skip-deps', '--config-dir', 'a', '--config-dir', 'b']);
});

test('install falhou: sai 1 e não roda o doctor', async () => {
  const kit = kitAt('v1.0.0');
  const r = await update(kit, [], runner({ install: 1 }));
  assert.equal(r.code, 1);
  assert.deepEqual(r.nodeCalls.map((a) => a[0]), ['install']);
  assert.match(r.err, /install falhou/);
});

test('fetch falhou (sem origin): sai 1 com a causa', async () => {
  const kit = kitAt('v1.0.0');
  git(kit, 'remote', 'remove', 'origin');
  const r = await update(kit);
  assert.equal(r.code, 1);
  assert.match(r.err, /fetch/);
});

test('flag desconhecida: uso e código 2', async () => {
  const r = await update(kitAt('v1.0.0'), ['--nada']);
  assert.equal(r.code, 2);
  assert.match(r.err, /uso: aidevkit update/);
});

test('bin: update está entre os comandos', () => {
  const bin = fileURLToPath(new URL('../bin/aidevkit.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [bin, 'update', '--nada'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /uso: aidevkit update/);
});
