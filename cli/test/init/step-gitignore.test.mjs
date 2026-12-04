import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { run, id, order } from '../../src/init/steps/gitignore.mjs';
import { makeProject, tmpDir, write } from './helpers.mjs';

const home = tmpDir('acme-home-');
const ctxOf = (root, { ignore = [], dryRun = false } = {}) => ({ root, ignore, flags: { dryRun, home } });
const gi = (root) => path.join(root, '.gitignore');
const rd = (root) => fs.readFileSync(gi(root), 'utf8');

const BLOCK = [
  '# >>> aidevkit', '.aidevkit/boundaries.json', '.aidevkit/testmap.json', '.aidevkit/graph.merged.json', '.aidevkit/state/',
  '.aidevkit/active-dossier', '.aidevkit/dossiers/', 'graphify-out/cache/', '.serena/cache/', '.serena/project.local.yml', '# <<< aidevkit',
];
const block = (eol = '\n', drop = []) => BLOCK.filter((l) => !drop.includes(l)).join(eol);

test('metadados', () => { assert.equal(id, 'gitignore'); assert.equal(order, 60); });

test('arquivo novo: bloco do contrato terminando em \\n', async () => {
  const root = makeProject();
  await run(ctxOf(root));
  assert.equal(rd(root), block() + '\n');
});

test('dossier.versioned=true remove a linha; voltar a false a recoloca no mesmo lugar', async () => {
  const root = makeProject({ files: { '.aidevkit/config.json': '{"dossier":{"versioned":true}}' } });
  await run(ctxOf(root));
  assert.equal(rd(root), block('\n', ['.aidevkit/dossiers/']) + '\n');
  write(path.join(root, '.aidevkit', 'config.json'), '{"dossier":{"versioned":false}}');
  await run(ctxOf(root));
  assert.equal(rd(root), block() + '\n');
});

test('preserva CRLF e BOM: linha em branco antes, bytes anteriores idênticos', async () => {
  const root = makeProject();
  fs.writeFileSync(gi(root), '﻿node_modules/\r\n');
  await run(ctxOf(root));
  assert.equal(rd(root), '﻿node_modules/\r\n\r\n' + block('\r\n') + '\r\n');
});

test('sem newline final: separa com linha em branco', async () => {
  const root = makeProject({ files: { '.gitignore': 'dist/' } });
  await run(ctxOf(root));
  assert.equal(rd(root), 'dist/\n\n' + block() + '\n');
});

test('bloco antigo no meio é substituído no lugar', async () => {
  const old = ['# >>> aidevkit', '.aidevkit/state/', '# <<< aidevkit'].join('\n');
  const root = makeProject({ files: { '.gitignore': `antes/\n${old}\ndepois/\n` } });
  await run(ctxOf(root));
  assert.equal(rd(root), `antes/\n${block()}\ndepois/\n`);
});

test('abertura sem fechamento: warn e arquivo inalterado', async () => {
  const body = 'a/\n# >>> aidevkit\n.aidevkit/state/\n';
  const root = makeProject({ files: { '.gitignore': body } });
  const out = await run(ctxOf(root));
  assert.equal(out.level, 'warn');
  assert.equal(rd(root), body);
});

test('ctx.ignore: sem duplicar, depois das linhas fixas e antes do fechamento', async () => {
  const root = makeProject();
  await run(ctxOf(root, { ignore: ['x/y', 'x/y', 'z/'] }));
  const lines = rd(root).split('\n');
  assert.equal(lines.filter((l) => l === 'x/y').length, 1);
  const i = lines.indexOf('x/y');
  assert.equal(lines[i + 1], 'z/');
  assert.equal(lines[i + 2], '# <<< aidevkit');
  assert.ok(i > lines.indexOf('.serena/project.local.yml'));
});

test('2ª execução idêntica; dry-run não toca o arquivo', async () => {
  const root = makeProject({ files: { '.gitignore': 'dist/\n' } });
  await run(ctxOf(root));
  const first = rd(root);
  const mtime = fs.statSync(gi(root)).mtimeMs;
  await run(ctxOf(root));
  assert.equal(rd(root), first);
  assert.equal(fs.statSync(gi(root)).mtimeMs, mtime, 'sem reescrita');
  const fresh = makeProject();
  const out = await run(ctxOf(fresh, { dryRun: true }));
  assert.equal(out.detail, 'dry-run');
  assert.ok(!fs.existsSync(gi(fresh)));
});

test('configDir da conta: dossier.versioned vem de <dir>/aidevkit/config.json', async () => {
  const dir = tmpDir('acme-acct-');
  write(path.join(dir, 'aidevkit', 'config.json'), '{"dossier":{"versioned":true}}');
  const root = makeProject();
  await run({ ...ctxOf(root), flags: { dryRun: false, home: tmpDir('acme-empty-') }, configDir: dir });
  assert.doesNotMatch(fs.readFileSync(gi(root), 'utf8'), /\.aidevkit\/dossiers\//);
});
