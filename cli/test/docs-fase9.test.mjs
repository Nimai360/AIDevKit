import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

test('multi-account.md cobre o padrão de várias contas', () => {
  const t = read('docs/components/multi-account.md');
  for (const s of [
    'CLAUDE_CONFIG_DIR', '.claude.json', 'CLAUDE_CODE_PLUGIN_CACHE_DIR', 'plugins/synced',
    'CLAUDE.md', 'RTK.md', 'output-styles', 'statusline', 'settings.json', 'hooks', 'skills', 'rules',
    'agents', 'commands', 'projects', '.credentials.json', '--config-dir', 'aidevkit mcp sync', 'managed-mcp.json',
  ]) assert.ok(t.includes(s), `falta: ${s}`);
  assert.match(t, /n[ãa]o compartilh/i);
  assert.match(t, /n[ãa]o cria(r)?( nem altera)? (esses |os )?links/i);
  assert.match(t, /descartad/i);
});

test('README e hooks.md citam --config-dir; hooks.md cita CLAUDE_CONFIG_DIR', () => {
  assert.ok(read('README.md').includes('--config-dir'));
  const h = read('docs/components/hooks.md');
  assert.ok(h.includes('--config-dir'));
  assert.ok(h.includes('CLAUDE_CONFIG_DIR'));
});
