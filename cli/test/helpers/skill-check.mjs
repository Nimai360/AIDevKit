// Checagens comuns de skill autoral: estrutura, referências, pins e higiene.
// Uso: test('x: estrutura', (t) => checkSkill(t, 'x', { refs: ['a.md'], pins: { 'a.md': ['1.2.3'] } }));
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRIVATE, loadDenylist } from './privacy.mjs';

export const SKILLS_ROOT = fileURLToPath(new URL('../../../plugins/aidevkit-core/skills/', import.meta.url));
const MIN_DESCRIPTION = 40;
const MAX_BODY_LINES = 200;

const norm = (s) => s.replace(/\r\n/g, '\n');
export const skillDir = (name) => join(SKILLS_ROOT, name);
export const readSkill = (name) => norm(readFileSync(join(skillDir(name), 'SKILL.md'), 'utf8'));

// Procura o arquivo da skill: o próprio caminho, depois references/<nome>.
function resolveFile(name, file) {
  for (const candidate of [join(skillDir(name), file), join(skillDir(name), 'references', file)]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  assert.ok(m, 'frontmatter ausente');
  return { fields: m[1], body: text.slice(m[0].length) };
}

export async function checkSkill(t, name, { refs = [], pins = {} } = {}) {
  const text = readSkill(name);

  await t.test(`${name}: frontmatter`, () => {
    const { fields } = frontmatter(text);
    assert.ok(fields.split('\n').includes(`name: ${name}`), 'name diferente do diretório');
    const d = fields.match(/^description:\s*(.+)$/m);
    assert.ok(d && d[1].trim().length >= MIN_DESCRIPTION, `description precisa de >= ${MIN_DESCRIPTION} caracteres`);
  });

  await t.test(`${name}: corpo <= ${MAX_BODY_LINES} linhas`, () => {
    assert.ok(frontmatter(text).body.split('\n').length <= MAX_BODY_LINES);
  });

  await t.test(`${name}: referências`, () => {
    const cited = [...text.matchAll(/references\/([\w.-]+\.md)/g)].map((m) => m[1]);
    for (const ref of new Set(cited)) {
      assert.ok(existsSync(join(skillDir(name), 'references', ref)), `referência citada não existe: ${ref}`);
      assert.ok(refs.includes(ref), `referência citada fora de refs: ${ref}`);
    }
    for (const ref of refs) assert.ok(cited.includes(ref), `ref esperada não é citada no SKILL.md: ${ref}`);
  });

  await t.test(`${name}: pins`, () => {
    for (const [file, strings] of Object.entries(pins)) {
      const path = resolveFile(name, file);
      assert.ok(path, `arquivo do pin não existe: ${file}`);
      const content = norm(readFileSync(path, 'utf8'));
      for (const s of strings) assert.ok(content.includes(s), `${file} não contém "${s}"`);
    }
  });

  await t.test(`${name}: higiene`, () => {
    const files = ['SKILL.md', ...refs.map((r) => join('references', r))];
    const denylist = loadDenylist();
    for (const f of files) {
      const content = readFileSync(join(skillDir(name), f), 'utf8');
      for (const [re, label] of PRIVATE) assert.doesNotMatch(content, re, `${f}: ${label}`);
      for (const term of denylist) assert.ok(!content.toLowerCase().includes(term.toLowerCase()), `${f}: termo da denylist local presente`);
    }
  });
}
