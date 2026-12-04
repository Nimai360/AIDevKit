import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureClaudeMd, checkBudget } from '../src/lib/claude-md-budget.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const SKILL = 'plugins/aidevkit-core/skills/code-navigation/SKILL.md';

function routingRows(md) {
  const lines = md.split('\n');
  const h = lines.findIndex((l) => /^\|\s*Pergunta\s*\|\s*Ferramenta\s*\|/.test(l));
  assert.ok(h >= 0, 'tabela de roteamento ausente');
  const rows = [];
  for (const l of lines.slice(h + 2)) { if (!l.trim().startsWith('|')) break; rows.push(l); }
  return rows;
}

test('skill cita aidevkit flow na tabela de roteamento', () => {
  assert.ok(routingRows(read(SKILL)).some((r) => /aidevkit flow/.test(r)));
  assert.match(read(SKILL), /aidevkit route\|impl\|impact/);
});
test('CLAUDE.md do kit cita aidevkit flow na tabela de roteamento', () => {
  assert.ok(routingRows(read('home/CLAUDE.md')).some((r) => /aidevkit flow/.test(r)));
});
test('tabela entre 3 e 6 linhas, uma por ferramenta', () => {
  for (const f of ['home/CLAUDE.md', SKILL]) {
    const n = routingRows(read(f)).length;
    assert.ok(n >= 3 && n <= 6, `${f}: ${n} linhas`);
  }
});
test('orçamento do CLAUDE.md do kit', () => {
  assert.equal(checkBudget(measureClaudeMd(read('home/CLAUDE.md'))).ok, true);
});
