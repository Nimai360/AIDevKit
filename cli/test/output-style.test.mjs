import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'home', 'output-styles', 'terse.md');
const raw = fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n');
const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
const front = Object.fromEntries((m?.[1] ?? '').split('\n').map((l) => {
  const i = l.indexOf(':');
  return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
}));
const body = m?.[2] ?? '';

test('frontmatter: name === "terse"', () => assert.equal(front.name, 'terse'));
test('frontmatter: keep-coding-instructions === true', () => assert.equal(front['keep-coding-instructions'], 'true'));
test('frontmatter: description não vazia', () => assert.ok(front.description?.length > 0));
test('corpo <= 30 linhas', () => assert.ok(body.trim().split('\n').length <= 30));
test('corpo exige: bullets e diffs no lugar de prosa', () => {
  assert.match(body, /bullets/i);
  assert.match(body, /diffs/i);
  assert.match(body, /prosa|parágrafos/i);
});
test('corpo exige exceções explícitas', () => {
  assert.match(body, /risco|risk/i);
  assert.match(body, /bloqueio|blocker/i);
  assert.match(body, /tradeoff/i);
  assert.match(body, /n[ãa]o [óo]bvia|non-obvious/i);
});
test('corpo proíbe resumo repetido', () => assert.match(body, /resum/i));
test('corpo não contém caminho de máquina nem e-mail', () => {
  assert.doesNotMatch(raw, /C:[\\/]Users[\\/](?!Acme\b)/i);
  assert.doesNotMatch(raw, /\/home\/[A-Za-z0-9._-]+\//);
  assert.doesNotMatch(raw, /(?<![A-Za-z0-9._%+-])(?!noreply@)[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/);
});
test('corpo não reduz instruções de código: não contém "sem testes"', () => {
  assert.doesNotMatch(raw, /sem testes/i);
});
