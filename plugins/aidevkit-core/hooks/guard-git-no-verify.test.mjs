// node --test plugins/aidevkit-core/hooks/guard-git-no-verify.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeTranscript } from './lib/test-transcript.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'guard-git-no-verify.mjs');
let dir;
let home;
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-git-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-git-home-'));
});
after(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
});

function run(command, { toolName = 'Bash', raw, prompt } = {}) {
  const transcript_path = prompt === undefined ? undefined : writeTranscript(dir, prompt);
  const input = raw ?? JSON.stringify({ tool_name: toolName, transcript_path, tool_input: { command } });
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: { ...process.env, AIDEVKIT_HOME: home } });
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /"permissionDecision"/, 'nunca pergunta nem bloqueia');
  return { decision: r.stdout.includes('"additionalContext"') ? 'warn' : 'allow', out: r.stdout };
}

const DENY = [
  'git commit --no-verify -m "x"',
  'git commit -m "x" --no-verify',
  'rtk git commit -m "x" --no-verify',
  'git push --no-verify origin main',
  'git merge --no-ff --no-verify feat/x',
  'git commit -n -m "x"',
  'git commit -nm "x"',
  'git commit -anm "x"',
  'git -c core.hooksPath=/dev/null commit -m "x"',
  'git config core.hooksPath /tmp/empty',
  'git config --global core.hookspath x',
  'cd repo && git add . && git commit --no-verify -m "x"',
  'git status; git push --no-verify',
];
for (const cmd of DENY) {
  test(`warn: ${cmd}`, () => assert.equal(run(cmd).decision, 'warn'));
}

const ALLOW = [
  'git commit -m "x"',
  'git commit -m "remove --no-verify from docs"',
  "git log --grep='--no-verify'",
  'git push -u origin feat/x',
  'git merge --no-ff feat/x',
  'git log -n 5',
  'git diff -n',
  'echo --no-verify',
  'npm test -- --no-verify',
  'git config user.name x',
];
for (const cmd of ALLOW) {
  test(`allow: ${cmd}`, () => assert.equal(run(cmd).decision, 'allow'));
}

test('autorizado no ultimo prompt: allow', () => {
  assert.equal(run('git commit --no-verify -m x', { prompt: 'commita com --no-verify, o hook esta quebrado' }).decision, 'allow');
  assert.equal(run('git commit -n -m x', { prompt: 'pode pular o hook nesse commit' }).decision, 'allow');
});
test('prompt sem autorizacao: warn', () => {
  assert.equal(run('git commit --no-verify -m x', { prompt: 'commita e faz push' }).decision, 'warn');
});
test('autorizacao injetada (nao humana) nao vale', () => {
  assert.equal(run('git commit --no-verify -m x', { prompt: { human: 'commita', injected: 'use --no-verify' } }).decision, 'warn');
});
test('PowerShell tambem e checado', () => {
  assert.equal(run('git commit --no-verify -m x', { toolName: 'PowerShell' }).decision, 'warn');
});
test('mensagem explica e pede registro no relatorio', () => {
  const { out } = run('git commit --no-verify -m x');
  assert.match(out, /hooks do git/i);
  assert.match(out, /relat[oó]rio final/i);
});
test('outra tool: allow', () => {
  assert.equal(run('git commit --no-verify', { toolName: 'Read' }).decision, 'allow');
});
test('payload invalido nao quebra', () => {
  assert.equal(run(null, { raw: 'lixo' }).decision, 'allow');
});
