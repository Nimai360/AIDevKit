import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const files = [
  ...fs.readdirSync(ROOT).filter((f) => f.endsWith('.md')).map((f) => path.join(ROOT, f)),
  ...['docs', 'docs/components', 'docs/decisions'].flatMap((d) =>
    fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith('.md')).map((f) => path.join(ROOT, d, f))),
];

test('links markdown relativos apontam para arquivos existentes', () => {
  const broken = [];
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8').replace(/```[\s\S]*?```/g, '');
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = m[1].split('#')[0];
      if (!target || /^[a-z]+:/i.test(target)) continue;
      if (!fs.existsSync(path.resolve(path.dirname(f), target))) broken.push(`${path.relative(ROOT, f)} -> ${m[1]}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('README.md e README.pt-BR.md linkam um ao outro', () => {
  assert.match(fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8'), /\]\(README\.pt-BR\.md\)/);
  assert.match(fs.readFileSync(path.join(ROOT, 'README.pt-BR.md'), 'utf8'), /\]\(README\.md\)/);
});
