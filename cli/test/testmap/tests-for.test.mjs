// T012: `aidevkit tests-for` e `aidevkit index --tests` (caminho de produção: selectTests e buildTestmap reais).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main } from '../../src/tests-for.mjs';
import { main as indexMain } from '../../src/index.mjs';
import { buildTestmap } from '../../src/testmap/build.mjs';
import { loadTestmap, validateTestmap } from '../../../plugins/aidevkit-core/hooks/lib/testmap.mjs';
import { fakeRunner, makeRoot } from '../fixtures/testmap/helpers.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const BIN = path.join(KIT, 'cli', 'bin', 'aidevkit.mjs');
const NOW = new Date('2026-12-01T12:00:00.000Z');
const CALC = 'src/Acme.Calc/Calc.cs';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-tf-home-'));

async function withTestmap() {
  const root = makeRoot({ ts: false });
  await buildTestmap({ root, config: {}, run: fakeRunner(root).run, now: NOW });
  return root;
}

async function cli(args) {
  const out = []; const err = [];
  const code = await main(args, { write: (s) => out.push(s), writeErr: (s) => err.push(s), home, now: NOW });
  return { code, stdout: out.join(''), stderr: err.join('') };
}

const lines = (s) => s.replace(/\n$/, '').split('\n');

test('tests-for arquivo', async () => {
  const root = await withTestmap();
  const r = await cli([CALC, '--root', root]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /CalcTests/);
  assert.match(r.stdout, /PipelineTests/);
  assert.doesNotMatch(r.stdout, /SlowTests/);
  assert.match(r.stdout, /dotnet test/);
  assert.match(r.stdout, /coverage/);
});

test('tests-for --json', async () => {
  const root = await withTestmap();
  const r = await cli([CALC, '--json', '--root', root]);
  assert.equal(r.code, 0, r.stderr);
  const sel = JSON.parse(r.stdout);
  const ids = sel.tests.map((t) => t.id);
  for (const id of ['dotnet:Acme.Calc.Tests.CalcTests', 'dotnet:Acme.Calc.Tests.PipelineTests']) assert.ok(ids.includes(id), id);
  for (const k of ['mode', 'commands', 'tests', 'perFile', 'warnings']) assert.ok(k in sel, k);
});

test('tests-for símbolo', async () => {
  const root = await withTestmap();
  const byFile = JSON.parse((await cli([CALC, '--json', '--root', root])).stdout);
  const r = await cli(['Calc.Add', '--json', '--root', root]);
  assert.equal(r.code, 0, r.stderr);
  const sel = JSON.parse(r.stdout);
  assert.deepEqual(sel.tests.map((t) => t.id), byFile.tests.map((t) => t.id));
  assert.deepEqual(Object.keys(sel.perFile), [CALC]);
});

test('saída ≤ 25 linhas com 200 testes afetados', async () => {
  const root = await withTestmap();
  const file = path.join(root, '.aidevkit', 'testmap.json');
  const tm = JSON.parse(fs.readFileSync(file, 'utf8'));
  const base = tm.tests.find((t) => t.id.endsWith('.CalcTests'));
  for (let i = 0; i < 200; i++) {
    tm.tests.push({ ...base, id: `dotnet:Acme.Calc.Tests.Gen${i}Tests`, filter: `FullyQualifiedName~Acme.Calc.Tests.Gen${i}Tests`, file: `tests/Acme.Calc.Tests/Gen${i}Tests.cs` });
  }
  assert.ok(validateTestmap(tm).ok);
  fs.writeFileSync(file, JSON.stringify(tm));
  const r = await cli([CALC, '--root', root]);
  assert.equal(r.code, 0, r.stderr);
  const out = lines(r.stdout);
  assert.ok(out.length <= 25, `${out.length} linhas`);
  assert.ok(out.some((l) => /… \+\d+/.test(l)), r.stdout);
});

