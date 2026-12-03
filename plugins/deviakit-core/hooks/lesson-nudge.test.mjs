import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { appendChanged } from './lib/session-state.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, 'lesson-nudge.mjs');
const NUDGE = 'Correção detectada: ao terminar, aplicar skill `lesson-loop`';

function setup({ edited = true, config } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ln-'));
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-lnp-'));
  if (edited) appendChanged(home, 's1', path.join(cwd, 'src', 'a.mjs'));
  if (config) {
    fs.mkdirSync(path.join(cwd, '.deviakit'));
    fs.writeFileSync(path.join(cwd, '.deviakit', 'config.json'), JSON.stringify(config));
  }
  return { home, cwd };
}

function run({ home, cwd }, prompt, raw) {
  const input = raw ?? JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd, prompt });
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: { ...process.env, DEVIAKIT_HOME: home } });
  const logFile = path.join(home, '.claude', 'deviakit', 'logs', 'hooks.log');
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { ...r, log };
}

test('correção após edição → linha exata', () => {
  const r = run(setup(), 'não é isso, de novo');
  assert.equal(r.status, 0);
  assert.deepEqual(JSON.parse(r.stdout), { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: NUDGE } });
  assert.equal(r.log.length, 1);
  assert.equal(r.log[0].hook, 'lesson-nudge');
  assert.equal(r.log[0].decision, 'context');
  assert.ok(!JSON.stringify(r.log).includes('não é isso'), 'log não guarda o prompt');
});

test('sem edição → nada', () => {
  const r = run(setup({ edited: false }), 'não é isso, de novo');
  assert.equal(r.stdout, ''); assert.deepEqual(r.log, []);
});

test('sem padrão → nada', () => {
  const r = run(setup(), 'ótimo, segue');
  assert.equal(r.stdout, ''); assert.deepEqual(r.log, []);
});

test('slash ignorado', () => {
  const r = run(setup(), '/dk-lesson errado');
  assert.equal(r.stdout, ''); assert.deepEqual(r.log, []);
});

test('padrões da config do projeto', () => {
  const t = setup({ config: { lessonNudge: { correctionPatterns: ['refaz'] } } });
  assert.equal(JSON.parse(run(t, 'refaz isso').stdout).hookSpecificOutput.additionalContext, NUDGE);
  assert.equal(run(t, 'errado').stdout, '');
});

test('desligado', () => {
  const r = run(setup({ config: { lessonNudge: { enabled: false } } }), 'não é isso');
  assert.equal(r.stdout, '');
});

test('JSON inválido → fail-open', () => {
  const r = run(setup(), undefined, 'lixo');
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  assert.equal(r.log[0].decision, 'error');
});

test('hooks.json registra H11', () => {
  const { hooks } = JSON.parse(fs.readFileSync(path.join(HERE, 'hooks.json'), 'utf8'));
  const item = hooks.UserPromptSubmit.flatMap((e) => e.hooks).find((h) => h.command.endsWith('lesson-nudge.mjs"'));
  assert.ok(item, 'UserPromptSubmit sem lesson-nudge');
  assert.equal(item.type, 'command');
  assert.equal(item.timeout, 10);
});
