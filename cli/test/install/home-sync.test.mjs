import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { syncHome, hashFile } from '../../src/install/home-sync.mjs';

const put = (f, c) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); };
function setup() {
  const kit = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-hs-kit-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-hs-home-'));
  put(path.join(kit, 'home', 'A.md'), 'v1\n');
  put(path.join(kit, 'home', 'sub', 'B.md'), 'b1\n');
  put(path.join(kit, 'home', 'settings.fragment.json'), '{}');
  return {
    kit, home,
    dest: (r) => path.join(home, '.claude', r),
    state: path.join(home, '.claude', 'deviakit', 'sync-state.json'),
  };
}

test('destino ausente copia; fragment ignorado; estado gravado', () => {
  const s = setup();
  const r = syncHome(s.kit, path.join(s.home, '.claude'));
  assert.deepEqual(r.copied.sort(), ['A.md', 'sub/B.md']);
  assert.equal(fs.readFileSync(s.dest('sub/B.md'), 'utf8'), 'b1\n');
  assert.equal(fs.existsSync(s.dest('settings.fragment.json')), false);
  const st = JSON.parse(fs.readFileSync(s.state, 'utf8'));
  assert.equal(st['A.md'], hashFile(path.join(s.kit, 'home', 'A.md')));
});

test('destino == kit: unchanged', () => {
  const s = setup();
  put(s.dest('A.md'), 'v1\n'); put(s.dest('sub/B.md'), 'b1\n');
  const r = syncHome(s.kit, path.join(s.home, '.claude'));
  assert.deepEqual(r.unchanged.sort(), ['A.md', 'sub/B.md']);
  assert.deepEqual(r.copied, []);
});

test('destino == último sync: copia versão nova', () => {
  const s = setup();
  syncHome(s.kit, path.join(s.home, '.claude'));
  put(path.join(s.kit, 'home', 'A.md'), 'v2\n');
  const r = syncHome(s.kit, path.join(s.home, '.claude'));
  assert.deepEqual(r.copied, ['A.md']);
  assert.equal(fs.readFileSync(s.dest('A.md'), 'utf8'), 'v2\n');
  assert.equal(JSON.parse(fs.readFileSync(s.state, 'utf8'))['A.md'], hashFile(s.dest('A.md')));
});

test('destino editado pelo usuário: conflito, não sobrescreve, estado intacto', () => {
  const s = setup();
  syncHome(s.kit, path.join(s.home, '.claude'));
  const before = fs.readFileSync(s.state, 'utf8');
  put(s.dest('A.md'), 'user\n');
  put(path.join(s.kit, 'home', 'A.md'), 'v2\n');
  const r = syncHome(s.kit, path.join(s.home, '.claude'));
  assert.equal(r.conflicts.length, 1);
  assert.equal(r.conflicts[0].file, 'A.md');
  assert.match(r.conflicts[0].diff, /^- user$/m);
  assert.match(r.conflicts[0].diff, /^\+ v2$/m);
  assert.equal(fs.readFileSync(s.dest('A.md'), 'utf8'), 'user\n');
  assert.equal(fs.readFileSync(s.state, 'utf8'), before);
});

test('primeira execução sem estado e destino != kit: conflito', () => {
  const s = setup();
  put(s.dest('A.md'), 'mine\n');
  const r = syncHome(s.kit, path.join(s.home, '.claude'));
  assert.deepEqual(r.conflicts.map((c) => c.file), ['A.md']);
  assert.equal(fs.readFileSync(s.dest('A.md'), 'utf8'), 'mine\n');
});

test('unchanged registra estado', () => {
  const s = setup();
  put(s.dest('A.md'), 'v1\n');
  syncHome(s.kit, path.join(s.home, '.claude'));
  assert.equal(JSON.parse(fs.readFileSync(s.state, 'utf8'))['A.md'], hashFile(s.dest('A.md')));
});

test('dryRun não escreve nada, mas reporta', () => {
  const s = setup();
  const r = syncHome(s.kit, path.join(s.home, '.claude'), { dryRun: true });
  assert.equal(r.copied.length, 2);
  assert.equal(fs.existsSync(path.join(s.home, '.claude')), false);
});

test('diff de conflito <= 40 linhas com marcador, CRLF normalizado', () => {
  const s = setup();
  const big = (p) => Array.from({ length: 100 }, (_, i) => `${p}${i}`).join('\r\n') + '\r\n';
  put(path.join(s.kit, 'home', 'A.md'), big('k'));
  put(s.dest('A.md'), big('u'));
  const d = syncHome(s.kit, path.join(s.home, '.claude')).conflicts[0].diff;
  const lines = d.split('\n');
  assert.equal(lines.length, 40);
  assert.match(lines[39], /^… \(\+\d+ linhas\)$/);
  assert.ok(!d.includes('\r'));
});

