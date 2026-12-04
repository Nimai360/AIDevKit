import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, 'session-brief.mjs');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const git = (cwd, ...a) => {
  const r = spawnSync('git', ['-c', `user.email=${'dev'}@${'acme.test'}`, '-c', 'user.name=Acme', '-C', cwd, ...a], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};
function repo(files = 1) {
  const root = tmp('acme-sb-');
  git(root, 'init', '-q', '-b', 'main');
  for (let i = 0; i < files; i++) fs.writeFileSync(path.join(root, `f${i}.txt`), `${i}\n`);
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'init');
  return root;
}
function run(payload, home, raw) {
  const input = raw ?? JSON.stringify(payload);
  const t = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: { ...process.env, AIDEVKIT_HOME: home } });
  r.ms = Number(process.hrtime.bigint() - t) / 1e6;
  const lf = path.join(home, '.claude', 'aidevkit', 'logs', 'hooks.log');
  r.log = fs.existsSync(lf) ? fs.readFileSync(lf, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return r;
}

test('resume em fixture git', () => {
  const root = repo();
  const r = run({ hook_event_name: 'SessionStart', source: 'resume', cwd: root }, tmp('acme-h-'));
  assert.equal(r.status, 0);
  const o = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(o.hookEventName, 'SessionStart');
  assert.ok(o.additionalContext.startsWith('AIDEVKIT brief (resume)'));
});

test('stdin inválido: stdout vazio, exit 0, log de erro', () => {
  const r = run(null, tmp('acme-h-'), '{nope');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.ok(r.log.some((l) => l.decision === 'error'));
});

test('cwd inexistente: exit 0 e stdout vazio', () => {
  const r = run({ hook_event_name: 'SessionStart', source: 'startup', cwd: path.join(tmp('acme-x-'), 'nao-existe') }, tmp('acme-h-'));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('sessionBrief.enabled=false: stdout vazio', () => {
  const root = repo();
  fs.mkdirSync(path.join(root, '.aidevkit'));
  fs.writeFileSync(path.join(root, '.aidevkit', 'config.json'), JSON.stringify({ sessionBrief: { enabled: false } }));
  const r = run({ hook_event_name: 'SessionStart', source: 'startup', cwd: root }, tmp('acme-h-'));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

// Entradas existentes (fixture literal, lidas do hooks.json no início da tarefa).
const rtk = (m, c, t) => ({ matcher: m, hooks: [{ type: 'command', command: c, timeout: t }] });
const node = (f) => `node "\${CLAUDE_PLUGIN_ROOT}/hooks/${f}"`;
const EXISTING = {
  PreToolUse: [
    rtk('Bash', 'rtk hook claude', 10),
    rtk('Bash|PowerShell', node('guard-dotnet-gdrive.mjs'), 5),
    rtk('Bash|PowerShell', node('guard-shell-grep.mjs'), 10),
    rtk('Grep', node('guard-grep-symbol.mjs'), 10),
    rtk('Read', node('guard-read.mjs'), 10),
    rtk('Write', node('guard-throwaway.mjs'), 10),
  ],
  PostToolUse: [rtk('Edit|Write|MultiEdit', node('change-tracker.mjs'), 10)],
  Stop: [{ hooks: [{ type: 'command', command: node('verify-gate.mjs'), timeout: 600 }] }],
  UserPromptSubmit: [{ hooks: [{ type: 'command', command: node('lesson-nudge.mjs'), timeout: 10 }] }],
};

test('hooks.json: SessionStart registrado, demais entradas por inclusão', () => {
  const j = JSON.parse(fs.readFileSync(path.join(HERE, 'hooks.json'), 'utf8'));
  const s = j.hooks.SessionStart[0];
  assert.equal(s.matcher, 'startup|resume|clear|compact|fork');
  assert.match(s.hooks[0].command, /session-brief\.mjs/);
  assert.ok(s.hooks[0].timeout > 5, 'maior que o timeoutMs interno (5000 ms)');
  for (const [ev, entries] of Object.entries(EXISTING)) {
    for (const e of entries) assert.ok(j.hooks[ev].some((x) => JSON.stringify(x) === JSON.stringify(e)), `${ev} ${JSON.stringify(e)}`);
  }
});

test('latência: p95 de 20 execuções', { skip: process.env.AIDEVKIT_PERF_TESTS !== '1' && 'benchmark de tempo de parede: rode com AIDEVKIT_PERF_TESTS=1 (instável com a suíte em paralelo)' }, () => {
  const root = repo(500);
  const home = tmp('acme-h-');
  const ms = [];
  for (let i = 0; i < 20; i++) {
    const r = run({ hook_event_name: 'SessionStart', source: 'startup', cwd: root }, home);
    assert.equal(r.status, 0);
    ms.push(r.ms);
  }
  ms.sort((a, b) => a - b);
  const p95 = ms[Math.ceil(ms.length * 0.95) - 1];
  console.log(`# session-brief p95 = ${Math.round(p95)} ms`);
  assert.ok(p95 <= (process.env.CI ? 2000 : 1000), `p95 ${p95}`);
});

// Aviso de atualização: install-state + cache fresco em <home>/.claude/aidevkit (AIDEVKIT_HOME).
function homeWithUpdate({ latest = 'v1.1.0', config } = {}) {
  const home = tmp('acme-hu-');
  const kd = path.join(home, '.claude', 'aidevkit');
  fs.mkdirSync(kd, { recursive: true });
  fs.writeFileSync(path.join(kd, 'install-state.json'), JSON.stringify({ kitVersion: '1.0.0', kitRoot: path.join(home, 'nao-existe') }));
  fs.writeFileSync(path.join(kd, 'update-check.json'), JSON.stringify({ checkedAt: Date.now(), latest }));
  if (config) fs.writeFileSync(path.join(kd, 'config.json'), JSON.stringify(config));
  return home;
}
const ctxOf = (r) => JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
const NOTICE = 'atualização: v1.1.0 disponível (instalada 1.0.0) — `aidevkit update`';

test('aviso de atualização: aparece no startup com versão nova no cache', () => {
  const r = run({ hook_event_name: 'SessionStart', source: 'startup', cwd: repo() }, homeWithUpdate());
  assert.equal(r.status, 0);
  assert.ok(ctxOf(r).split('\n').includes(NOTICE), ctxOf(r));
});

test('aviso de atualização: fora do startup e com updateCheck.enabled=false não aparece', () => {
  const root = repo();
  const resume = run({ hook_event_name: 'SessionStart', source: 'resume', cwd: root }, homeWithUpdate());
  assert.ok(!ctxOf(resume).includes('atualização:'));
  const off = run({ hook_event_name: 'SessionStart', source: 'startup', cwd: root }, homeWithUpdate({ config: { updateCheck: { enabled: false } } }));
  assert.ok(!ctxOf(off).includes('atualização:'));
});

test('aviso de atualização: versão instalada já é a mais nova → sem linha', () => {
  const r = run({ hook_event_name: 'SessionStart', source: 'startup', cwd: repo() }, homeWithUpdate({ latest: 'v1.0.0' }));
  assert.ok(!ctxOf(r).includes('atualização:'));
});
