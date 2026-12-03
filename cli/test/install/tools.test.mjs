import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkTools, installTool, splitCommand, compareVersions } from '../../src/install/tools.mjs';
import { createRunner } from '../../src/lib/exec.mjs';
import { fakeRunner } from '../helpers/fake-runner.mjs';

const tool = (over = {}) => ({
  name: 'rtk', check: 'rtk --version', pin: '0.42.3', optional: false,
  install: { win: 'winget install rtk-ai.rtk', unix: 'cargo install rtk' }, ...over,
});
const man = (...tools) => ({ tools });
const ok = (stdout) => ({ code: 0, stdout });

test('check ok extrai versão', async () => {
  const [r] = await checkTools(man(tool()), fakeRunner({ 'rtk --version': ok('rtk 0.42.3\n') }), { os: 'win' });
  assert.equal(r.ok, true);
  assert.equal(r.version, '0.42.3');
});

test('versão acima do pin ok; pre-release ignorado', async () => {
  const [a] = await checkTools(man(tool({ pin: '1.6.2.dev0', name: 'serena', check: 'serena --version' })),
    fakeRunner({ 'serena --version': ok('Serena 1.6.2.dev0') }), { os: 'unix' });
  assert.equal(a.ok, true);
  const [b] = await checkTools(man(tool()), fakeRunner({ 'rtk --version': ok('rtk 0.43.0') }), { os: 'unix' });
  assert.equal(b.ok, true);
});

test('notFound: ok false com installCmd do SO', async () => {
  const w = (await checkTools(man(tool()), fakeRunner({}), { os: 'win' }))[0];
  assert.equal(w.ok, false);
  assert.equal(w.installCmd, 'winget install rtk-ai.rtk');
  const u = (await checkTools(man(tool()), fakeRunner({}), { os: 'unix' }))[0];
  assert.equal(u.installCmd, 'cargo install rtk');
});

test('install any serve a qualquer SO', async () => {
  const t = tool({ install: { any: 'uv tool install x' } });
  const [r] = await checkTools(man(t), fakeRunner({}), { os: 'win' });
  assert.equal(r.installCmd, 'uv tool install x');
});

test('opcional ausente', async () => {
  const [r] = await checkTools(man(tool({ optional: true })), fakeRunner({}), { os: 'win' });
  assert.equal(r.ok, false);
  assert.equal(r.optional, true);
});

test('versão abaixo do pin: ok false com expected', async () => {
  const [r] = await checkTools(man(tool()), fakeRunner({ 'rtk --version': ok('rtk 0.41.9') }), { os: 'win' });
  assert.equal(r.ok, false);
  assert.equal(r.version, '0.41.9');
  assert.equal(r.expected, '0.42.3');
});

test('código de saída != 0 => não ok', async () => {
  const [r] = await checkTools(man(tool()), fakeRunner({ 'rtk --version': { code: 1, stderr: 'boom' } }), { os: 'win' });
  assert.equal(r.ok, false);
});

test('install null e pin null: informativo, não roda check', async () => {
  const runner = fakeRunner({});
  const t = { name: 'ccusage', check: 'npx -y ccusage@1 --version', install: null, pin: null, pinPending: 'x' };
  const [r] = await checkTools(man(t), runner, { os: 'win' });
  assert.equal(r.ok, true);
  assert.equal(r.skipped, true);
  assert.deepEqual(runner.calls, []);
});

test('installTool: recusa não executa', async () => {
  const runner = fakeRunner({});
  assert.deepEqual(await installTool(tool(), runner, { confirm: async () => false, os: 'win' }), { ok: false, reason: 'declined' });
  assert.deepEqual(runner.calls, []);
});

test('installTool: confirma e executa cmd+args', async () => {
  const runner = fakeRunner({ 'winget install rtk-ai.rtk': { code: 0 } });
  assert.deepEqual(await installTool(tool(), runner, { confirm: async () => true, os: 'win' }), { ok: true });
  assert.deepEqual(runner.calls, ['winget install rtk-ai.rtk']);
});

test('installTool: reasons notFound, timeout, exit', async () => {
  const run = (table) => installTool(tool(), fakeRunner(table), { confirm: async () => true, os: 'win' });
  assert.deepEqual(await run({}), { ok: false, reason: 'notFound' });
  assert.deepEqual(await run({ winget: { code: null, timedOut: true } }), { ok: false, reason: 'timeout' });
  assert.deepEqual(await run({ winget: { code: 3, stderr: '\nboom\nmore' } }), { ok: false, reason: 'exit 3: boom' });
});