test('diff curto identifica só linhas alteradas', () => {
  const s = setup();
  put(path.join(s.kit, 'home', 'A.md'), 'a\nb\nc\n');
  put(s.dest('A.md'), 'a\nX\nc\n');
  assert.equal(syncHome(s.kit, path.join(s.home, '.claude')).conflicts[0].diff, '- X\n+ b');
});

test('retomada após conflito: resolve manualmente → unchanged + estado; kit novo → copied', () => {
  const s = setup();
  put(s.dest('A.md'), 'mine\n');
  assert.equal(syncHome(s.kit, path.join(s.home, '.claude')).conflicts.length, 1);
  put(s.dest('A.md'), 'v1\n');
  const r = syncHome(s.kit, path.join(s.home, '.claude'));
  assert.deepEqual(r.unchanged.sort(), ['A.md', 'sub/B.md']);
  assert.equal(JSON.parse(fs.readFileSync(s.state, 'utf8'))['A.md'], hashFile(s.dest('A.md')));
  put(path.join(s.kit, 'home', 'A.md'), 'v2\n');
  assert.deepEqual(syncHome(s.kit, path.join(s.home, '.claude')).copied, ['A.md']);
  assert.equal(fs.readFileSync(s.dest('A.md'), 'utf8'), 'v2\n');
});

test('dryRun com destino == kit e sem estado não cria estado', () => {
  const s = setup();
  put(s.dest('A.md'), 'v1\n'); put(s.dest('sub/B.md'), 'b1\n');
  const r = syncHome(s.kit, path.join(s.home, '.claude'), { dryRun: true });
  assert.deepEqual(r.unchanged.sort(), ['A.md', 'sub/B.md']);
  assert.equal(fs.existsSync(s.state), false);
});

test('dryRun com destino == último sync não atualiza estado nem destino', () => {
  const s = setup();
  syncHome(s.kit, path.join(s.home, '.claude'));
  const before = fs.readFileSync(s.state, 'utf8');
  put(path.join(s.kit, 'home', 'A.md'), 'v2\n');
  const r = syncHome(s.kit, path.join(s.home, '.claude'), { dryRun: true });
  assert.deepEqual(r.copied, ['A.md']);
  assert.equal(fs.readFileSync(s.state, 'utf8'), before);
  assert.equal(fs.readFileSync(s.dest('A.md'), 'utf8'), 'v1\n');
});

test('sync-state.json corrompido: trata como sem estado → conflito', () => {
  const s = setup();
  syncHome(s.kit, path.join(s.home, '.claude'));
  put(s.state, '{not json');
  put(path.join(s.kit, 'home', 'A.md'), 'v2\n');
  const r = syncHome(s.kit, path.join(s.home, '.claude'));
  assert.deepEqual(r.conflicts.map((c) => c.file), ['A.md']);
  assert.equal(fs.readFileSync(s.dest('A.md'), 'utf8'), 'v1\n');
});

test('home-sync: rules via link', (t) => {
  const s = setup();
  put(path.join(s.kit, 'home', 'rules', 'deviakit', 'a.md'), 'r1\n');
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-hs-out-'));
  put(path.join(outside, 'user.md'), 'mine\n');
  const link = s.dest('rules');
  fs.mkdirSync(path.dirname(link), { recursive: true });
  try { fs.symlinkSync(outside, link, 'junction'); } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') return t.skip('symlink não permitido');
    throw e;
  }
  syncHome(s.kit, path.join(s.home, '.claude'));
  assert.equal(fs.readFileSync(path.join(outside, 'deviakit', 'a.md'), 'utf8'), 'r1\n');
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(outside, 'user.md'), 'utf8'), 'mine\n');
});

test('home-sync: rules link quebrado', (t) => {
  const s = setup();
  put(path.join(s.kit, 'home', 'rules', 'deviakit', 'review-focus.md'), 'r1\n');
  put(path.join(s.kit, 'home', 'rules', 'deviakit', 'csharp-review.md'), 'r2\n');
  put(path.join(s.kit, 'home', 'statusline', 'statusline.mjs'), 's1\n');
  const gone = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-hs-gone-'));
  const link = s.dest('rules');
  fs.mkdirSync(path.dirname(link), { recursive: true });
  try { fs.symlinkSync(gone, link, 'junction'); } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') return t.skip('symlink não permitido');
    throw e;
  }
  fs.rmSync(gone, { recursive: true, force: true });
  const r = syncHome(s.kit, path.join(s.home, '.claude'));
  assert.deepEqual(r.failed.map((f) => f.file).sort(), ['rules/deviakit/csharp-review.md', 'rules/deviakit/review-focus.md']);
  assert.ok(r.failed.every((f) => typeof f.reason === 'string' && f.reason));
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(s.dest('statusline/statusline.mjs'), 'utf8'), 's1\n');
  assert.equal(fs.readFileSync(s.dest('A.md'), 'utf8'), 'v1\n');
  const st = JSON.parse(fs.readFileSync(s.state, 'utf8'));
  assert.equal(st['rules/deviakit/review-focus.md'], undefined);
});
