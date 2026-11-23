import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findIngested } from './ingested.mjs';

const CONVERTED_AT = '2026-11-23T12:00:00.000Z';

function project(t, { state, source = 'docs/Acme.docx' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ingested-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, source), 'ACME');
  // fonte "antiga": mtime bem antes de convertedAt
  const old = new Date('2026-01-01T00:00:00Z');
  fs.utimesSync(path.join(root, source), old, old);
  if (state !== undefined) {
    fs.mkdirSync(path.join(root, 'docs/_ingested'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/_ingested/.ingest.json'), typeof state === 'string' ? state : JSON.stringify(state));
  }
  return root;
}

const STATE = {
  version: 1,
  sources: {
    'docs/Acme.docx': {
      sha256: 'a'.repeat(64),
      size: 4,
      convertedAt: CONVERTED_AT,
      slug: 'acme',
      parts: [
        { file: 'docs/_ingested/acme/01-visao-geral.md', title: 'Visao geral', lines: 3 },
        { file: 'docs/_ingested/acme/02-requisitos.md', title: 'Requisitos', lines: 3 },
      ],
    },
  },
};

test('acha entrada', (t) => {
  const root = project(t, { state: STATE });
  const r = findIngested({ root, file: 'docs/Acme.docx' });
  assert.equal(r.parts.length, 2);
  assert.deepEqual(r.parts[0], { file: 'docs/_ingested/acme/01-visao-geral.md', title: 'Visao geral' });
  assert.equal(r.indexFile, 'docs/_ingested/INDEX.md');
  assert.equal(r.stale, false);
});

test('caminho absoluto e barra invertida', (t) => {
  const root = project(t, { state: STATE });
  const a = findIngested({ root, file: 'docs/Acme.docx' });
  assert.deepEqual(findIngested({ root, file: path.join(root, 'docs', 'Acme.docx') }), a);
  assert.deepEqual(findIngested({ root, file: 'docs\\Acme.docx' }), a);
});

test('ausente, corrompido ou de outra fonte => null sem lançar', (t) => {
  assert.equal(findIngested({ root: project(t), file: 'docs/Acme.docx' }), null);
  assert.equal(findIngested({ root: project(t, { state: '{lixo' }), file: 'docs/Acme.docx' }), null);
  assert.equal(findIngested({ root: project(t, { state: STATE }), file: 'docs/Outro.docx' }), null);
  assert.equal(findIngested({ root: project(t, { state: { sources: null } }), file: 'docs/Acme.docx' }), null);
});

test('stale quando a fonte é mais nova que convertedAt', (t) => {
  const root = project(t, { state: STATE });
  const later = new Date(Date.parse(CONVERTED_AT) + 86400000);
  fs.utimesSync(path.join(root, 'docs/Acme.docx'), later, later);
  assert.equal(findIngested({ root, file: 'docs/Acme.docx' }).stale, true);
});

test('outDir customizado', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ingested-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'docs'));
  fs.mkdirSync(path.join(root, 'out'));
  fs.writeFileSync(path.join(root, 'docs/Acme.docx'), 'x');
  fs.writeFileSync(path.join(root, 'out/.ingest.json'), JSON.stringify(STATE));
  const r = findIngested({ root, file: 'docs/Acme.docx', outDir: 'out' });
  assert.equal(r.indexFile, 'out/INDEX.md');
});
