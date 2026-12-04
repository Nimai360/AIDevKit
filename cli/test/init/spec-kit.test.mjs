import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ensureSpecKit } from '../../src/init/spec-kit.mjs';
import { loadManifest } from '../../src/lib/manifest.mjs';
import { createRunner } from '../../src/lib/exec.mjs';
import { fakeRunner } from '../helpers/fake-runner.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const manifest = loadManifest(KIT_ROOT);
const INIT = 'specify init --here --force --non-interactive --integration claude --script';

function tmp(t, prefix = 'dk-speckit-') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

// fakeRunner + registro das opções de cada chamada (o helper compartilhado não as guarda).
function spyRunner(table) {
  const inner = fakeRunner(table);
  const callOpts = [];
  return {
    calls: inner.calls,
    callOpts,
    run(cmd, args = [], opts = {}) {
      callOpts.push(opts);
      return inner.run(cmd, args, opts);
    },
  };
}

test('instala sem .specify (win32 => ps, linux => sh)', async (t) => {
  const root = tmp(t);
  const win = spyRunner({ specify: {} });
  const r = await ensureSpecKit({ root, runner: win, manifest, os: 'win32' });
  assert.deepEqual(win.calls, [`${INIT} ps`]);
  assert.equal(r.status, 'installed');
  assert.equal(r.nextStep, 'constitution');
  assert.equal(r.id, 'spec-kit');

  const lin = spyRunner({ specify: {} });
  await ensureSpecKit({ root, runner: lin, manifest, os: 'linux' });
  assert.deepEqual(lin.calls, [`${INIT} sh`]);
});

test('presente: não roda nada', async (t) => {
  const root = tmp(t);
  fs.mkdirSync(path.join(root, '.specify'));
  const runner = spyRunner({ specify: {} });
  const r = await ensureSpecKit({ root, runner, manifest, os: 'linux' });
  assert.deepEqual(runner.calls, []);
  assert.equal(r.status, 'present');
});

test('.specify como arquivo não conta como presente', async (t) => {
  const root = tmp(t);
  fs.writeFileSync(path.join(root, '.specify'), 'x');
  const runner = spyRunner({ specify: {} });
  const r = await ensureSpecKit({ root, runner, manifest, os: 'linux' });
  assert.equal(r.status, 'installed');
});

test('specify ausente: skipped com o comando de instalação do manifest', async (t) => {
  const root = tmp(t);
  const r = await ensureSpecKit({ root, runner: spyRunner({}), manifest, os: 'linux' });
  assert.equal(r.status, 'skipped');
  assert.ok(r.message.includes('uv tool install specify-cli --from git+https://github.com/github/spec-kit.git@v1.4.3'), r.message);
});

test('init falhou: failed com a 1ª linha do stderr, sem lançar', async (t) => {
  const root = tmp(t);
  const r = await ensureSpecKit({ root, runner: spyRunner({ specify: { code: 1, stderr: 'erro x\nmais\n' } }), manifest, os: 'linux' });
  assert.equal(r.status, 'failed');
  assert.ok(r.message.includes('erro x'));
  assert.ok(!r.message.includes('mais'));
});

test('timeout do specify: failed', async (t) => {
  const root = tmp(t);
  const r = await ensureSpecKit({ root, runner: spyRunner({ specify: { code: null, timedOut: true, stderr: '\ntimeout' } }), manifest, os: 'linux' });
  assert.equal(r.status, 'failed');
});

test('dry-run', async (t) => {
  const root = tmp(t);
  const runner = spyRunner({ specify: {} });
  const r = await ensureSpecKit({ root, runner, manifest, os: 'linux', dryRun: true });
  assert.equal(r.status, 'dry-run');
  assert.deepEqual(runner.calls, []);
});

test('cwd repassado ao runner', async (t) => {
  const root = tmp(t);
  const runner = spyRunner({ specify: {} });
  await ensureSpecKit({ root, runner, manifest, os: 'linux' });
  assert.equal(runner.callOpts[0].cwd, root);
  assert.equal(runner.callOpts[0].timeoutMs, 120000);
});

test('real', { timeout: 150000 }, (t) => {
  if (process.env.AIDEVKIT_TOOLCHAIN_TESTS !== '1') return t.skip('AIDEVKIT_TOOLCHAIN_TESTS != 1');
  const v = spawnSync('specify', ['--version'], { shell: process.platform === 'win32' });
  if (v.error || v.status !== 0) return t.skip('specify ausente');
  return realInit(t);
});

async function realInit(t) {
  const root = tmp(t, 'dk-speckit-real-');
  const git = spawnSync('git', ['init', '-q'], { cwd: root });
  assert.equal(git.status, 0);
  const seed = {
    '.claude/settings.json': '{"model":"Acme"}\n',
    'CLAUDE.md': '# Acme\n',
    '.gitignore': 'Acme\n',
    '.mcp.json': '{"mcpServers":{}}\n',
  };
  for (const [rel, text] of Object.entries(seed)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  // Rede de segurança: se o runner ainda não aceita `cwd`, o `specify` herdaria o cwd do
  // processo (--force no repositório do kit). Entrar no tmp garante o isolamento nos dois casos.
  const before = process.cwd();
  process.chdir(root);
  try {
    const first = await ensureSpecKit({ root, runner: createRunner(), manifest });
    assert.equal(first.status, 'installed', first.message);
    for (const [rel, text] of Object.entries(seed)) assert.equal(fs.readFileSync(path.join(root, rel), 'utf8'), text, rel);
    assert.ok(fs.existsSync(path.join(root, '.specify/memory/constitution.md')) || fs.existsSync(path.join(root, '.specify/templates')));
    assert.ok(fs.existsSync(path.join(root, '.claude/skills/speckit-specify/SKILL.md')));
    const second = await ensureSpecKit({ root, runner: createRunner(), manifest });
    assert.equal(second.status, 'present');
  } finally {
    process.chdir(before);
  }
}
