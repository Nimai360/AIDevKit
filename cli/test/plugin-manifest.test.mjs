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
  assert.equal(p.source, './plugins/deviakit-core');
  assert.ok(fs.existsSync(path.join(ROOT, p.source, '.claude-plugin', 'plugin.json')));
});

test('plugin.json: nome e versão', () => {
  const p = readJson('plugins', 'deviakit-core', '.claude-plugin', 'plugin.json');
  assert.equal(p.name, 'deviakit-core');
  assert.match(p.version, /^\d+\.\d+\.\d+$/);
});

test('hooks.json: matchers esperados, timeout 10, arquivos citados existem', () => {
  const dir = path.join(ROOT, 'plugins', 'deviakit-core', 'hooks');
  const pre = readJson('plugins', 'deviakit-core', 'hooks', 'hooks.json').hooks.PreToolUse;
  const allowed = new Set(['Bash', 'Bash|PowerShell', 'Grep', 'Read', 'Write']);
  assert.equal(pre.length, 5);
  for (const entry of pre) {
    assert.ok(allowed.has(entry.matcher), entry.matcher);
    for (const h of entry.hooks) {
      assert.equal(h.timeout, 10);
      if (h.command === 'rtk hook claude') continue; // comando nu, sem arquivo
      const m = h.command.match(/^node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/([\w-]+\.mjs)"$/);
      assert.ok(m, h.command);
      assert.ok(fs.existsSync(path.join(dir, m[1])), m[1]);
    }
  }
});
