import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(DIR, 'guard-shell-grep.mjs');
const CASES = JSON.parse(fs.readFileSync(path.join(DIR, 'fixtures', 'shell-grep-cases.json'), 'utf8'));
const TMP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-sg-'));

function run(command, toolName = 'Bash', raw, home = TMP_HOME) {
  const input = raw ?? JSON.stringify({ tool_name: toolName, tool_input: { command } });
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: { ...process.env, DEVIAKIT_HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.includes('"permissionDecision":"deny"') ? 'deny' : 'allow';
}

function homeWithMarker(...segments) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-sg-m-'));
  const file = path.join(home, ...segments);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  return home;
}

for (const cmd of CASES.deny) test(`bash deny: ${cmd}`, () => assert.equal(run(cmd), 'deny'));
for (const cmd of CASES.allow) test(`bash allow: ${cmd}`, () => assert.equal(run(cmd), 'allow'));
for (const cmd of CASES.psDeny) test(`ps deny: ${cmd}`, () => assert.equal(run(cmd, 'PowerShell'), 'deny'));
for (const cmd of CASES.psAllow) test(`ps allow: ${cmd}`, () => assert.equal(run(cmd, 'PowerShell'), 'allow'));

test('outra tool passa', () => assert.equal(run('grep -rn AuditService .', 'Write'), 'allow'));
test('payload invalido nao quebra', () => assert.equal(run('', 'Bash', 'lixo'), 'allow'));
test('JSON inválido → allow', () => assert.equal(run('', 'Bash', '{"tool_name":'), 'allow'));

test('serena-off em kitHome libera', () => {
  const home = homeWithMarker('.claude', 'deviakit', 'serena-off');
  assert.equal(run('grep -rn AuditService src/', 'Bash', undefined, home), 'allow');
});

test('marcador legado libera', () => {
  const home = homeWithMarker('.claude', 'hooks', '.serena-off');
  assert.equal(run('grep -rn AuditService src/', 'Bash', undefined, home), 'allow');
});

test('caminho "C:\\Users\\Acme User\\src\\Foo.cs" entre aspas é código', () => {
  assert.equal(run('grep -n AuditService "C:\\\\Users\\\\Acme User\\\\src\\\\Foo.cs"'), 'deny');
});
