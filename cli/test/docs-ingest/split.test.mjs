import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify, splitMarkdown, summarize } from '../../src/docs-ingest/split.mjs';

const titles = (parts) => parts.map((p) => p.title);
const rep = (s, n) => Array.from({ length: n }, () => s).join('\n') + '\n';
const within = (parts, max) => assert.ok(parts.every((p) => p.lines <= max), 'toda parte <= maxLines');

test('slugify', () => {
  assert.equal(slugify('Visão Geral & Escopo!'), 'visao-geral-escopo');
  assert.equal(slugify(''), 'secao');
  const s = slugify('a'.repeat(80));
  assert.ok(s.length <= 40 && !s.endsWith('-'));
  const s2 = slugify('palavra '.repeat(20));
  assert.ok(s2.length <= 40 && !s2.endsWith('-'));
});

test('3 headings', () => {
  const parts = splitMarkdown('# A\ntexto a\n# B\ntexto b\n# C\ntexto c\n', { maxLines: 400 });
  assert.deepEqual(titles(parts), ['A', 'B', 'C']);
  assert.ok(parts[0].body.startsWith('# A'));
  within(parts, 400);
});

test('heading em cerca de código', () => {
  const parts = splitMarkdown('# A\n```\n# nao\n```\n# B\n', { maxLines: 400 });
  assert.deepEqual(titles(parts), ['A', 'B']);
  within(parts, 400);
});

test('preâmbulo', () => {
  assert.deepEqual(titles(splitMarkdown('Intro\n\n# A\nx\n', { maxLines: 400 })), ['Preâmbulo', 'A']);
  assert.deepEqual(titles(splitMarkdown('\n\n# A\nx\n', { maxLines: 400 })), ['A']);
});

test('sem heading', () => {
  const parts = splitMarkdown('a\n\nb\n', { maxLines: 400, fallbackTitle: 'Acme' });
  assert.deepEqual(titles(parts), ['Acme']);
  within(parts, 400);
});

test('desce de nível', () => {
  const md = '# A\n' + '## S1\n' + rep('l', 300) + '## S2\n' + rep('l', 300);
  const parts = splitMarkdown(md, { maxLines: 400 });
  assert.deepEqual(titles(parts), ['A / S1', 'A / S2']);
  within(parts, 400);
});

test('corta por parágrafo', () => {
  const blocks = [];
  let n = 0;
  for (let b = 0; b < 45; b++) {
    const lines = [];
    for (let i = 0; i < 10; i++) lines.push(`linha-${++n}`);
    blocks.push(lines.join('\n'));
  }
  const parts = splitMarkdown('# A\n' + blocks.join('\n\n') + '\n', { maxLines: 400 });
  assert.deepEqual(titles(parts), ['A (parte 1)', 'A (parte 2)']);
  within(parts, 400);
  const joined = parts.map((p) => p.body).join('\n').split('\n').filter((l) => l.startsWith('linha-'));
  assert.deepEqual(joined, Array.from({ length: 450 }, (_, i) => `linha-${i + 1}`));
});

test('lines = nº de linhas do body', () => {
  for (const p of splitMarkdown('# A\nx\ny\n# B\nz\n', { maxLines: 400 })) assert.equal(p.lines, p.body.split('\n').length);
});

test('summarize', () => {
  assert.equal(summarize(['', '## T', '**Texto** da `visao` [link](http://x).', 'y']), 'Texto da visao link.');
  const long = summarize(['x'.repeat(200)]);
  assert.ok(long.endsWith('…') && long.length <= 120);
});

test('texto entre o heading pai e o 1º filho não se perde', () => {
  const md = '# A\nintro-unica\n## S1\n' + rep('l', 300) + '## S2\n' + rep('l', 300);
  const parts = splitMarkdown(md, { maxLines: 400 });
  assert.deepEqual(titles(parts), ['A', 'A / S1', 'A / S2']);
  assert.ok(parts[0].body.includes('intro-unica'));
  within(parts, 400);
});

test('parágrafo único maior que maxLines é cortado à força', () => {
  const parts = splitMarkdown('# A\n' + rep('l', 50), { maxLines: 20 });
  within(parts, 20);
  assert.ok(parts.length >= 3);
});
