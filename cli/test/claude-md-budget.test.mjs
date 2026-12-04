import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MAX_LINES, MAX_BYTES, measureClaudeMd, checkBudget, measureWithImports,
} from '../src/lib/claude-md-budget.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dk budget '));

test('limites exportados', () => {
  assert.equal(MAX_LINES, 120);
  assert.equal(MAX_BYTES, 6144);
});

test('measure: "a\nb\n" → 2 linhas, 4 bytes', () => {
  assert.deepEqual(measureClaudeMd('a\nb\n'), { lines: 2, bytes: 4 });
});
test('measure: CRLF conta linhas', () => assert.equal(measureClaudeMd('a\r\nb\r\n').lines, 2));
test('measure: vazio', () => assert.deepEqual(measureClaudeMd(''), { lines: 0, bytes: 0 }));
test('measure: sem \n final', () => assert.equal(measureClaudeMd('a\nb').lines, 2));

test('budget: no limite → ok', () => {
  assert.deepEqual(checkBudget({ lines: 120, bytes: 6144 }), { ok: true, over: [] });
});
test('budget: 121 linhas', () => {
  const r = checkBudget({ lines: 121, bytes: 10 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.over, ['lines']);
});
test('budget: 6145 bytes', () => assert.deepEqual(checkBudget({ lines: 1, bytes: 6145 }).over, ['bytes']));
test('budget: ambos', () => assert.deepEqual(checkBudget({ lines: 121, bytes: 6145 }).over, ['lines', 'bytes']));

test('imports: @RTK.md irmão de 500 bytes', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'CLAUDE.md'), '@RTK.md' + '\n\n# Acme\n');
  fs.writeFileSync(path.join(d, 'RTK.md'), 'x'.repeat(500));
  const r = measureWithImports(path.join(d, 'CLAUDE.md'));
  assert.deepEqual(r.imports.map((i) => ({ file: i.file, bytes: i.bytes })), [{ file: 'RTK.md', bytes: 500 }]);
  assert.equal(r.effective.bytes, r.own.bytes + 500);
});

test('imports: @x dentro de cerca de código é ignorado', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'CLAUDE.md'), ['```', '@RTK.md', '```', ''].join('\n'));
  fs.writeFileSync(path.join(d, 'RTK.md'), 'x'.repeat(500));
  assert.deepEqual(measureWithImports(path.join(d, 'CLAUDE.md')).imports, []);
});

test('imports: inexistente é ignorado', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'CLAUDE.md'), '@nada.md\n');
  const r = measureWithImports(path.join(d, 'CLAUDE.md'));
  assert.deepEqual(r.imports, []);
  assert.equal(r.effective.bytes, r.own.bytes);
});

test('imports: imports de imports não são seguidos', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'CLAUDE.md'), '@a.md\n');
  fs.writeFileSync(path.join(d, 'a.md'), '@b.md\n');
  fs.writeFileSync(path.join(d, 'b.md'), 'y'.repeat(900));
  const r = measureWithImports(path.join(d, 'CLAUDE.md'));
  assert.deepEqual(r.imports.map((i) => i.file), ['a.md']);
});

const REPO_CLAUDE_MD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'home', 'CLAUDE.md');

test('repo: home/CLAUDE.md <= 120 linhas e 6144 bytes', () => {
  const m = measureWithImports(REPO_CLAUDE_MD);
  const r = checkBudget(m.own);
  assert.ok(r.ok, `${m.own.lines} linhas, ${m.own.bytes} bytes; excede: ${r.over.join(', ')}`);
});

test('repo: efetivo (com @RTK.md) reportado', (t) => {
  const m = measureWithImports(REPO_CLAUDE_MD);
  t.diagnostic(`efetivo: ${m.effective.lines} linhas, ${m.effective.bytes} bytes (imports: ${m.imports.map((i) => `${i.file} ${i.bytes}`).join(', ') || 'nenhum'})`);
});
