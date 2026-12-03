import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main } from '../src/dossier.mjs';
import { dossierTemplate } from '../../plugins/deviakit-core/hooks/lib/dossier.mjs';
import { makeProject, treeHash, write } from './init/helpers.mjs';

const CLI = fileURLToPath(new URL('../bin/deviakit.mjs', import.meta.url));
const project = () => makeProject({ files: { '.deviakit/config.json': '{}\n' } });
const dk = (root, ...p) => path.join(root, '.deviakit', ...p);

async function dossier(root, argv, cwd = root) {
  const out = []; const err = [];
  const code = await main(argv, { out: (l) => out.push(l), err: (l) => err.push(l), cwd });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('cria e ativa', async () => {
  const root = project();
  const r = await dossier(root, ['Fase 4 sessão']);
  assert.equal(r.code, 0, r.err);
  assert.equal(fs.readFileSync(dk(root, 'dossiers', 'fase-4-sessao.md'), 'utf8'), dossierTemplate('fase-4-sessao'));
  assert.equal(fs.readFileSync(dk(root, 'active-dossier'), 'utf8'), 'fase-4-sessao\n');
  assert.match(r.out, /dossiê ativo: fase-4-sessao/);
});

test('repetir não reescreve (edição manual sobrevive)', async () => {
  const root = project();
  await dossier(root, ['x']);
  const f = dk(root, 'dossiers', 'x.md');
  fs.appendFileSync(f, '\n## Extra\n- manual\n');
  const before = fs.readFileSync(f, 'utf8');
  const mtime = fs.statSync(f).mtimeMs;
  await new Promise((r) => setTimeout(r, 20));
  const r = await dossier(root, ['x']);
  assert.equal(r.code, 0);
  assert.equal(fs.readFileSync(f, 'utf8'), before);
  assert.equal(fs.statSync(f).mtimeMs, mtime);
});

test('trocar ativo mantém o primeiro arquivo', async () => {
  const root = project();
  await dossier(root, ['um']);
  await dossier(root, ['dois']);
  assert.equal(fs.readFileSync(dk(root, 'active-dossier'), 'utf8'), 'dois\n');
  assert.ok(fs.existsSync(dk(root, 'dossiers', 'um.md')));
});

test('sem nome: mostra o ativo ou "nenhum dossiê ativo"', async () => {
  const root = project();
  let r = await dossier(root, []);
  assert.equal(r.code, 0);
  assert.equal(r.out, 'nenhum dossiê ativo');
  await dossier(root, ['x']);
  r = await dossier(root, []);
  assert.equal(r.out, 'dossiê ativo: x');
});

test('--list: ordem alfabética com * no ativo', async () => {
  const root = project();
  for (const n of ['b', 'c', 'a']) await dossier(root, [n]);
  await dossier(root, ['b']);
  const r = await dossier(root, ['--list']);
  assert.deepEqual(r.out.split('\n'), ['  a', '* b', '  c']);
});

test('rejeita nomes perigosos: exit 2 e nada escrito (nem fora do projeto)', async () => {
  for (const bad of ['..', 'a/b', 'a\\b', 'a/../../x', '!!!']) {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'acme-iso-'));
    const root = path.join(parent, 'proj');
    fs.mkdirSync(path.join(root, '.deviakit'), { recursive: true });
    fs.writeFileSync(path.join(root, '.deviakit', 'config.json'), '{}\n');
    const outsideBefore = fs.readdirSync(parent).sort();
    const h = treeHash(root);
    const r = await dossier(root, [bad]);
    assert.equal(r.code, 2, bad);
    assert.equal(treeHash(root), h, bad);
    assert.deepEqual(fs.readdirSync(parent).sort(), outsideBefore, bad);
  }
});

test('sem .deviakit: exit 1 citando deviakit init', async () => {
  const r = await dossier(makeProject(), ['x']);
  assert.equal(r.code, 1);
  assert.match(r.err, /deviakit init/);
});

test('subpasta: escreve na raiz do projeto', async () => {
  const root = project();
  write(path.join(root, 'src', 'a', 'f.txt'), '');
  const r = await dossier(root, ['x'], path.join(root, 'src', 'a'));
  assert.equal(r.code, 0, r.err);
  assert.ok(fs.existsSync(dk(root, 'dossiers', 'x.md')));
  assert.ok(!fs.existsSync(path.join(root, 'src', 'a', '.deviakit')));
});

test('escrita atômica: nenhum temporário sobra', async () => {
  const root = project();
  await dossier(root, ['x']);
  assert.deepEqual(fs.readdirSync(dk(root)).filter((f) => f.includes('.deviakit-tmp-')), []);
});

test('CLI real: dossier --bogus → status 2 e uso no stderr', () => {
  const r = spawnSync(process.execPath, [CLI, 'dossier', '--bogus'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /uso: deviakit dossier/);
});
