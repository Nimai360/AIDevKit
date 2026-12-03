import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isCodeFile } from './lib/guard-common.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(DIR, 'guard-grep-symbol.mjs');
const CASES = JSON.parse(fs.readFileSync(path.join(DIR, 'fixtures', 'grep-symbol-cases.json'), 'utf8'));
const TMP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gg-'));

function run(toolInput, toolName = 'Grep', raw, home = TMP_HOME) {
  const input = raw ?? JSON.stringify({ tool_name: toolName, tool_input: toolInput });
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: { ...process.env, DEVIAKIT_HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.includes('"permissionDecision":"deny"') ? 'deny' : 'allow';
}

function homeWithMarker(...segments) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gg-m-'));
  const file = path.join(home, ...segments);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  return home;
}

for (const input of CASES.deny) test(`deny: ${JSON.stringify(input)}`, () => assert.equal(run(input), 'deny'));
for (const input of CASES.allow) test(`allow: ${JSON.stringify(input)}`, () => assert.equal(run(input), 'allow'));

test('outra tool passa', () => assert.equal(run({ file_path: 'src/main.ts' }, 'Read'), 'allow'));
test('payload invalido nao quebra', () => assert.equal(run(null, 'Grep', 'lixo'), 'allow'));
test('JSON inválido → allow', () => assert.equal(run(null, 'Grep', '{"tool_name":'), 'allow'));

test('serena-off em kitHome libera', () => {
  const home = homeWithMarker('.claude', 'deviakit', 'serena-off');
  assert.equal(run({ pattern: 'AuditService' }, 'Grep', undefined, home), 'allow');
});

test('marcador legado libera', () => {
  const home = homeWithMarker('.claude', 'hooks', '.serena-off');
  assert.equal(run({ pattern: 'AuditService' }, 'Grep', undefined, home), 'allow');
});

test('file_path com "C:\\Users\\Acme User\\src\\Foo.cs" é código', () => {
  const p = 'C:\\Users\\Acme User\\src\\Foo.cs';
  assert.equal(isCodeFile(p), true);
  assert.equal(run({ pattern: 'AuditService', path: p }), 'deny');
});

// --- Fase 9: CLAUDE_CONFIG_DIR ---
function runWithConfigDir(dir) {
  const env = { ...process.env, CLAUDE_CONFIG_DIR: dir };
  delete env.DEVIAKIT_HOME;
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_name: 'Grep', tool_input: { pattern: 'AuditService' } }), encoding: 'utf8', env,
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.includes('"permissionDecision":"deny"') ? 'deny' : 'allow';
}
function dirWithMarker(...segments) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gg9-')), '.claude-acme');
  const file = path.join(dir, ...segments);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  return dir;
}

test('CLAUDE_CONFIG_DIR sem marcador bloqueia', () => {
  assert.equal(runWithConfigDir(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gg9-')), '.claude-acme')), 'deny');
});
test('CLAUDE_CONFIG_DIR com <dir>/deviakit/serena-off libera', () => {
  assert.equal(runWithConfigDir(dirWithMarker('deviakit', 'serena-off')), 'allow');
});
test('CLAUDE_CONFIG_DIR com legado <dir>/hooks/.serena-off libera (FR-014)', () => {
  assert.equal(runWithConfigDir(dirWithMarker('hooks', '.serena-off')), 'allow');
});
