import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main } from '../../src/docs-ingest.mjs';
import { createRunner } from '../../src/lib/exec.mjs';
import { fakeRunner } from '../helpers/fake-runner.mjs';
import { writeDocx } from '../helpers/make-docx.mjs';

const KIT = fileURLToPath(new URL('../../../', import.meta.url));
const BIN = path.join(KIT, 'cli', 'bin', 'deviakit.mjs');
const GUARD = path.join(KIT, 'plugins', 'deviakit-core', 'hooks', 'guard-read.mjs');
const MD3 = '# Visao geral\n\nTexto da visao.\n\n# Requisitos\n\nTexto dos requisitos.\n\n# Riscos\n\nTexto dos riscos.\n';

function project(t, files = { 'docs/Acme.docx': 'ACME-1' }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-dicli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [rel, bytes] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), bytes);
  }
  return root;
}
function harness(runner) {
  const out = [];
  const err = [];
  return { out, err, io: { out: (l) => out.push(l), err: (l) => err.push(l), runner, cwd: os.tmpdir() } };
}
const md = () => fakeRunner({ markitdown: () => ({ stdout: MD3 }) });
const home = (t) => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-dihome-'));
  t.after(() => fs.rmSync(h, { recursive: true, force: true }));
  return h;
};

test('sem argumento: uso e exit 2', async () => {
  const h = harness(md());
  assert.equal(await main([], h.io), 2);
  assert.match(h.err.join('\n'), /uso: deviakit docs-ingest/);
});

test('bin registra o comando', () => {
  const r = spawnSync(process.execPath, [BIN, 'docs-ingest'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.doesNotMatch(r.stderr, /Comando desconhecido/);
});

test('arquivo único (runner falso)', async (t) => {
  const root = project(t);
  const h = harness(md());
  const code = await main(['docs/Acme.docx', '--root', root, '--home', home(t), '--json'], h.io);
  assert.equal(code, 0);
  const j = JSON.parse(h.out.join('\n'));
  assert.equal(j.results[0].status, 'converted');
  assert.equal(j.ok, true);
});

test('pasta: converte extensões aceitas e ignora a saída', async (t) => {
  const root = project(t, {
    'docs/a.docx': 'A', 'docs/b.pdf': 'B', 'docs/c.txt': 'C', 'docs/_ingested/x.docx': 'X',
  });
  const h = harness(md());
  const code = await main(['docs', '--root', root, '--home', home(t), '--json'], h.io);
  assert.equal(code, 0);
  const sources = JSON.parse(h.out.join('\n')).results.map((r) => r.source).sort();
  assert.deepEqual(sources, ['docs/a.docx', 'docs/b.pdf']);
});

test('markitdown ausente: exit 1 com instrução', async (t) => {
  const root = project(t);
  const h = harness(fakeRunner({}));
  assert.equal(await main(['docs/Acme.docx', '--root', root, '--home', home(t)], h.io), 1);
  const err = h.err.join('\n');
  assert.match(err, /markitdown não encontrado/);
  assert.match(err, /uv tool install/);
});

test('arquivo inexistente: exit 1', async (t) => {
  const root = project(t);
  const h = harness(md());
  assert.equal(await main(['docs/Nada.docx', '--root', root, '--home', home(t)], h.io), 1);
  assert.match(h.err.join('\n'), /erro docs\/Nada\.docx/);
});

test('idempotente: 2ª chamada diz inalterado', async (t) => {
  const root = project(t);
  const argv = ['docs/Acme.docx', '--root', root, '--home', home(t)];
  const r = md();
  const h1 = harness(r);
  assert.equal(await main(argv, h1.io), 0);
  assert.match(h1.out.join('\n'), /convertido docs\/Acme\.docx → 3 partes/);
  const h2 = harness(r);
  assert.equal(await main(argv, h2.io), 0);
  assert.match(h2.out.join('\n'), /inalterado docs\/Acme\.docx/);
});

test('--dry-run não escreve; --max-lines inválido é uso', async (t) => {
  const root = project(t);
  const h = harness(md());
  assert.equal(await main(['docs/Acme.docx', '--root', root, '--home', home(t), '--dry-run'], h.io), 0);
  assert.deepEqual(fs.readdirSync(path.join(root, 'docs')), ['Acme.docx']);
  const h2 = harness(md());
  assert.equal(await main(['docs/Acme.docx', '--max-lines', '3', '--root', root], h2.io), 2);
});

const realMarkitdown = spawnSync('markitdown', ['--version'], { shell: process.platform === 'win32' });

test('e2e real: MarkItDown + guard-read', { skip: realMarkitdown.status !== 0 && 'markitdown ausente' }, async (t) => {
  const root = project(t, {});
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  writeDocx(path.join(root, 'docs', 'Acme.docx'), [
    { heading: 'Visao geral', paragraphs: ['Texto da visao.'] },
    { heading: 'Requisitos', paragraphs: ['Texto dos requisitos.'] },
    { heading: 'Riscos', paragraphs: ['Texto dos riscos.'] },
  ]);
  const argv = ['docs/Acme.docx', '--root', root, '--home', home(t), '--json'];
  const h1 = harness(createRunner());
  assert.equal(await main(argv, h1.io), 0);
  const r1 = JSON.parse(h1.out.join('\n')).results[0];
  assert.deepEqual([r1.status, r1.parts], ['converted', 3]);
  assert.ok(fs.existsSync(path.join(root, 'docs/_ingested/INDEX.md')));
  const h2 = harness(createRunner());
  assert.equal(await main(argv, h2.io), 0);
  assert.equal(JSON.parse(h2.out.join('\n')).results[0].status, 'unchanged');

  const payload = JSON.stringify({ tool_name: 'Read', cwd: root, tool_input: { file_path: path.join(root, 'docs', 'Acme.docx') } });
  const g = spawnSync(process.execPath, [GUARD], { input: payload, encoding: 'utf8', env: { ...process.env, DEVIAKIT_HOME: home(t) } });
  assert.equal(g.status, 0, g.stderr);
  assert.match(g.stdout, /"permissionDecision":"deny"/);
  assert.match(g.stdout, /docs\/_ingested\/acme\//);
});
