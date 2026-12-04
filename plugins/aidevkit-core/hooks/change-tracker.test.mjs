import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, 'change-tracker.mjs');
const kit = (home) => path.join(home, '.claude', 'aidevkit');

function run(input, home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ct-'))) {
  const r = spawnSync(process.execPath, [HOOK], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, AIDEVKIT_HOME: home },
  });
  const logFile = path.join(kit(home), 'logs', 'hooks.log');
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const changedFile = path.join(kit(home), 'state', 's1.changed');
  return { ...r, home, log, changedFile };
}

const payload = (tool, file, sid = 's1') => ({
  hook_event_name: 'PostToolUse', session_id: sid, tool_name: tool, cwd: os.tmpdir(),
  tool_input: file === undefined ? {} : { file_path: file },
});
const lines = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);

test('Edit registra caminho', () => {
  const file = path.join(os.tmpdir(), 'Acme', 'a.mjs');
  const r = run(payload('Edit', file));
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  assert.deepEqual(lines(r.changedFile), [path.resolve(file)]);
  assert.deepEqual(r.log, []);
});

test('Write e MultiEdit também', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ct-'));
  const a = path.join(os.tmpdir(), 'Acme', 'a.mjs');
  const b = path.join(os.tmpdir(), 'Acme', 'b.ts');
  const c = path.join(os.tmpdir(), 'Acme', 'c.cs');
  run(payload('Edit', a), home);
  run(payload('Write', b), home);
  const r = run(payload('MultiEdit', c), home);
  assert.deepEqual(lines(r.changedFile), [a, b, c].map((f) => path.resolve(f)));
});

test('sem file_path → nada', () => {
  const r = run(payload('Edit', undefined));
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  assert.equal(fs.existsSync(r.changedFile), false);
});

test('session_id inválido → fail-open', () => {
  const r = run(payload('Edit', path.join(os.tmpdir(), 'Acme', 'a.mjs'), '../x'));
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  assert.equal(r.log.length, 1); assert.equal(r.log[0].decision, 'error');
  assert.equal(r.log[0].hook, 'change-tracker');
  assert.deepEqual(fs.readdirSync(kit(r.home)).filter((f) => f !== 'logs' && f !== 'state'), []);
  const state = path.join(kit(r.home), 'state');
  assert.deepEqual(fs.existsSync(state) ? fs.readdirSync(state) : [], []);
  assert.equal(fs.existsSync(path.join(r.home, '.claude', 'x.changed')), false);
});

test('JSON inválido → fail-open', () => {
  const r = run('lixo');
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  assert.equal(r.log[0].decision, 'error');
});

// Entradas PreToolUse que existiam antes da Fase 3 (Fase 1 + H12 da Fase 2), coladas como literal.
const PRE_TOOL_USE_BEFORE = [
  { matcher: 'Bash', hooks: [{ type: 'command', command: 'rtk hook claude', timeout: 10 }] },
  { matcher: 'Bash|PowerShell', hooks: [{ type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/guard-dotnet-gdrive.mjs"', timeout: 5 }] },
  { matcher: 'Bash|PowerShell', hooks: [{ type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/guard-shell-grep.mjs"', timeout: 10 }] },
  { matcher: 'Grep', hooks: [{ type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/guard-grep-symbol.mjs"', timeout: 10 }] },
  { matcher: 'Read', hooks: [{ type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/guard-read.mjs"', timeout: 10 }] },
  { matcher: 'Write', hooks: [{ type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/guard-throwaway.mjs"', timeout: 10 }] },
];

test('hooks.json registra H9', () => {
  const { hooks } = JSON.parse(fs.readFileSync(path.join(HERE, 'hooks.json'), 'utf8'));
  const h9 = hooks.PostToolUse.find((e) => e.hooks.some((h) => h.command.endsWith('change-tracker.mjs"')));
  assert.ok(h9, 'item do change-tracker ausente');
  assert.equal(h9.matcher, 'Edit|Write|MultiEdit');
  assert.equal(h9.hooks[0].type, 'command');
  assert.equal(h9.hooks[0].timeout, 10);
  // Inclusão em ordem relativa: as fases seguintes podem acrescentar itens.
  let at = -1;
  for (const expected of PRE_TOOL_USE_BEFORE) {
    const i = hooks.PreToolUse.findIndex((e, k) => k > at && JSON.stringify(e) === JSON.stringify(expected));
    assert.ok(i > at, `PreToolUse perdeu ou reordenou: ${JSON.stringify(expected)}`);
    at = i;
  }
});
