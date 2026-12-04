import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { run, id, order } from '../../src/init/steps/dotdir.mjs';
import { parseLessons } from '../../../plugins/aidevkit-core/hooks/lib/session-brief.mjs';
import { makeProject, treeHash } from './helpers.mjs';

const ctxOf = (root, dryRun = false) => ({ root, flags: { dryRun } });
const dk = (root, ...p) => path.join(root, '.aidevkit', ...p);

test('metadados', () => { assert.equal(id, 'dotdir'); assert.equal(order, 50); });

test('cria tudo em projeto vazio', async () => {
  const root = makeProject();
  await run(ctxOf(root));
  assert.ok(fs.statSync(dk(root, 'dossiers')).isDirectory());
  assert.ok(fs.statSync(dk(root, 'state')).isDirectory());
  assert.equal(fs.readFileSync(dk(root, 'config.json'), 'utf8'), '{\n  "dossier": {\n    "versioned": false\n  }\n}\n');
  const lessons = fs.readFileSync(dk(root, 'lessons.md'), 'utf8');
  assert.deepEqual(parseLessons(lessons), []);
  assert.ok(lessons.includes('# Lições do projeto'));
  const outside = lessons.replace(/<!--[\s\S]*?-->/g, '');
  assert.ok(lessons.includes('lesson-loop'));
  assert.ok(!outside.includes('lesson-loop'), 'lesson-loop só dentro de comentário HTML');
});

test('não sobrescreve arquivos editados pelo usuário', async () => {
  const root = makeProject({ files: { '.aidevkit/config.json': '{"dossier":{"versioned":true}}', '.aidevkit/lessons.md': '# meu\n' } });
  await run(ctxOf(root));
  assert.equal(fs.readFileSync(dk(root, 'config.json'), 'utf8'), '{"dossier":{"versioned":true}}');
  assert.equal(fs.readFileSync(dk(root, 'lessons.md'), 'utf8'), '# meu\n');
});

test('config inválido: warn e bytes inalterados', async () => {
  const root = makeProject({ files: { '.aidevkit/config.json': '{nope' } });
  const out = await run(ctxOf(root));
  assert.ok(out.some((o) => o.level === 'warn'));
  assert.equal(fs.readFileSync(dk(root, 'config.json'), 'utf8'), '{nope');
});

test('dry-run não cria nada; 2ª execução não altera treeHash', async () => {
  const root = makeProject();
  const h0 = treeHash(root);
  const out = await run(ctxOf(root, true));
  assert.ok(out.every((o) => o.level === 'warn' && o.detail === 'dry-run'));
  assert.equal(treeHash(root), h0);
  assert.ok(!fs.existsSync(dk(root)));
  await run(ctxOf(root));
  const h1 = treeHash(root);
  await run(ctxOf(root));
  assert.equal(treeHash(root), h1);
});
