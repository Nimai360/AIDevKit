import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findHeavyDocs, offerDocsIngest } from '../../src/init/docs-offer.mjs';

const EXT = ['.docx', '.pdf', '.pptx', '.xlsx'];
const OUT = 'docs/_ingested';

function tree(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-offer-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const rel of files) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), 'x');
  }
  return root;
}
const config = { docsIngest: { outDir: OUT, extensions: EXT } };

test('lista só o relevante', (t) => {
  const root = tree(t, ['docs/a.docx', 'docs/b.PDF', 'node_modules/x.pdf', 'bin/y.xlsx', 'docs/_ingested/z.docx', 'sub/c.pptx', 'notas.txt', 'obj/o.docx', '.git/g.docx']);
  assert.deepEqual(findHeavyDocs({ root, extensions: EXT, outDir: OUT }), ['docs/a.docx', 'docs/b.PDF', 'sub/c.pptx']);
});

test('já ingerido não é oferecido', (t) => {
  const root = tree(t, ['docs/a.docx', 'docs/b.pdf']);
  fs.mkdirSync(path.join(root, OUT), { recursive: true });
  fs.writeFileSync(path.join(root, OUT, '.ingest.json'), JSON.stringify({ version: 1, sources: { 'docs/a.docx': { parts: [] } } }));
  assert.deepEqual(findHeavyDocs({ root, extensions: EXT, outDir: OUT }), ['docs/b.pdf']);
});

test('.ingest.json corrompido não quebra', (t) => {
  const root = tree(t, ['docs/a.docx']);
  fs.mkdirSync(path.join(root, OUT), { recursive: true });
  fs.writeFileSync(path.join(root, OUT, '.ingest.json'), 'lixo');
  assert.deepEqual(findHeavyDocs({ root, extensions: EXT, outDir: OUT }), ['docs/a.docx']);
});

test('profundidade máxima 6', (t) => {
  const root = tree(t, ['a/b/c/d/e/f/ok.docx', 'a/b/c/d/e/f/g/fundo.docx']);
  assert.deepEqual(findHeavyDocs({ root, extensions: EXT, outDir: OUT }), ['a/b/c/d/e/f/ok.docx']);
});

test('symlinks são ignorados', (t) => {
  const root = tree(t, ['real/a.docx']);
  try {
    fs.symlinkSync(path.join(root, 'real'), path.join(root, 'link'), 'junction');
    fs.symlinkSync(path.join(root, 'real', 'a.docx'), path.join(root, 'l.docx'), 'file');
  } catch {
    return t.skip('sem permissão para symlink');
  }
  assert.deepEqual(findHeavyDocs({ root, extensions: EXT, outDir: OUT }), ['real/a.docx']);
});

test('oferta', (t) => {
  const root = tree(t, ['docs/a.docx']);
  const r = offerDocsIngest({ root, config });
  assert.equal(r.id, 'docs-offer');
  assert.equal(r.status, 'offer');
  assert.deepEqual(r.files, ['docs/a.docx']);
  assert.ok(r.message.includes('deviakit docs-ingest docs/a.docx'));
  assert.deepEqual(fs.readdirSync(path.join(root, 'docs')), ['a.docx'], 'nunca converte');
});

test('sem documentos => skipped', (t) => {
  const r = offerDocsIngest({ root: tree(t, ['notas.txt']), config });
  assert.equal(r.status, 'skipped');
  assert.deepEqual(r.files, []);
});

test('muitos arquivos: no máximo 5 caminhos e (+20)', (t) => {
  const root = tree(t, Array.from({ length: 25 }, (_, i) => `docs/f${String(i).padStart(2, '0')}.docx`));
  const r = offerDocsIngest({ root, config });
  assert.equal(r.files.length, 25);
  assert.equal((r.message.match(/docs\/f\d\d\.docx/g) ?? []).length, 5);
  assert.ok(r.message.includes('(+20)'));
});

test('sem config usa defaults', (t) => {
  const root = tree(t, ['docs/a.docx']);
  assert.equal(offerDocsIngest({ root }).status, 'offer');
});
