import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'guard-read.mjs');
let dir;
let home;

function lines(n, trailingNewline = true) {
  return Array.from({ length: n }, (_, i) => `// ${i + 1}`).join('\n') + (trailingNewline ? '\n' : '');
}

function writeConfig(projectDir, config) {
  fs.mkdirSync(path.join(projectDir, '.deviakit'), { recursive: true });
  fs.writeFileSync(path.join(projectDir, '.deviakit', 'config.json'), JSON.stringify(config));
}

before(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gr-home-'));
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gr-'));
  // O limite de 200 do hook original vem agora do config do projeto.
  writeConfig(dir, { guards: { readLargeCodeLines: 200 } });
  fs.writeFileSync(path.join(dir, 'big.cs'), lines(201));
  fs.writeFileSync(path.join(dir, 'big-no-eol.ts'), lines(201, false));
  fs.writeFileSync(path.join(dir, 'limit.cs'), lines(200));
  fs.writeFileSync(path.join(dir, 'big.json'), lines(500));
  fs.mkdirSync(path.join(dir, 'graphify-out'));
  fs.writeFileSync(path.join(dir, 'graphify-out', 'graph.json'), '{}');
});

after(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
});

function run(toolInput, { toolName = 'Read', cwd = dir, raw } = {}) {
  const input = raw ?? JSON.stringify({ tool_name: toolName, cwd, tool_input: toolInput });
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: { ...process.env, DEVIAKIT_HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  return { decision: r.stdout.includes('"permissionDecision":"deny"') ? 'deny' : 'allow', out: r.stdout };
}

const f = (name) => path.join(dir, name);

// ---- (a) codigo grande: porte do teste antigo, asserções inalteradas ----
test('codigo acima do limite, inteiro: deny', () => {
  assert.equal(run({ file_path: f('big.cs') }).decision, 'deny');
});
test('sem newline final conta igual: deny', () => {
  assert.equal(run({ file_path: f('big-no-eol.ts') }).decision, 'deny');
});
test('caminho relativo resolve pelo cwd: deny', () => {
  assert.equal(run({ file_path: 'big.cs' }).decision, 'deny');
});
test('limit que cobre o arquivo todo nao livra: deny', () => {
  assert.equal(run({ file_path: f('big.cs'), limit: 5000 }).decision, 'deny');
  assert.equal(run({ file_path: f('big.cs'), offset: 1, limit: 201 }).decision, 'deny');
});
test('mensagem cita linhas e graphify quando ha grafo', () => {
  const { out } = run({ file_path: f('big.cs') });
  assert.match(out, /201 linhas/);
  assert.match(out, /graphify explain/);
});
test('sem grafo a mensagem nao cita graphify', () => {
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gr-nograph-'));
  try {
    writeConfig(other, { guards: { readLargeCodeLines: 200 } });
    fs.writeFileSync(path.join(other, 'big.cs'), lines(300));
    const { decision, out } = run({ file_path: 'big.cs' }, { cwd: other });
    assert.equal(decision, 'deny');
    assert.doesNotMatch(out, /graphify/);
  } finally {
    fs.rmSync(other, { recursive: true, force: true });
  }
});
test('exatamente no limite: allow', () => {
  assert.equal(run({ file_path: f('limit.cs') }).decision, 'allow');
});
test('leitura em trecho: allow', () => {
  assert.equal(run({ file_path: f('big.cs'), offset: 50, limit: 40 }).decision, 'allow');
  assert.equal(run({ file_path: f('big.cs'), limit: 100 }).decision, 'allow');
  assert.equal(run({ file_path: f('big.cs'), offset: 150 }).decision, 'allow');
});
test('nao-codigo grande: allow', () => {
  assert.equal(run({ file_path: f('big.json') }).decision, 'allow');
});
test('arquivo inexistente: allow', () => {
  assert.equal(run({ file_path: f('nope.cs') }).decision, 'allow');
});
test('outra tool: allow', () => {
  assert.equal(run({ pattern: 'x' }, { toolName: 'Grep' }).decision, 'allow');
});
test('payload invalido nao quebra', () => {
  assert.equal(run(null, { raw: 'lixo' }).decision, 'allow');
});
test('readLargeCodeLines vem do config: default 300 libera 201 linhas', () => {
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gr-def-'));
  try {
    fs.writeFileSync(path.join(other, 'mid.cs'), lines(250));
    fs.writeFileSync(path.join(other, 'big.cs'), lines(301));
    assert.equal(run({ file_path: 'mid.cs' }, { cwd: other }).decision, 'allow');
    assert.equal(run({ file_path: 'big.cs' }, { cwd: other }).decision, 'deny');
  } finally {
    fs.rmSync(other, { recursive: true, force: true });
  }
});

// ---- (b) binario / pesado ----
test('.docx sem pages → deny citando o motivo', () => {
  fs.writeFileSync(f('a.docx'), 'x');
  const { decision, out } = run({ file_path: f('a.docx') });
  assert.equal(decision, 'deny');
  assert.match(out, /binario/);
  assert.match(out, /Markdown/);
});
test('.pdf com pages → allow; sem pages → deny', () => {
  fs.writeFileSync(f('a.pdf'), 'x');
  assert.equal(run({ file_path: f('a.pdf'), pages: '1-3' }).decision, 'allow');
  assert.equal(run({ file_path: f('a.pdf') }).decision, 'deny');
});
test('extensao binaria e case-insensitive', () => {
  fs.writeFileSync(f('B.DOCX'), 'x');
  assert.equal(run({ file_path: f('B.DOCX') }).decision, 'deny');
});
test('imagem .png > 1 MB → deny; .png 10 KB → allow', () => {
  fs.writeFileSync(f('big.png'), Buffer.alloc(1048576 + 1));
  fs.writeFileSync(f('small.png'), Buffer.alloc(10 * 1024));
  assert.equal(run({ file_path: f('big.png') }).decision, 'deny');
  assert.equal(run({ file_path: f('small.png') }).decision, 'allow');
});
test('imagem entre maxReadBytes e 1 MB → allow', () => {
  fs.writeFileSync(f('mid.png'), Buffer.alloc(500 * 1024));
  assert.equal(run({ file_path: f('mid.png') }).decision, 'allow');
});
test('arquivo texto > maxReadBytes sem offset/limit → deny', () => {
  fs.writeFileSync(f('huge.log'), 'a'.repeat(262144 + 1));
  const { decision, out } = run({ file_path: f('huge.log') });
  assert.equal(decision, 'deny');
  assert.match(out, /offset\/limit/);
});
test('mesmo arquivo com offset → allow', () => {
  assert.equal(run({ file_path: f('huge.log'), offset: 10 }).decision, 'allow');
  assert.equal(run({ file_path: f('huge.log'), limit: 50 }).decision, 'allow');
});
test('binaryExtensions do config do projeto substitui o default', () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gr-bin-'));
  try {
    writeConfig(proj, { guards: { binaryExtensions: ['.dat'] } });
    fs.writeFileSync(path.join(proj, 'x.dat'), 'x');
    fs.writeFileSync(path.join(proj, 'x.docx'), 'x');
    assert.equal(run({ file_path: 'x.dat' }, { cwd: proj }).decision, 'deny');
    assert.equal(run({ file_path: 'x.docx' }, { cwd: proj }).decision, 'allow');
  } finally {
    fs.rmSync(proj, { recursive: true, force: true });
  }
});
test('arquivo inexistente → allow (o Read reporta o erro)', () => {
  assert.equal(run({ file_path: f('nope.docx') }).decision, 'allow');
  assert.equal(run({ file_path: f('nope.png') }).decision, 'allow');
});

