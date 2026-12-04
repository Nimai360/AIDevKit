import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadManifest } from '../src/lib/manifest.mjs';

const KIT = fileURLToPath(new URL('../../', import.meta.url));
const doc = fs.readFileSync(path.join(KIT, 'docs', 'components', 'external-tools.md'), 'utf8');
const manifest = loadManifest(KIT);

test('pins no doc = pins no manifest', () => {
  for (const name of ['specify', 'markitdown', 'ast-grep']) {
    const tool = manifest.tools.find((t) => t.name === name);
    assert.ok(doc.includes(tool.pin), `${name} ${tool.pin}`);
  }
});

test('pins de MCP no doc iguais aos .mcp.json', () => {
  const pkgOf = (plugin) => Object.values(JSON.parse(fs.readFileSync(path.join(KIT, 'plugins', plugin, '.mcp.json'), 'utf8')).mcpServers)
    .flatMap((s) => s.args ?? []).filter((a) => /^@[^/]+\/[^@]+@\d+\.\d+\.\d+$/.test(a));
  assert.ok(pkgOf('aidevkit-core').includes('@upstash/context7-mcp@4.7.3'));
  for (const pkg of pkgOf('aidevkit-core')) assert.ok(doc.includes(pkg), pkg);
  assert.ok(doc.includes('@bytebase/dbhub@2.1.0'));
  const dbMcp = path.join(KIT, 'plugins', 'aidevkit-db', '.mcp.json');
  if (fs.existsSync(dbMcp)) assert.ok(fs.readFileSync(dbMcp, 'utf8').includes('@bytebase/dbhub@2.1.0'));
});

test('Q4 documentada', () => {
  assert.ok(doc.includes('deniedMcpServers'));
  assert.ok(doc.includes('disableClaudeAiConnectors'));
});

test('aviso de DB', () => {
  assert.ok(doc.includes('SELECT'));
  assert.ok(doc.includes('guardrail'));
});

test('README aponta o doc e cita docs-ingest', () => {
  const readme = fs.readFileSync(path.join(KIT, 'README.md'), 'utf8');
  assert.ok(readme.includes('docs-ingest'));
  assert.ok(readme.includes('docs/components/external-tools.md'));
});