test('alvo desconhecido', async () => {
  const root = await withTestmap();
  const r = await cli(['NadaDisso.Metodo', '--root', root]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /não encontrado/);
  const f = await cli(['src/Inexistente.cs', '--root', root]);
  assert.equal(f.code, 1);
  assert.match(f.stderr, /não encontrado/);
});

test('sem testmap: fallback com aviso', async () => {
  const root = makeRoot({ ts: false });
  const r = await cli([CALC, '--root', root]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout + r.stderr, /testmap ausente; rode aidevkit index --tests/);
  assert.match(r.stdout, /dotnet test/);
  const s = await cli(['Calc.Add', '--json', '--root', root]);
  assert.equal(s.code, 0, s.stderr);
  const sel = JSON.parse(s.stdout);
  assert.equal(sel.mode, 'fallback');
  assert.ok(sel.commands.some((c) => c.stack === 'dotnet'), s.stdout);
});

test('COMMANDS inclui tests-for', () => {
  const r = spawnSync(process.execPath, [BIN, 'tests-for'], { encoding: 'utf8', cwd: home, env: { ...process.env, AIDEVKIT_HOME: home } });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /uso: aidevkit tests-for/);
  assert.doesNotMatch(r.stderr, /Comando desconhecido|planejado/);
});

test('tests-for não é mais reservado', () => {
  const src = fs.readFileSync(BIN, 'utf8');
  assert.doesNotMatch(src, /'tests-for': 'Fase 7'/);
  assert.match(src, /COMMANDS = \[[^\]]*'tests-for'/);
});

test('index --tests gera testmap.json', async () => {
  const root = makeRoot({ ts: false });
  const runner = fakeRunner(root);
  const out = [];
  const code = await indexMain(['--tests', '--root', root], { write: (s) => out.push(s), home, testmapRun: runner.run, now: NOW });
  assert.equal(code, 0);
  const { testmap } = loadTestmap({ root });
  assert.ok(testmap, out.join(''));
  assert.equal(testmap.tests.filter((t) => t.source === 'coverage').length, 4);
  assert.match(out.join(''), /testmap/);
  const again = [];
  assert.equal(await indexMain(['--tests', '--root', root], { write: (s) => again.push(s), home, testmapRun: runner.run, now: NOW }), 0);
  assert.match(again.join(''), /sem mudanças/);
});

test('index --tests --json', async () => {
  const root = makeRoot({ ts: false });
  const out = [];
  const code = await indexMain(['--tests', '--json', '--root', root], { write: (s) => out.push(s), home, testmapRun: fakeRunner(root).run, now: NOW });
  assert.equal(code, 0);
  const r = JSON.parse(out.join(''));
  assert.equal(r.written, true);
  assert.deepEqual(r.stats, { collected: 4, cached: 0, heuristicOnly: 0 });
});

test('env CLAUDE_CONFIG_DIR (sem AIDEVKIT_HOME): tests-for lê config de <dir>/aidevkit', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-tf-acct-'));
  fs.mkdirSync(path.join(dir, 'aidevkit'));
  fs.writeFileSync(path.join(dir, 'aidevkit', 'config.json'), '{acme');
  const root = await withTestmap();
  const out = []; const err = [];
  const code = await main([CALC, '--root', root], { write: (s) => out.push(s), writeErr: (s) => err.push(s), env: { CLAUDE_CONFIG_DIR: dir }, now: NOW });
  assert.equal(code, 0, err.join(''));
  assert.match(out.join(''), /JSON inválido/);
});

test('env CLAUDE_CONFIG_DIR: index --tests lê config de <dir>/aidevkit', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-tf-acct-'));
  fs.mkdirSync(path.join(dir, 'aidevkit'));
  fs.writeFileSync(path.join(dir, 'aidevkit', 'config.json'), '{acme');
  const root = makeRoot({ ts: false });
  const out = [];
  const code = await indexMain(['--tests', '--root', root], { write: (s) => out.push(s), env: { CLAUDE_CONFIG_DIR: dir }, testmapRun: fakeRunner(root).run, now: NOW });
  assert.equal(code, 0);
  assert.match(out.join(''), /JSON inválido/);
});
