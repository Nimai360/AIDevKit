import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(DIR, 'guard-dotnet-gdrive.mjs');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gd-'));
const SYNC = path.join(ROOT, 'Acme Sync');
const OTHER = path.join(ROOT, 'Elsewhere');
fs.mkdirSync(path.join(SYNC, 'App'), { recursive: true });
fs.mkdirSync(OTHER, { recursive: true });

function homeWith(syncedPaths) {
  const home = fs.mkdtempSync(path.join(ROOT, 'home-'));
  if (syncedPaths) {
    const dir = path.join(home, '.claude', 'aidevkit');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ guards: { syncedPaths } }));
  }
  return home;
}

function run({ command, cwd, tool = 'Bash', home, raw }) {
  const input = raw ?? JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: { command }, cwd });
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: { ...process.env, AIDEVKIT_HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
  return { deny: out?.permissionDecision === 'deny', reason: out?.permissionDecisionReason ?? '' };
}

const HOME = homeWith([SYNC]);
const fixed = (name) => `--artifacts-path "${os.tmpdir().replace(/\\/g, '/')}/${name}-artifacts"`;

test('libera: syncedPaths vazio (default)', () => {
  assert.equal(run({ command: 'dotnet build X.csproj', cwd: SYNC, home: homeWith(null) }).deny, false);
});
test('libera: dotnet build com --artifacts-path', () => {
  assert.equal(run({ command: 'dotnet build X.csproj --artifacts-path /tmp/x', cwd: SYNC, home: HOME }).deny, false);
  assert.equal(run({ command: 'dotnet build X.csproj --artifacts-path=/tmp/x', cwd: SYNC, home: HOME }).deny, false);
});
test('libera: cwd fora da pasta sincronizada', () => {
  assert.equal(run({ command: 'dotnet build X.csproj', cwd: OTHER, home: HOME }).deny, false);
});
test('libera: dotnet restore/run/new', () => {
  for (const sub of ['restore', 'run', 'new']) {
    assert.equal(run({ command: `dotnet ${sub} X.csproj`, cwd: SYNC, home: HOME }).deny, false, sub);
  }
});
test('libera: comando que não é dotnet', () => {
  assert.equal(run({ command: 'npm run build', cwd: SYNC, home: HOME }).deny, false);
});

test('nega: dotnet build X.csproj em cwd sincronizado', () => {
  const r = run({ command: 'dotnet build X.csproj', cwd: SYNC, home: HOME });
  assert.equal(r.deny, true);
  assert.ok(r.reason.includes('--artifacts-path'));
  assert.ok(r.reason.includes(`dotnet build X.csproj ${fixed('Acme Sync')}`), r.reason);
});
test('nega: dotnet test idem', () => {
  const r = run({ command: 'dotnet test X.csproj', cwd: SYNC, home: HOME });
  assert.equal(r.deny, true);
  assert.ok(r.reason.includes(`dotnet test X.csproj ${fixed('Acme Sync')}`), r.reason);
});
test('nega: tool PowerShell', () => {
  assert.equal(run({ command: 'dotnet build X.csproj', cwd: SYNC, tool: 'PowerShell', home: HOME }).deny, true);
});
test('nega: comando encadenado', () => {
  assert.equal(run({ command: 'echo oi && dotnet build X.csproj', cwd: SYNC, home: HOME }).deny, true);
});
test('nega: arg de projeto sincronizado com cwd fora', () => {
  const proj = path.join(SYNC, 'App', 'App.csproj');
  assert.equal(run({ command: `dotnet build "${proj}"`, cwd: OTHER, home: HOME }).deny, true);
});
test('compara caminho sem diferenciar barra e caixa', () => {
  const win = homeWith([SYNC.replace(/\//g, '\\')]);
  let cwd = SYNC.replace(/\\/g, '/');
  cwd = cwd.replace(/^([A-Za-z]):/, (_, d) => (d === d.toUpperCase() ? d.toLowerCase() : d.toUpperCase()) + ':');
  assert.equal(run({ command: 'dotnet build X.csproj', cwd, home: win }).deny, true);
});
test('fail-open: JSON inválido no stdin', () => {
  const home = homeWith([SYNC]);
  const r = run({ raw: '{"tool_name":', home });
  assert.equal(r.deny, false);
  const log = fs.readFileSync(path.join(home, '.claude', 'aidevkit', 'logs', 'hooks.log'), 'utf8');
  assert.ok(log.split('\n').filter(Boolean).some((l) => JSON.parse(l).decision === 'error'));
});