// Com offset > 1 o hook libera sem ler o arquivo. Proxy real (sem mock de fs): um .cs de
// 256 MB; contar as linhas dele custa segundos, decidir sem ler custa o mesmo que num arquivo
// pequeno. Mínimo de 3 execuções para tirar o ruído de spawn.
test('offset > 1 em codigo gigante: allow sem ler o arquivo', (t) => {
  const huge = f('huge.cs');
  fs.writeFileSync(huge, '');
  try {
    fs.truncateSync(huge, 256 * 1024 ** 2);
  } catch (e) {
    return t.skip(`não foi possível criar arquivo de 256 MB: ${e.code}`);
  }
  try {
    const minMs = (file) => {
      let best = Infinity;
      for (let i = 0; i < 3; i++) {
        const s = process.hrtime.bigint();
        assert.equal(run({ file_path: file, offset: 2 }).decision, 'allow');
        best = Math.min(best, Number(process.hrtime.bigint() - s) / 1e6);
      }
      return best;
    };
    const base = minMs(f('big.cs'));
    const big = minMs(huge);
    assert.ok(big < base + Math.max(300, base), `huge ${big.toFixed(0)} ms vs base ${base.toFixed(0)} ms`);
  } finally {
    fs.rmSync(huge, { force: true });
  }
});

