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

// ---- S9 spec-driven (T020) ----
test('spec-driven: estrutura', (t) => checkSkill(t, 'spec-driven', { refs: ['constitution-from-claude-md.md'] }));

test('spec-driven: comandos existem', () => {
  const cmds = [...new Set([...readSkill('spec-driven').matchAll(/\/speckit-([a-z]+)/g)].map((m) => m[1]))];
  assert.ok(cmds.length >= 7, 'o fluxo cita os 7 comandos');
  for (const c of cmds) assert.ok(existsSync(join(REPO, '.claude', 'skills', `speckit-${c}`)), `/speckit-${c} sem skill gerada`);
});

test('spec-driven: ordem', () => {
  const text = readSkill('spec-driven');
  const order = ['constitution', 'specify', 'clarify', 'plan', 'tasks', 'analyze', 'implement'].map((c) => text.indexOf(`/speckit-${c}`));
  assert.ok(order.every((i) => i >= 0), 'todos os comandos citados');
  for (let i = 1; i < order.length; i++) assert.ok(order[i] > order[i - 1], `ordem quebrada no índice ${i}`);
});

test('spec-driven: acréscimos', () => {
  const text = readSkill('spec-driven');
  for (const term of ['assumptions-first', 'impact-analysis', 'dossier', 'antes da implementação', 'deviakit init', 'specs/<feature>/']) assert.ok(text.includes(term), term);
});

test('spec-driven: tabela da constitution cobre as áreas', (t) =>
  checkSkill(t, 'spec-driven', {
    refs: ['constitution-from-claude-md.md'],
    pins: { 'constitution-from-claude-md.md': ['Verificação', 'Diagnóstico', 'Arquitetura', 'Configuração', 'Segurança'] },
  }));
