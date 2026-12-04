import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PRIVATE } from './helpers/privacy.mjs';

const read = (rel) => fs.readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const PAGE = 'docs/components/session-context.md';

test('session-context.md: títulos e tabela de ordens', () => {
  const t = read(PAGE);
  for (const h of ['H6', 'H7', 'aidevkit init', 'aidevkit dossier', 'Q8']) assert.ok(t.includes(h), h);
  for (const o of [10, 20, 30, 40, 50, 60, 80, 45, 46, 47, 48, 70]) {
    assert.match(t, new RegExp(`^\\| ${o} \\|`, 'm'), `ordem ${o}`);
  }
});

test('README cita init e dossier', () => {
  const t = read('README.md');
  assert.ok(t.includes('aidevkit init'));
  assert.ok(t.includes('aidevkit dossier'));
});

test('higiene: sem caminho de usuário/e-mail', () => {
  for (const f of [PAGE, 'README.md']) {
    const t = read(f);
    for (const [re, label] of PRIVATE) assert.doesNotMatch(t, re, `${f}: ${label}`);
  }
});