test('installTool: pipe usa shell da plataforma', async () => {
  const t = tool({ install: { unix: 'curl -LsSf https://x.test/i.sh | sh' } });
  const runner = fakeRunner({ sh: { code: 0 } });
  await installTool(t, runner, { confirm: async () => true, os: 'unix' });
  assert.deepEqual(runner.calls, ['sh -c curl -LsSf https://x.test/i.sh | sh']);
  const w = tool({ install: { win: 'a | b' } });
  const r2 = fakeRunner({ pwsh: { code: 0 } });
  await installTool(w, r2, { confirm: async () => true, os: 'win' });
  assert.deepEqual(r2.calls, ['pwsh -Command a | b']);
});

test('installTool: sem install para o SO => false', async () => {
  const r = await installTool(tool({ install: null }), fakeRunner({}), { confirm: async () => true, os: 'win' });
  assert.equal(r.ok, false);
});

test('splitCommand respeita aspas', () => {
  assert.deepEqual(splitCommand(`a "b c" d'e f' g`), ['a', 'b c', 'de f', 'g']);
});

test('compareVersions numérico', () => {
  assert.ok(compareVersions('0.10.0', '0.9.9') > 0);
  assert.equal(compareVersions('1.6.2.dev0', '1.6.2'), 0);
  assert.ok(compareVersions('0.42.3', '0.42.4') < 0);
});

test('runner real: node --version', async () => {
  const r = await createRunner().run('node', ['--version']);
  assert.equal(r.code, 0);
  assert.equal(r.notFound, false);
  assert.match(r.stdout, /^v\d+\./);
});

test('runner real: inexistente => notFound', async () => {
  const r = await createRunner().run('acme-nao-existe-xyz', []);
  assert.equal(r.notFound, true);
  assert.equal(r.code, null);
});

// Achados do Windows Sandbox: winget grava o PATH novo só no registro e uv/rtk caem em ~/.local/bin;
// sem recarregar, a ferramenta seguinte (uv tool install serena) dá notFound no mesmo install.
test('refreshedPath (win): junta Path de máquina e usuário do registro, expande %VAR%, sem duplicar', async () => {
  const { refreshedPath } = await import('../../src/install/tools.mjs');
  const reg = (key, value) => ok(['', key, `    Path    REG_EXPAND_SZ    ${value}`, ''].join('\r\n'));
  const r = fakeRunner({
    [String.raw`reg query HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment /v Path`]:
      reg(String.raw`HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\Session Manager\Environment`, 'C:\\Windows;C:\\Program Files\\nodejs\\'),
    [String.raw`reg query HKCU\Environment /v Path`]: reg(String.raw`HKEY_CURRENT_USER\Environment`, String.raw`%USERPROFILE%\.local\bin;C:\windows`),
  });
  const env = { Path: String.raw`C:\Windows;C:\old`, USERPROFILE: String.raw`C:\Users\Acme` };
  const p = await refreshedPath(r, { os: 'win32', env, home: env.USERPROFILE });
  assert.equal(p, String.raw`C:\Windows;C:\old;C:\Program Files\nodejs\;C:\Users\Acme\.local\bin`);
});

test('refreshedPath (unix): acrescenta ~/.local/bin e ~/.cargo/bin que faltam', async () => {
  const { refreshedPath } = await import('../../src/install/tools.mjs');
  const p = await refreshedPath(fakeRunner({}), { os: 'linux', env: { PATH: '/usr/bin:/opt/acme/.local/bin' }, home: '/opt/acme' });
  assert.equal(p, '/usr/bin:/opt/acme/.local/bin:/opt/acme/.cargo/bin');
});

test('installTool: sem stderr, motivo da falha vem do stdout (winget escreve lá)', async () => {
  const r = await installTool(tool(), fakeRunner({ winget: { code: 5, stdout: '\nSource agreements not accepted\n' } }), { confirm: () => true, os: 'win' });
  assert.equal(r.reason, 'exit 5: Source agreements not accepted');
});

test('installTool: motivo prefere a linha de erro ao progresso do uv', async () => {
  const stderr = 'Downloading cpython-3.15.2 (23.7MiB)\nResolved 30 packages\n  × Failed to build `tiktoken==0.12.0`\nhint: Build failures usually indicate a problem\n';
  const r = await installTool(tool({ install: { any: 'uv tool install x' } }), fakeRunner({ uv: { code: 1, stderr } }), { confirm: () => true, os: 'win' });
  assert.equal(r.reason, 'exit 1: × Failed to build `tiktoken==0.12.0`');
});
