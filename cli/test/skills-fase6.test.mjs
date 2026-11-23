import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { checkSkill, readSkill } from './helpers/skill-check.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));

// ---- S8 architecture-rules (T019) ----
test('architecture-rules: estrutura', (t) =>
  checkSkill(t, 'architecture-rules', { refs: ['dotnet-netarchtest.md', 'ts-dependency-cruiser.md'] }));

test('architecture-rules: pins', (t) =>
  checkSkill(t, 'architecture-rules', {
    refs: ['dotnet-netarchtest.md', 'ts-dependency-cruiser.md'],
    pins: {
      'dotnet-netarchtest.md': ['NetArchTest.Rules', '1.3.2', 'TngTech.ArchUnitNET.xUnit', '0.13.5', 'Acme.Domain', 'Acme.Infrastructure'],
      'ts-dependency-cruiser.md': ['dependency-cruiser', '18.9.0', '.dependency-cruiser.cjs', 'npm run arch'],
    },
  }));

test('architecture-rules: fluxo', () => {
  const text = readSkill('architecture-rules');
  for (const term of ['revis', 'violação', 'teste', 'verify-gate', 'boundaries.json']) assert.ok(text.includes(term), term);
});
