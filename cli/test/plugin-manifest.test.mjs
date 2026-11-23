import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(ROOT, ...p), 'utf8'));

test('marketplace.json lista deviakit-core com source existente', () => {
  const m = readJson('.claude-plugin', 'marketplace.json');
  assert.equal(m.name, 'deviakit');
  const p = m.plugins.find((x) => x.name === 'deviakit-core');
  assert.ok(p, 'deviakit-core ausente no marketplace');
  assert.equal(p.source, './plugins/deviakit-core');
  assert.ok(fs.existsSync(path.join(ROOT, p.source, '.claude-plugin', 'plugin.json')));
});

test('plugin.json: nome, versão, descrição, autor e licença', () => {
  const p = readJson('plugins', 'deviakit-core', '.claude-plugin', 'plugin.json');
  assert.equal(p.name, 'deviakit-core');
  assert.match(p.version, /^\d+\.\d+\.\d+$/);
  assert.ok(p.description && p.description.length > 0);
  assert.deepEqual(p.author, { name: 'DevIAKit contributors' });
  assert.equal(p.license, 'MIT');
});

test('hooks.json: mapa matcher→comando exato, timeout 10, arquivos existem', () => {
  const dir = path.join(ROOT, 'plugins', 'deviakit-core', 'hooks');
  const pre = readJson('plugins', 'deviakit-core', 'hooks', 'hooks.json').hooks.PreToolUse;
  const node = (f) => 'node "${CLAUDE_PLUGIN_ROOT}/hooks/' + f + '.mjs"';
  const actual = [];
  for (const entry of pre) {
    assert.equal(entry.hooks.length, 1);
    const h = entry.hooks[0].command.includes('guard-dotnet-gdrive');
    if (h) assert.ok(entry.hooks[0].timeout < 10, 'H12 com timeout < 10');
    else assert.equal(entry.hooks[0].timeout, 10);
    actual.push([entry.matcher, entry.hooks[0].command]);
  }
  assert.deepEqual(actual, [
    ['Bash', 'rtk hook claude'],
    ['Bash|PowerShell', node('guard-dotnet-gdrive')],
    ['Bash|PowerShell', node('guard-shell-grep')],
    ['Grep', node('guard-grep-symbol')],
    ['Read', node('guard-read')],
    ['Write', node('guard-throwaway')],
  ]);
  for (const [, cmd] of actual) {
    const m = cmd.match(/hooks\/([\w-]+\.mjs)"$/);
    if (m) assert.ok(fs.existsSync(path.join(dir, m[1])), m[1]);
  }
});
