import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const norm = (s) => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ');

const SECTIONS = ['verif', 'gdrive', 'diag', 'codex', 'contrato', 'gemini', 'comm', 'ctx', 'serena', 'graphify',
  'rtk', 'eng', 'arch', 'config', 'secrets', 'integr', 'security', 'perf', 'ui', 'seo', 'delivery', 'imports'];
const STATUSES = ['kept', 'skill', 'hook', 'rtkmd', 'style', 'dropped'];
const HEADER = '| id | status | destino | âncora | nota |';

const inventory = JSON.parse(read('cli/test/fixtures/claude-md/original-rules.json'));

test('inventário: ids únicos e seção em lista permitida', () => {
  const ids = inventory.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(inventory.length >= 90, `${inventory.length} itens`);
  for (const i of inventory) {
    assert.ok(SECTIONS.includes(i.section), `${i.id}: seção ${i.section}`);
    assert.ok(i.summary.length > 0 && i.summary.length <= 100, `${i.id}: summary`);
  }
});

// Parser único do formato da tabela de rastreio.
export function parseMigrationTable(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.trim() === HEADER);
  if (start < 0) return null;
  const rows = [];
  for (const l of lines.slice(start + 2)) {
    if (!l.trim().startsWith('|')) break;
    const cells = l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim().replace(/^`(.*)`$/, '$1'));
    const [id, status, destino, ancora = '', nota = ''] = cells;
    rows.push({ id, status, destino, ancora, nota });
  }
  return rows;
}

const MIG = 'docs/components/claude-md-migration.md';
const rows = fs.existsSync(path.join(ROOT, MIG)) ? parseMigrationTable(read(MIG)) : null;
const need = () => assert.ok(rows, `${MIG} ausente ou sem a tabela "${HEADER}"`);

test('migração: todo id tem exatamente 1 linha', () => {
  need();
  for (const i of inventory) assert.equal(rows.filter((r) => r.id === i.id).length, 1, i.id);
});
test('migração: status válido', () => {
  need();
  for (const r of rows) assert.ok(STATUSES.includes(r.status), `${r.id}: ${r.status}`);
});
test('migração: destino existe', () => {
  need();
  for (const r of rows) assert.ok(fs.existsSync(path.join(ROOT, r.destino)), `${r.id}: ${r.destino}`);
});
test('migração: âncora presente no destino', () => {
  need();
  for (const r of rows.filter((x) => x.status !== 'dropped')) {
    assert.ok(r.ancora, `${r.id}: âncora vazia`);
    assert.ok(norm(read(r.destino)).includes(norm(r.ancora)), `${r.id}: "${r.ancora}" ausente em ${r.destino}`);
  }
});
test('migração: dropped exige nota', () => {
  need();
  for (const r of rows.filter((x) => x.status === 'dropped')) assert.ok(r.nota, `${r.id}: sem nota`);
});
test('migração: sem ids fora do inventário', () => {
  need();
  const known = new Set(inventory.map((i) => i.id));
  for (const r of rows) assert.ok(known.has(r.id), `id desconhecido: ${r.id}`);
});
test('migração: seções obrigatórias presentes', () => {
  need();
  const md = read(MIG);
  assert.match(md, /## Novas regras \(sem origem no original\)/);
  assert.match(md, /## Conteúdo pessoal: onde vai/);
});

const denyPath = path.join(os.homedir(), '.claude', 'deviakit', 'denylist.txt');
test('home/CLAUDE.md: sem caminho de unidade nem launcher', () => {
  const t = read('home/CLAUDE.md');
  assert.doesNotMatch(t, /\b[A-Z]:[\\/]/);
  assert.doesNotMatch(t, /\.cmd\b|\.ps1\b/);
  if (fs.existsSync(denyPath)) {
    for (const term of fs.readFileSync(denyPath, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))) {
      assert.ok(!t.toLowerCase().includes(term.toLowerCase()), 'termo da denylist local presente');
    }
  }
});
test('home/CLAUDE.md: tabela de roteamento tem 3 a 6 linhas', () => {
  const lines = read('home/CLAUDE.md').split('\n');
  const h = lines.findIndex((l) => /^\|\s*Pergunta\s*\|\s*Ferramenta\s*\|/.test(l));
  assert.ok(h >= 0, 'tabela ausente');
  let n = 0;
  for (const l of lines.slice(h + 2)) { if (!l.trim().startsWith('|')) break; n++; }
  assert.ok(n >= 3 && n <= 6, `${n} linhas`);
});
