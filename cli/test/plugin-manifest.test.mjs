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
