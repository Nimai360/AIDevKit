import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PRIVATE, loadDenylist } from './helpers/privacy.mjs';

const pluginRoot = fileURLToPath(new URL('../../plugins/deviakit-core/', import.meta.url));
const NAMES = ['dk-dossier', 'dk-doctor'];

function parse(name) {
  const text = fs.readFileSync(path.join(pluginRoot, 'commands', `${name}.md`), 'utf8').replace(/\r\n/g, '\n');
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  assert.ok(m, `frontmatter ausente em ${name}`);
  return { fm: m[1], body: m[2], text };
}

test('frontmatter: description, allowed-tools exatos e argument-hint do dossier', () => {
  for (const n of NAMES) assert.match(parse(n).fm, /^description:\s*\S/m, n);
  assert.match(parse('dk-dossier').fm, /^allowed-tools:\s*Bash\(deviakit dossier:\*\)\s*$/m);
  assert.match(parse('dk-doctor').fm, /^allowed-tools:\s*Bash\(deviakit doctor:\*\)\s*$/m);
  assert.match(parse('dk-dossier').fm, /^argument-hint:/m);
});

test('dk-dossier: $ARGUMENTS, skill feature-dossier e sem injeção !`', () => {
  const { body } = parse('dk-dossier');
  assert.ok(body.includes('deviakit dossier $ARGUMENTS'));
  assert.ok(body.includes('feature-dossier'));
  for (const n of NAMES) assert.ok(!parse(n).body.includes('!`'), n);
  assert.ok(parse('dk-doctor').body.includes('deviakit doctor'));
});

test('higiene: sem caminho de usuário/e-mail', () => {
  const deny = loadDenylist();
  for (const n of NAMES) {
    const { text } = parse(n);
    for (const [re, label] of PRIVATE) assert.doesNotMatch(text, re, `${n}: ${label}`);
    for (const t of deny) assert.ok(!text.toLowerCase().includes(t.toLowerCase()), 'termo da denylist local');
  }
});

test('shim existe e começa com o shebang', () => {
  const shim = fs.readFileSync(path.join(pluginRoot, 'bin', 'deviakit'), 'utf8');
  assert.ok(shim.startsWith('#!/usr/bin/env node'));
});

// Conta descartável: o claude grava .claude.json/backups na pasta de config; nunca na conta real.
const isoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-cmds-cfg-'));
process.on('exit', () => fs.rmSync(isoDir, { recursive: true, force: true }));
const isoEnv = { ...process.env, CLAUDE_CONFIG_DIR: isoDir };
const hasClaude = !spawnSync('claude', ['--version'], { shell: process.platform === 'win32', env: isoEnv }).error;
test('claude plugin validate sai 0', { skip: hasClaude ? false : 'claude ausente', timeout: 120000 }, () => {
  const r = spawnSync('claude', ['plugin', 'validate', pluginRoot], { encoding: 'utf8', shell: process.platform === 'win32', env: isoEnv });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
