import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { ingestSources } from '../../src/docs-ingest/ingest.mjs';
import { fakeRunner } from '../helpers/fake-runner.mjs';

const MD3 = '# Visao geral\n\nTexto da visao.\n\n# Requisitos\n\nTexto dos requisitos.\n\n# Riscos\n\nTexto dos riscos.\n';
const MD2 = '# Visao geral\n\nTexto da visao.\n\n# Requisitos\n\nTexto dos requisitos.\n';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const NOW = new Date('2026-11-23T12:00:00.000Z');
const config = { docsIngest: { outDir: 'docs/_ingested', maxLines: 400 } };
const DATA_ROW = /^\| (?!Título|---)/;

function project(t, files = { 'docs/Acme.docx': 'ACME-1' }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ingest-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [rel, bytes] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), bytes);
  }
  return root;
}
const md = (stdout = MD3) => fakeRunner({ markitdown: () => ({ stdout }) });
const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = (root, rel) => fs.existsSync(path.join(root, rel));
const mdCalls = (r) => r.calls.filter((c) => c.startsWith('markitdown')).length;
const rows = (root) => read(root, 'docs/_ingested/INDEX.md').split('\n').filter((l) => DATA_ROW.test(l));
const run = (root, runner, extra = {}) =>
  ingestSources({ root, files: ['docs/Acme.docx'], runner, config, now: () => NOW, ...extra });

test('3 seções geram 3 partes + INDEX', async (t) => {
  const root = project(t);
  const r = await run(root, md());
  for (const f of ['01-visao-geral', '02-requisitos', '03-riscos']) assert.ok(exists(root, `docs/_ingested/acme/${f}.md`), f);
  assert.ok(read(root, 'docs/_ingested/INDEX.md').includes('| Visao geral | acme/01-visao-geral.md | Texto da visao. |'));
  assert.equal(rows(root).length, 3);
  assert.deepEqual(r.results[0], { source: 'docs/Acme.docx', status: 'converted', parts: 3 });
});

test('cabeçalho de origem', async (t) => {
  const root = project(t);
  await run(root, md());
  const head = `<!-- aidevkit:ingested\nfonte: docs/Acme.docx\nsha256: ${sha('ACME-1')}\nconvertido-em: ${NOW.toISOString()}\nparte: 1/3\n-->\n\n# Visao geral`;
  assert.ok(read(root, 'docs/_ingested/acme/01-visao-geral.md').startsWith(head));
});

test('.ingest.json', async (t) => {
  const root = project(t);
  await run(root, md());
  const st = JSON.parse(read(root, 'docs/_ingested/.ingest.json'));
  const s = st.sources['docs/Acme.docx'];
  assert.equal(st.version, 1);
  assert.equal(s.sha256, sha('ACME-1'));
  assert.equal(s.parts.length, 3);
  for (const p of s.parts) assert.ok(p.file && p.title && Number.isInteger(p.lines));
});

test('2ª execução não escreve', async (t) => {
  const root = project(t);
  const runner = md();
  await run(root, runner);
  const dir = path.join(root, 'docs/_ingested');
  const files = fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile());
  const m1 = files.map((f) => fs.statSync(f).mtimeMs);
  await new Promise((r) => setTimeout(r, 30));
  const r2 = await run(root, runner, { now: () => new Date('2027-01-01T00:00:00Z') });
  assert.equal(r2.results[0].status, 'unchanged');
  assert.deepEqual(r2.changedFiles, []);
  assert.equal(mdCalls(runner), 1);
  assert.deepEqual(files.map((f) => fs.statSync(f).mtimeMs), m1);
});

test('mesmo conteúdo, mtime novo', async (t) => {
  const root = project(t);
  const runner = md();
  await run(root, runner);
  const later = new Date(Date.now() + 86400000);
  fs.utimesSync(path.join(root, 'docs/Acme.docx'), later, later);
  assert.equal((await run(root, runner)).results[0].status, 'unchanged');
});

