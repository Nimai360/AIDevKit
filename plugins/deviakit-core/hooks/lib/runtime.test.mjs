import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'hook-fixture.mjs');

function run(mode, stdin, { home, env = {} } = {}) {
  home ??= fs.mkdtempSync(path.join(os.tmpdir(), 'dk-rt-'));
  const r = spawnSync(process.execPath, [FIXTURE], {
    input: stdin, encoding: 'utf8',
    env: { ...process.env, DEVIAKIT_HOME: home, FIXTURE_MODE: mode, ...env },
  });
  const logFile = path.join(home, '.claude', 'deviakit', 'logs', 'hooks.log');
  const log = fs.existsSync(logFile)
    ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : [];
  return { ...r, home, log, logFile };
}
const payload = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: 'secret-token-123' }, cwd: os.tmpdir(), session_id: 's1' });

test('allow → stdout vazio, exit 0, sem log', () => {
  const r = run('allow', payload);
  assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.deepEqual(r.log, []);
});

test('JSON inválido → allow (stdout vazio) + log error', () => {
  const r = run('allow', '{nope');
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  assert.equal(r.log.length, 1);
  assert.equal(r.log[0].decision, 'error'); assert.equal(r.log[0].hook, 'fixture-hook');
  assert.ok(r.log[0].ts);
});

test('handler lança → allow + log error', () => {
  const r = run('throw', payload);
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  assert.equal(r.log[0].decision, 'error'); assert.match(r.log[0].reason, /boom/);
});

test('handler excede timeoutMs (segurando o event loop) → allow rápido', () => {
  const t0 = Date.now();
  const r = run('hang', payload, { env: { FIXTURE_TIMEOUT_MS: '300' } });
  assert.ok(Date.now() - t0 < 2000);
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  assert.equal(r.log[0].decision, 'error'); assert.match(r.log[0].reason, /timeout/);
});

test('stdin nunca fecha → watchdog: exit 0, stdout vazio, < 2 s', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-rt-'));
  const t0 = Date.now();
  const child = spawn(process.execPath, [FIXTURE], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, DEVIAKIT_HOME: home, FIXTURE_MODE: 'allow', FIXTURE_TIMEOUT_MS: '300' },
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  const code = await new Promise((res) => child.on('close', res));
  assert.equal(code, 0); assert.equal(out, '');
  assert.ok(Date.now() - t0 < 2000);
  const log = fs.readFileSync(path.join(home, '.claude', 'deviakit', 'logs', 'hooks.log'), 'utf8');
  assert.match(log, /watchdog/);
});

test('deny → permissionDecision deny com reason; log sem tool_input', () => {
  const r = run('deny', payload);
  assert.equal(r.status, 0);
  assert.deepEqual(JSON.parse(r.stdout), { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'bloqueado por teste' } });
  assert.equal(r.log[0].decision, 'deny'); assert.equal(r.log[0].event, 'PreToolUse');
  assert.equal(r.log[0].reason, 'bloqueado por teste');
  assert.ok(!fs.readFileSync(r.logFile, 'utf8').includes('secret-token-123'));
});

test('ask → permissionDecision ask', () => {
  assert.equal(JSON.parse(run('ask', payload).stdout).hookSpecificOutput.permissionDecision, 'ask');
});

test('context → additionalContext com hookEventName do payload; ctx.config disponível', () => {
  const p = JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd: os.tmpdir() });
  const r = run('context', p);
  assert.deepEqual(JSON.parse(r.stdout), { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: 'ctx 300' } });
  assert.equal(r.log[0].decision, 'context');
});

test('log > 1 MB rotaciona', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-rt-'));
  const dir = path.join(home, '.claude', 'deviakit', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'hooks.log'), 'x'.repeat(1048577));
  const r = run('deny', payload, { home });
  assert.equal(r.status, 0);
  assert.equal(fs.statSync(path.join(dir, 'hooks.log.1')).size, 1048577);
  assert.equal(r.log.length, 1);
});

test('falha de log não quebra o hook (fail-open)', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-rt-'));
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'deviakit'), 'arquivo, não diretório');
  const r = run('deny', payload, { home });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
});

const stopPayload = JSON.stringify({ hook_event_name: 'Stop', cwd: os.tmpdir(), session_id: 's1' });

