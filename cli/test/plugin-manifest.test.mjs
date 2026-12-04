import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(ROOT, ...p), 'utf8'));

test('marketplace.json lista aidevkit-core com source existente', () => {
  const m = readJson('.claude-plugin', 'marketplace.json');
  assert.equal(m.name, 'aidevkit');
  const p = m.plugins.find((x) => x.name === 'aidevkit-core');
  assert.ok(p, 'aidevkit-core ausente no marketplace');
  assert.equal(p.source, './plugins/aidevkit-core');
  assert.ok(fs.existsSync(path.join(ROOT, p.source, '.claude-plugin', 'plugin.json')));
});

test('plugin.json: nome, versão, descrição, autor e licença', () => {
  const p = readJson('plugins', 'aidevkit-core', '.claude-plugin', 'plugin.json');
  assert.equal(p.name, 'aidevkit-core');
  assert.match(p.version, /^\d+\.\d+\.\d+$/);
  assert.ok(p.description && p.description.length > 0);
  assert.deepEqual(p.author, { name: 'AIDevKit contributors' });
  assert.equal(p.license, 'MIT');
});

test('hooks.json: mapa matcher→comando exato, timeout 10, arquivos existem', () => {
  const dir = path.join(ROOT, 'plugins', 'aidevkit-core', 'hooks');
  const pre = readJson('plugins', 'aidevkit-core', 'hooks', 'hooks.json').hooks.PreToolUse;
  const node = (f) => 'node "${CLAUDE_PLUGIN_ROOT}/hooks/' + f + '.mjs"';
  const actual = [];
  for (const entry of pre) {
    assert.equal(entry.hooks.length, 1);
    const h = entry.hooks[0].command.includes('guard-dotnet-gdrive');
    if (h) assert.ok(entry.hooks[0].timeout < 10, 'H12 com timeout < 10');
    else assert.equal(entry.hooks[0].timeout, 10);
    actual.push([entry.matcher, entry.hooks[0].command]);
  }
  // Por inclusão: outras fases acrescentam hooks; a ordem relativa entre os esperados é preservada.
  const expected = [
    ['Bash', 'rtk hook claude'],
    ['Bash|PowerShell', node('guard-dotnet-gdrive')],
    ['Bash|PowerShell', node('guard-shell-grep')],
    ['Grep', node('guard-grep-symbol')],
    ['Read', node('guard-read')],
    ['Write', node('guard-throwaway')],
    ['Edit|MultiEdit', node('impact-brief')],
    ['Edit|MultiEdit|Write', node('guard-config-protection')],
    ['Bash|PowerShell', node('guard-git-no-verify')],
  ];
  const key = ([m, c]) => `${m}\0${c}`;
  const idx = expected.map((e) => actual.map(key).indexOf(key(e)));
  assert.ok(idx.every((i) => i >= 0), `faltam: ${expected.filter((_, i) => idx[i] < 0).map(key).join(', ')}`);
  assert.deepEqual([...idx].sort((a, b) => a - b), idx, 'ordem relativa dos hooks esperados');
  for (const [, cmd] of actual) {
    const m = cmd.match(/hooks\/([\w-]+\.mjs)"$/);
    if (m) assert.ok(fs.existsSync(path.join(dir, m[1])), m[1]);
  }
});

// --- Fase 5 (T027) ---
test('marketplace lista os 3 plugins (inclusão) com plugin.json coerente', () => {
  const m = readJson('.claude-plugin', 'marketplace.json');
  const names = m.plugins.map((p) => p.name);
  for (const n of ['aidevkit-core', 'aidevkit-dotnet', 'aidevkit-ts']) assert.ok(names.includes(n), n);
  for (const p of m.plugins.filter((x) => x.name.startsWith('aidevkit-'))) {
    assert.equal(p.source, `./plugins/${p.name}`);
    assert.ok(p.description && p.description.length > 0, `${p.name}: description`);
    const pj = readJson(p.source, '.claude-plugin', 'plugin.json');
    assert.equal(pj.name, p.name);
    assert.match(pj.version, /^\d+\.\d+\.\d+$/);
    assert.equal(pj.license, 'MIT');
    assert.deepEqual(pj.author, { name: 'AIDevKit contributors' });
    assert.ok(pj.description && pj.description.length > 0);
  }
});

test('manifest coerente: plugins *@aidevkit têm pasta (exceto aidevkit-db)', () => {
  const man = readJson('aidevkit.manifest.json');
  for (const { id } of man.plugins.filter((p) => p.id.endsWith('@aidevkit'))) {
    const name = id.split('@')[0];
    if (name === 'aidevkit-db') continue;
    assert.ok(fs.existsSync(path.join(ROOT, 'plugins', name, '.claude-plugin', 'plugin.json')), name);
  }
});

const hasClaude = spawnSync('claude', ['--version'], { encoding: 'utf8', shell: process.platform === 'win32' }).status === 0;
for (const name of ['aidevkit-dotnet', 'aidevkit-ts', 'aidevkit-python', 'aidevkit-go', 'aidevkit-rust', 'aidevkit-java', 'aidevkit-php', 'aidevkit-ruby']) {
  test(`claude plugin validate ${name}`, { skip: hasClaude ? false : 'claude ausente', timeout: 60000 }, () => {
    const r = spawnSync('claude', ['plugin', 'validate', path.join(ROOT, 'plugins', name)], { encoding: 'utf8', shell: process.platform === 'win32' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  });
}
