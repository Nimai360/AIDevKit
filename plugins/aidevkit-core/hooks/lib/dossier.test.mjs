import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as dossier from './dossier.mjs';
import * as graphRefresh from './graph-refresh.mjs';

const { slugifyDossier, isValidSlug, dossierTemplate, parseDossier, dossierPaths, readActiveDossier, findProjectRoot } = dossier;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'acme-dossier-'));

test('slugify', () => {
  const cases = [
    ['Fase 4 — Sessão', 'fase-4-sessao'], ['ação.v2', 'acao.v2'], ['  ..  ', null], ['', null],
    ['../etc/passwd', 'etc-passwd'], ['a..b', 'a-b'], ['.hidden', 'hidden'],
  ];
  for (const [input, want] of cases) assert.equal(slugifyDossier(input), want, JSON.stringify(input));
  const long = slugifyDossier('A'.repeat(100));
  assert.equal(long.length, 64);
  for (const [input] of cases) { const s = slugifyDossier(input); if (s !== null) assert.ok(isValidSlug(s), s); }
  assert.ok(isValidSlug(long));
});

test('isValidSlug', () => {
  for (const ok of ['a', 'fase-4.x']) assert.equal(isValidSlug(ok), true, ok);
  for (const bad of ['-a', 'a/b', 'a b', '', 'a..b', 'a'.repeat(65)]) assert.equal(isValidSlug(bad), false, bad);
});

test('template', () => {
  const t = dossierTemplate('x');
  assert.ok(t.startsWith('# Dossiê: x\n'));
  const heads = [...t.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(heads, ['Spec', 'Tarefa atual', 'Próximo passo', 'Pendências', 'Decisões', 'Arquivos tocados', 'Testes', 'Premissas']);
  assert.ok(t.endsWith('\n'));
  assert.ok(!t.includes('\r'));
  const { sections } = parseDossier(t);
  assert.equal(sections.size, 8);
  for (const [name, lines] of sections) assert.deepEqual(lines, [], name);
});

test('parseDossier', () => {
  const text = '# Dossiê: x\n\n## Próximo passo\n- ligar H6\n<!-- x\ny -->\n\n## Pendências\n- a\n- b';
  for (const t of [text, text.replace(/\n/g, '\r\n')]) {
    const p = parseDossier(t);
    assert.deepEqual(p.sections.get('proximo passo'), ['- ligar H6']);
    assert.deepEqual(p.sections.get('pendencias'), ['- a', '- b']);
    assert.equal(p.title, 'x');
  }
});

test('readActiveDossier', () => {
  const root = tmp();
  const p = dossierPaths(root);
  assert.equal(readActiveDossier(root), null);
  fs.mkdirSync(p.dossiers, { recursive: true });
  fs.writeFileSync(p.active, 'x\n');
  assert.equal(readActiveDossier(root), null, 'sem dossiers/x.md');
  fs.writeFileSync(path.join(p.dossiers, 'x.md'), dossierTemplate('x'));
  assert.deepEqual(readActiveDossier(root), { slug: 'x', file: path.join(p.dossiers, 'x.md') });
  for (const raw of ['x\r\n', '﻿x\n']) {
    fs.writeFileSync(p.active, raw);
    assert.equal(readActiveDossier(root).slug, 'x', JSON.stringify(raw));
  }
  for (const raw of ['a/b', '..', '../x', '', '\n']) {
    fs.writeFileSync(p.active, raw);
    assert.equal(readActiveDossier(root), null, JSON.stringify(raw));
  }
});

test('findProjectRoot é o da Fase 3', () => {
  assert.equal(findProjectRoot, graphRefresh.findProjectRoot);
});

test('findProjectRoot: sobe até .aidevkit, sem ele null, limite 8', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.aidevkit'));
  const deep = path.join(root, 'src', 'a', 'b');
  fs.mkdirSync(deep, { recursive: true });
  assert.equal(findProjectRoot(deep), root);
  const none = tmp();
  assert.equal(findProjectRoot(path.join(none)), null);
  let far = root;
  for (let i = 0; i < 9; i++) far = path.join(far, `n${i}`);
  fs.mkdirSync(far, { recursive: true });
  assert.equal(findProjectRoot(far), null, '9 níveis acima');
  assert.equal(findProjectRoot(path.dirname(far)), root, '8 níveis acima');
});