test('block → decision/reason no topo', () => {
  const r = run('block', stopPayload);
  assert.equal(r.status, 0);
  assert.deepEqual(JSON.parse(r.stdout), { decision: 'block', reason: 'falhou X' });
  assert.equal(r.log.length, 1);
  const { ts, event, ...rest } = r.log[0];
  assert.ok(ts); assert.equal(event, 'Stop');
  assert.deepEqual(rest, { decision: 'block', reason: 'falhou X', hook: 'fixture-hook' });
});

test('allow com message → systemMessage', () => {
  const r = run('allowMessage', stopPayload);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '{"systemMessage":"aviso X"}');
  assert.deepEqual(r.log, []);
});

test('allow com log → linha allow com extras', () => {
  const r = run('allowLog', stopPayload);
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  assert.equal(r.log.length, 1);
  assert.equal(r.log[0].decision, 'allow');
  assert.equal(r.log[0].outcome, 'pass');
  assert.equal(r.log[0].round, 1);
});

test('runtime warn → systemMessage + additionalContext, sem permissionDecision, log warn', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-rt-'));
  const runtimeUrl = new URL('./runtime.mjs', import.meta.url).href;
  const hook = path.join(home, 'warn-hook.mjs');
  fs.writeFileSync(hook,
    `import { runHook } from ${JSON.stringify(runtimeUrl)};\n` +
    `await runHook('warn-hook', () => ({ decision: 'warn', reason: 'motivo' }));\n`);
  const r = spawnSync(process.execPath, [hook], {
    input: payload, encoding: 'utf8', env: { ...process.env, DEVIAKIT_HOME: home },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { systemMessage: 'motivo', hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: 'motivo' } });
  assert.doesNotMatch(r.stdout, /"permissionDecision"/);
  const logFile = path.join(home, '.claude', 'deviakit', 'logs', 'hooks.log');
  const log = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(log.length, 1);
  assert.equal(log[0].decision, 'warn');
  assert.equal(log[0].reason, 'motivo');
});

test('log extra não sobrescreve campos base', () => {
  const r = run('denyLog', payload);
  assert.equal(r.log.length, 1);
  assert.equal(r.log[0].decision, 'deny');
  assert.equal(r.log[0].hook, 'fixture-hook');
  assert.equal(r.log[0].extra, 1);
});

// --- Fase 9: pasta da sessão via CLAUDE_CONFIG_DIR ---
function cleanEnv() {
  const e = { ...process.env };
  delete e.CLAUDE_CONFIG_DIR; delete e.DEVIAKIT_HOME; delete e.CLAUDE_CODE_PLUGIN_CACHE_DIR;
  return e;
}

test('CLAUDE_CONFIG_DIR (sem DEVIAKIT_HOME) → log em <dir>/deviakit/logs', () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-rt9-'));
  const dir = path.join(t, '.claude-acme');
  const r = spawnSync(process.execPath, [FIXTURE], {
    input: '{nope', encoding: 'utf8',
    env: { ...cleanEnv(), HOME: t, USERPROFILE: t, CLAUDE_CONFIG_DIR: dir, FIXTURE_MODE: 'allow' },
  });
  assert.equal(r.status, 0);
  const lines = fs.readFileSync(path.join(dir, 'deviakit', 'logs', 'hooks.log'), 'utf8').trim().split('\n');
  assert.equal(JSON.parse(lines[0]).decision, 'error');
  assert.equal(fs.existsSync(path.join(t, '.claude')), false);
});

test('DEVIAKIT_HOME vence CLAUDE_CONFIG_DIR (FR-013)', () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-rt9-'));
  const dir = path.join(t, '.claude-acme');
  const r = spawnSync(process.execPath, [FIXTURE], {
    input: '{nope', encoding: 'utf8',
    env: { ...cleanEnv(), DEVIAKIT_HOME: t, CLAUDE_CONFIG_DIR: dir, FIXTURE_MODE: 'allow' },
  });
  assert.equal(r.status, 0);
  assert.equal(fs.existsSync(path.join(t, '.claude', 'deviakit', 'logs', 'hooks.log')), true);
  assert.equal(fs.existsSync(dir), false);
});
