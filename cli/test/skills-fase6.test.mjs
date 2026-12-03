import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { checkSkill, readSkill } from './helpers/skill-check.mjs';
import { createRunner } from '../src/lib/exec.mjs';
import { measureClaudeMd, MAX_LINES, MAX_BYTES } from '../src/lib/claude-md-budget.mjs';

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

// ---- code-navigation: receitas ast-grep (T021) ----
const CODE_NAV = join(REPO, 'plugins', 'deviakit-core', 'skills', 'code-navigation');
const recipes = JSON.parse(readFileSync(join(CODE_NAV, 'recipes.json'), 'utf8'));
const astGrepMissing = (await createRunner().run('ast-grep', ['--version'])).code !== 0;

test('code-navigation: receitas listadas', () => {
  const skill = readSkill('code-navigation');
  assert.ok(recipes.length >= 6);
  for (const r of recipes) {
    assert.ok(skill.includes(r.id), r.id);
    assert.ok(existsSync(join(REPO, r.fixture)), r.fixture);
  }
});

test('code-navigation: receitas casam', { skip: astGrepMissing && 'ast-grep ausente' }, async () => {
  const runner = createRunner();
  for (const r of recipes) {
    const args = ['run', '-p', r.pattern, '-l', r.lang, ...(r.selector ? ['--selector', r.selector] : []), '--json=compact', join(REPO, r.fixture)];
    const res = await runner.run('ast-grep', args);
    assert.equal(res.code, 0, `${r.id}: ${res.stderr}`);
    assert.equal(JSON.parse(res.stdout).length, r.expect, r.id);
  }
});

test('code-navigation: sem MCP de ast-grep', () => {
  const dir = join(REPO, 'plugins');
  for (const p of readdirSync(dir)) {
    const f = join(dir, p, '.mcp.json');
    if (!existsSync(f)) continue;
    for (const [name, s] of Object.entries(JSON.parse(readFileSync(f, 'utf8')).mcpServers ?? {})) {
      assert.ok(!`${name} ${(s.args ?? []).join(' ')}`.includes('ast-grep'), `${p}/${name}`);
    }
  }
});

// --- T026: roteamento ast-grep e Context7 ---
const NAV_SKILL = join(REPO, 'plugins', 'deviakit-core', 'skills', 'code-navigation', 'SKILL.md');
const HOME_MD = join(REPO, 'home', 'CLAUDE.md');
function routingTable(file) {
  const lines = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const h = lines.findIndex((l) => /^\|\s*Pergunta\s*\|\s*Ferramenta\s*\|/.test(l));
  assert.ok(h >= 0, `${file}: tabela de roteamento ausente`);
  const rows = [];
  for (const l of lines.slice(h + 2)) { if (!l.trim().startsWith('|')) break; rows.push(l); }
  return rows;
}

test('roteamento ast-grep e Context7', () => {
  for (const f of [NAV_SKILL, HOME_MD]) {
    const rows = routingTable(f);
    assert.ok(rows.some((r) => /ast-grep/.test(r)), `${f}: ast-grep fora da tabela`);
    assert.ok(rows.some((r) => /Context7/.test(r)), `${f}: Context7 fora da tabela`);
  }
});

test('tabela com 6 linhas', () => {
  assert.equal(routingTable(HOME_MD).length, 6);
});

test('orçamento do home/CLAUDE.md com as linhas novas', () => {
  const m = measureClaudeMd(readFileSync(HOME_MD, 'utf8'));
  assert.ok(m.lines <= MAX_LINES && m.bytes <= MAX_BYTES, JSON.stringify(m));
});
