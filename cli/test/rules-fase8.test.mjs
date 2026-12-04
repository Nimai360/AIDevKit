import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.join(root, 'home', 'rules', 'aidevkit');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

function pathsOf(text) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
  return [...fm.matchAll(/^ {2}- "(.*)"\s*$/gm)].map((m) => m[1]);
}

test('rules: pasta contém exatamente review-focus.md e csharp-review.md', () => {
  assert.ok(fs.existsSync(dir), 'home/rules/aidevkit ausente');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['csharp-review.md', 'review-focus.md']);
});

test('rules: frontmatter paths', () => {
  assert.deepEqual(pathsOf(read('review-focus.md')), ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx', '**/*.mjs', '**/*.py']);
  assert.deepEqual(pathsOf(read('csharp-review.md')), ['**/*.cs']);
});

test('rules: review-focus conteúdo', () => {
  const t = read('review-focus.md');
  for (const s of ['Falha silenciosa', 'Desenho de tipos', 'affaan-m/ECC', 'csharp-review.md']) assert.ok(t.includes(s), s);
});

test('rules: csharp-review conteúdo', () => {
  const t = read('csharp-review.md');
  for (const s of ['inherit-legacy-style', 'TargetFrameworkVersion', 'BinaryFormatter', 'throw ex;', 'ConfigureAwait(false)', '[SEVERIDADE]', 'affaan-m/ECC']) {
    assert.ok(t.includes(s), s);
  }
  for (const s of ['legado daqui', 'artifacts-path', 'Meu Drive']) assert.ok(!t.includes(s), `não deve conter ${s}`);
});

test('rules: sem caminho de unidade nem termos privados', () => {
  for (const f of ['review-focus.md', 'csharp-review.md']) {
    const t = read(f);
    assert.ok(!/\b[A-Z]:[\\/]/.test(t), `${f}: caminho de unidade`);
    for (const s of ['PRIVATE', 'loadDenylist']) assert.ok(!t.includes(s), `${f}: ${s}`);
  }
});