test('hash mudou', async (t) => {
  const root = project(t);
  await run(root, md());
  fs.writeFileSync(path.join(root, 'docs/Acme.docx'), 'ACME-2');
  const later = new Date('2026-12-01T00:00:00.000Z');
  const r = await run(root, md(MD2), { now: () => later });
  assert.equal(r.results[0].status, 'converted');
  assert.ok(!exists(root, 'docs/_ingested/acme/03-riscos.md'));
  const st = JSON.parse(read(root, 'docs/_ingested/.ingest.json'));
  assert.equal(st.sources['docs/Acme.docx'].parts.length, 2);
  assert.equal(st.sources['docs/Acme.docx'].convertedAt, later.toISOString());
  assert.equal(rows(root).length, 2);
  assert.ok(read(root, 'docs/_ingested/acme/01-visao-geral.md').includes(`convertido-em: ${later.toISOString()}`));
});

test('dry-run', async (t) => {
  const root = project(t);
  const r = await run(root, md(), { dryRun: true });
  assert.deepEqual(fs.readdirSync(path.join(root, 'docs')), ['Acme.docx']);
  assert.equal(r.results[0].status, 'converted');
});

test('markitdown ausente', async (t) => {
  const root = project(t);
  const r = await run(root, fakeRunner({}));
  assert.equal(r.results[0].status, 'error');
  assert.ok(r.results[0].error.includes('markitdown não encontrado'));
  assert.deepEqual(fs.readdirSync(path.join(root, 'docs')), ['Acme.docx']);
});

test('conversão com exit != 0 preserva arquivos anteriores', async (t) => {
  const root = project(t);
  await run(root, md());
  fs.writeFileSync(path.join(root, 'docs/Acme.docx'), 'ACME-2');
  const r = await run(root, fakeRunner({ markitdown: { code: 1, stderr: 'boom' } }));
  assert.equal(r.results[0].status, 'error');
  assert.ok(r.results[0].error.includes('boom'));
  assert.ok(exists(root, 'docs/_ingested/acme/03-riscos.md'));
  assert.equal(JSON.parse(read(root, 'docs/_ingested/.ingest.json')).sources['docs/Acme.docx'].sha256, sha('ACME-1'));
});

test('colisão de slug', async (t) => {
  const root = project(t, { 'docs/Acme.docx': 'A', 'outros/Acme.docx': 'B' });
  await ingestSources({ root, files: ['docs/Acme.docx', 'outros/Acme.docx'], runner: md(), config, now: () => NOW });
  assert.ok(exists(root, 'docs/_ingested/acme/01-visao-geral.md'));
  assert.ok(exists(root, 'docs/_ingested/acme-2/01-visao-geral.md'));
});

test('.ingest.json corrompido é recriado', async (t) => {
  const root = project(t);
  fs.mkdirSync(path.join(root, 'docs/_ingested'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/_ingested/.ingest.json'), 'lixo');
  const r = await run(root, md());
  assert.equal(r.results[0].status, 'converted');
  assert.equal(JSON.parse(read(root, 'docs/_ingested/.ingest.json')).sources['docs/Acme.docx'].parts.length, 3);
});

test('INDEX com duas fontes: ordem por fonte e célula sem |', async (t) => {
  const root = project(t, { 'docs/Zeta.docx': 'Z', 'docs/Acme.docx': 'A' });
  const runner = fakeRunner({ markitdown: (args) => ({ stdout: args[0].includes('Zeta') ? '# A|B\n\ntexto z\n' : MD2 }) });
  await ingestSources({ root, files: ['docs/Zeta.docx', 'docs/Acme.docx'], runner, config, now: () => NOW });
  const r = rows(root);
  assert.equal(r.length, 3);
  assert.ok(r[0].includes('acme/01-visao-geral.md') && r[1].includes('acme/02-requisitos.md'));
  assert.ok(r[2].startsWith('| A/B | zeta/01-a-b.md |'));
  for (const line of r) assert.equal(line.split('|').length, 5);
});

test('fonte inexistente => error sem lançar', async (t) => {
  const root = project(t);
  const r = await ingestSources({ root, files: ['docs/nao-existe.docx'], runner: md(), config, now: () => NOW });
  assert.equal(r.results[0].status, 'error');
});

test('caminho absoluto vira relativo com /', async (t) => {
  const root = project(t);
  const r = await ingestSources({ root, files: [path.join(root, 'docs', 'Acme.docx')], runner: md(), config, now: () => NOW });
  assert.equal(r.results[0].source, 'docs/Acme.docx');
});
