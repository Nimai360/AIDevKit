// T019: a spec de design reflete as decisões da Fase 7 (research.md D1, D4, D8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const SPEC = fs.readFileSync(fileURLToPath(new URL('../../docs/specs/2026-11-17-deviakit-design.md', import.meta.url)), 'utf8');
const section = (start, end) => SPEC.slice(SPEC.indexOf(start), SPEC.indexOf(end, SPEC.indexOf(start)));

test('spec de design: decisões da fase 7', () => {
  for (const s of ['dotnet-coverage', 'tests-for', 'testmap.staleAfterDays', 'por classe']) assert.ok(SPEC.includes(s), s);
  const s82 = section('### 8.2', '### 8.3');
  assert.ok(!s82.includes('(Serena/Roslyn)'), '§8.2 ainda cita (Serena/Roslyn) no heurístico');
  for (const s of ['18.12.0', 'index --tests', 'cli/src/testmap/']) assert.ok(s82.includes(s), s);
});
