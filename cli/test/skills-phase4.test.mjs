import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRIVATE, loadDenylist } from './helpers/privacy.mjs';

const root = fileURLToPath(new URL('../../plugins/deviakit-core/skills/', import.meta.url));
const SKILLS = ['feature-dossier', 'context-bootstrap'];
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
const fmOf = (text) => { const m = text.match(/^---\n([\s\S]*?)\n---\n?/); assert.ok(m, 'frontmatter ausente'); return m[1]; };
const bodyOf = (text) => text.replace(/^---\n[\s\S]*?\n---\n?/, '');

test('frontmatter: name = diretório, description não vazia, gatilhos', () => {
  for (const s of SKILLS) {
    const fm = fmOf(read(s, 'SKILL.md'));
    assert.ok(fm.split('\n').includes(`name: ${s}`), s);
    assert.match(fm, /^description:\s*\S/m, s);
  }
  const fd = fmOf(read('feature-dossier', 'SKILL.md'));
  assert.ok(fd.includes('/dk-dossier') && fd.includes('retomar'));
  assert.ok(fmOf(read('context-bootstrap', 'SKILL.md')).includes('preparar projeto para IA'));
});

test('tamanho: corpo ≤ 200 linhas', () => {
  for (const s of SKILLS) assert.ok(bodyOf(read(s, 'SKILL.md')).split('\n').length <= 200, s);
});

test('feature-dossier: conteúdo exigido', () => {
  const t = read('feature-dossier', 'SKILL.md');
  for (const n of ['deviakit dossier', '.deviakit/active-dossier', 'Spec Kit', 'Tarefa atual', 'Próximo passo', 'Pendências', 'Decisões', 'Arquivos tocados', 'Testes', 'Premissas']) {
    assert.ok(t.includes(n), n);
  }
});

test('context-bootstrap: conteúdo exigido', () => {
  const t = read('context-bootstrap', 'SKILL.md');
  for (const n of ['(a confirmar)', 'GRAPH_REPORT.md', 'flow-', '≤ 40 linhas', 'Serena', 'graphify', 'CLAUDE.md por módulo']) assert.ok(t.includes(n), n);
});

test('links relativos references/... resolvem', () => {
  for (const s of SKILLS) {
    for (const m of read(s, 'SKILL.md').matchAll(/references\/[\w./-]+/g)) {
      assert.ok(fs.existsSync(path.join(root, s, m[0])), `${s}: ${m[0]}`);
    }
  }
});

test('higiene: sem caminho de usuário/e-mail', () => {
  const deny = loadDenylist();
  const files = [['feature-dossier', 'SKILL.md'], ['context-bootstrap', 'SKILL.md'], ['context-bootstrap', 'references', 'module-claude-md.md']];
  for (const f of files) {
    const t = read(...f);
    for (const [re, label] of PRIVATE) assert.doesNotMatch(t, re, `${f.join('/')}: ${label}`);
    for (const term of deny) assert.ok(!t.toLowerCase().includes(term.toLowerCase()), 'termo da denylist local');
  }
});

test('modelo: ≤ 60 linhas e os 6 títulos do CLAUDE.md de módulo', () => {
  const t = read('context-bootstrap', 'references', 'module-claude-md.md');
  assert.ok(t.split('\n').length <= 60);
  for (const h of ['Responsabilidade', 'Entry points', 'Dependências', 'Invariantes', 'Não mexer', 'Comandos de teste']) assert.ok(t.includes(`## ${h}`), h);
});
