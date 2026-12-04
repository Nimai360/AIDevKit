import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// Acréscimo autorizado pelo orquestrador: a página do init descreve os passos da Fase 6 (não mais "reservado").
test('session-context.md: passos 45–48 da Fase 6 descritos', () => {
  const page = fs.readFileSync(fileURLToPath(new URL('../../docs/components/session-context.md', import.meta.url)), 'utf8');
  for (const [o, id] of [[45, 'speckit'], [46, 'docs-ingest'], [47, 'mcp-hygiene'], [48, 'db-plugin']]) {
    const r = page.split(/\r?\n/).find((l) => l.startsWith(`| ${o} | \`${id}\` |`));
    assert.ok(r, `linha ${o} ${id}`);
    assert.doesNotMatch(r, /reservado/, r);
    assert.ok(fs.existsSync(fileURLToPath(new URL(`../src/init/steps/${id}.mjs`, import.meta.url))), `passo ${id} existe`);
  }
});
