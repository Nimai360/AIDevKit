import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('boundaries.md cita os pontos obrigatórios', () => {
  const t = read('docs/components/boundaries.md');
  for (const needle of ['deviakit index', 'graph.merged.json', 'denyOnce', '0.9.65', 'docs/decisions/0001-graphify-merged-graph.md']) {
    assert.ok(t.includes(needle), needle);
  }
});
test('hooks.md cita o impact-brief', () => assert.match(read('docs/components/hooks.md'), /impact-brief/));
test('ADR 0001 tem Decisão e Aceite', () => {
  const t = read('docs/decisions/0001-graphify-merged-graph.md');
  assert.match(t, /## Decisão/);
  assert.match(t, /## Aceite/);
});
test('ADR 0002 tem gatilho para reabrir', () => assert.match(read('docs/decisions/0002-no-rag-for-code.md'), /Gatilho para reabrir/));
