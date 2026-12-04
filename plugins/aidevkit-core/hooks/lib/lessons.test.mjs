import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LESSON_CLASSES, LESSON_HEADER_RE, parseLessonEntries, formatLesson, lessonsMentioning } from './lessons.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
// A cópia do contrato na skill (T014) é a fonte preferida; enquanto ela não existir, o próprio contrato.
const FORMAT_DOCS = [
  path.join(repo, 'plugins/aidevkit-core/skills/lesson-loop/references/lessons-format.md'),
  path.join(repo, 'specs/003-fase-3-feedback-licao/contracts/lessons-format.md'),
];

const entry = (cls, title = 'algo') => `## 2026-11-23 · ${cls} · ${title}\n- causa: c\n- aplicada em: lessons.md\n- escopo: projeto\n`;

test('exemplo do contrato', () => {
  const doc = fs.readFileSync(FORMAT_DOCS.find((f) => fs.existsSync(f)), 'utf8');
  const block = /```markdown\r?\n([\s\S]*?)```/.exec(doc)[1];
  const got = parseLessonEntries(block);
  assert.equal(got.length, 1);
  assert.equal(got[0].date, '2026-11-23');
  assert.equal(got[0].cls, 'premissa-errada');
  assert.equal(got[0].title, 'path de entrada sempre absoluto');
  assert.equal(got[0].escopo, 'projeto');
  assert.match(got[0].causa, /path relativo/);
  assert.match(got[0].aplicadaEm, /FileProcessorTests\.cs/);
  assert.match(got[0].text, /^## 2026-11-23 · premissa-errada/);
});

test('6 classes aceitas, desconhecida recusada', () => {
  assert.equal(LESSON_CLASSES.length, 6);
  assert.ok(LESSON_CLASSES.includes('requisito-ambíguo'));
  const text = '# Lições do projeto\n\n' + LESSON_CLASSES.map((c) => entry(c)).join('\n') + entry('classe-inexistente');
  assert.deepEqual(parseLessonEntries(text).map((e) => e.cls), LESSON_CLASSES);
  assert.ok(LESSON_HEADER_RE.test('## 2026-11-23 · requisito-ambíguo · x'));
});

test('comentário HTML', () => {
  const text = `# Lições do projeto\n<!--\n${entry('api-errada', 'dentro')}-->\n${entry('api-errada', 'fora')}`;
  assert.deepEqual(parseLessonEntries(text).map((e) => e.title), ['fora']);
});

test('BOM e CRLF', () => {
  const lf = entry('api-errada', 'a') + entry('regra-ignorada', 'b');
  const crlf = '﻿' + lf.replace(/\n/g, '\r\n');
  assert.deepEqual(parseLessonEntries(crlf), parseLessonEntries(lf));
  assert.equal(parseLessonEntries(crlf).length, 2);
});

test('bullets faltando', () => {
  const got = parseLessonEntries('## 2026-11-23 · api-errada · só cabeçalho\n\n## 2026-11-24 · api-errada · outra\n- escopo: projeto\n');
  assert.equal(got.length, 2);
  assert.equal(got[0].causa, null); assert.equal(got[0].aplicadaEm, null); assert.equal(got[0].escopo, null);
  assert.equal(got[1].causa, null); assert.equal(got[1].escopo, 'projeto');
});

test('formatLesson', () => {
  const e = { date: '2026-11-23', cls: 'premissa-errada', title: 'path' + 'x'.repeat(296) };
  const s = formatLesson(e);
  assert.equal(s.length, 160);
  assert.ok(s.endsWith('…'));
  assert.ok(s.startsWith('2026-11-23 premissa-errada — path'));
  assert.equal(formatLesson({ date: '2026-11-23', cls: 'api-errada', title: 'curto' }), '2026-11-23 api-errada — curto');
});

test('lessonsMentioning', () => {
  const entries = parseLessonEntries(
    '## 2026-11-23 · premissa-errada · p\n- causa: c\n- aplicada em: teste `tests/Acme.Core.Tests/FileProcessorTests.cs`\n- escopo: projeto\n' + entry('api-errada', 'outra'),
  );
  assert.deepEqual(lessonsMentioning(entries, ['fileprocessortests.cs']).map((e) => e.title), ['p']);
  assert.deepEqual(lessonsMentioning(entries, []), []);
});

test('vazio/ilegível', () => {
  assert.deepEqual(parseLessonEntries(''), []);
  assert.deepEqual(parseLessonEntries(undefined), []);
  assert.deepEqual(parseLessonEntries(42), []);
});
