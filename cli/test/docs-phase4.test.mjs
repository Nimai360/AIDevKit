import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PRIVATE } from './helpers/privacy.mjs';

const read = (rel) => fs.readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const PAGE = 'docs/components/session-context.md';

test('session-context.md: títulos e tabela de ordens', () => {
  const t = read(PAGE);
  for (const h of ['H6', 'H7', 'deviakit init', 'deviakit dossier', 'Q8']) assert.ok(t.includes(h), h);
  for (const o of [10, 20, 30, 40, 50, 60, 80, 45, 46, 47, 48, 70]) {
    assert.match(t, new RegExp(`^\\| ${o} \\|`, 'm'), `ordem ${o}`);
  }
});

test('ordens da página conferem com contracts/init-steps.md', () => {
  const contract = read('specs/004-fase-4-contexto-sessao/contracts/init-steps.md');
  const rows = (s) => [...s.matchAll(/^\| (\d+) \| `([a-z-]+)` \|/gm)].map((m) => `${m[1]}:${m[2]}`).sort();
  assert.deepEqual(rows(read(PAGE)), rows(contract));
});

test('README cita init e dossier', () => {
  const t = read('README.md');
  assert.ok(t.includes('deviakit init'));
  assert.ok(t.includes('deviakit dossier'));
});

test('higiene: sem caminho de usuário/e-mail', () => {
  for (const f of [PAGE, 'README.md']) {
    const t = read(f);
    for (const [re, label] of PRIVATE) assert.doesNotMatch(t, re, `${f}: ${label}`);
  }
});