// ---- (b) binario ingerido (Fase 6) ----
function ingestState(convertedAt) {
  return {
    version: 1,
    sources: {
      'docs/Acme.docx': {
        sha256: 'a'.repeat(64), size: 1, convertedAt, slug: 'acme',
        parts: [
          { file: 'docs/_ingested/acme/01-visao-geral.md', title: 'Visao geral', lines: 3 },
          { file: 'docs/_ingested/acme/02-requisitos.md', title: 'Requisitos', lines: 3 },
        ],
      },
    },
  };
}
function ingestProject() {
  const p = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-gr-ing-'));
  fs.mkdirSync(path.join(p, 'docs'));
  fs.writeFileSync(path.join(p, 'docs', 'Acme.docx'), 'x');
  return p;
}
function writeIngest(p, state) {
  fs.mkdirSync(path.join(p, 'docs', '_ingested'), { recursive: true });
  fs.writeFileSync(path.join(p, 'docs', '_ingested', '.ingest.json'), JSON.stringify(state));
}

test('deny cita o .md ingerido e o INDEX', () => {
  const p = ingestProject();
  try {
    writeIngest(p, ingestState(new Date(Date.now() + 86400000).toISOString()));
    const { decision, out } = run({ file_path: 'docs/Acme.docx' }, { cwd: p });
    assert.equal(decision, 'deny');
    assert.match(out, /docs\/_ingested\/acme\/01-visao-geral\.md/);
    assert.match(out, /INDEX\.md/);
    assert.doesNotMatch(out, /desatualizado/);
  } finally { fs.rmSync(p, { recursive: true, force: true }); }
});
test('deny sem ingestao = texto atual', () => {
  const p = ingestProject();
  try {
    const { decision, out } = run({ file_path: 'docs/Acme.docx' }, { cwd: p });
    assert.equal(decision, 'deny');
    assert.match(out, /binario/);
    assert.match(out, /Markdown/);
    assert.doesNotMatch(out, /_ingested/);
  } finally { fs.rmSync(p, { recursive: true, force: true }); }
});
test('pdf com pages continua liberado mesmo ingerido', () => {
  const p = ingestProject();
  try {
    fs.writeFileSync(path.join(p, 'a.pdf'), 'x');
    assert.equal(run({ file_path: 'a.pdf', pages: '1-3' }, { cwd: p }).decision, 'allow');
  } finally { fs.rmSync(p, { recursive: true, force: true }); }
});
test('fonte mais nova que convertedAt: motivo avisa desatualizado', () => {
  const p = ingestProject();
  try {
    writeIngest(p, ingestState('2020-01-01T00:00:00.000Z'));
    const { decision, out } = run({ file_path: 'docs/Acme.docx' }, { cwd: p });
    assert.equal(decision, 'deny');
    assert.match(out, /desatualizado/);
  } finally { fs.rmSync(p, { recursive: true, force: true }); }
});
test('outDir do config do projeto e respeitado', () => {
  const p = ingestProject();
  try {
    writeConfig(p, { docsIngest: { outDir: 'out/ing' } });
    fs.mkdirSync(path.join(p, 'out', 'ing'), { recursive: true });
    fs.writeFileSync(path.join(p, 'out', 'ing', '.ingest.json'), JSON.stringify(ingestState(new Date(Date.now() + 86400000).toISOString())));
    const { out } = run({ file_path: 'docs/Acme.docx' }, { cwd: p });
    assert.match(out, /out\/ing\/INDEX\.md/);
  } finally { fs.rmSync(p, { recursive: true, force: true }); }
});
