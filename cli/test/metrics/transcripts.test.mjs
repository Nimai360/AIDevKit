import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { listTranscripts, parseTranscript } from '../../src/metrics/transcripts.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'transcripts');
const F = (p) => path.join(ROOT, p);
const sum = (u) => u.reduce((a, x) => ({ input: a.input + x.input, output: a.output + x.output, cacheRead: a.cacheRead + x.cacheRead, cacheWrite: a.cacheWrite + x.cacheWrite }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

test('dedupe por message.id+requestId', () => {
  const s = parseTranscript(F('c--Acme-App/s1.jsonl'));
  assert.equal(s.usage.length, 2);
  assert.deepEqual(sum(s.usage), { input: 12, output: 70, cacheRead: 3000, cacheWrite: 100 });
});
test('linha truncada é ignorada e contada', () => assert.equal(parseTranscript(F('c--Acme-App/s1.jsonl')).skippedLines, 1));
test('lista inclui subagentes', () => assert.equal(listTranscripts(ROOT).length, 3));
test('prompt vs tool_result', () => {
  const k = parseTranscript(F('c--Acme-App/s1.jsonl')).events.map((e) => e.kind);
  assert.ok(k.includes('prompt') && k.includes('tool_result'));
});
test('metadados da sessão', () => {
  const s = parseTranscript(F('c--Acme-App/s1.jsonl'));
  assert.equal(s.sessionId, 's1');
  assert.equal(s.project, 'c--Acme-App');
  assert.equal(s.isSubagent, false);
  assert.equal(parseTranscript(F('c--Acme-App/s1/subagents/agent-x.jsonl')).isSubagent, true);
});
test('eventos: prompts (string e array), meta ignorado, tool_use e bytes', () => {
  const ev = parseTranscript(F('c--Acme-App/s1.jsonl')).events;
  assert.equal(ev.filter((e) => e.kind === 'prompt').length, 2);
  const tu = ev.filter((e) => e.kind === 'tool_use');
  assert.deepEqual(tu.map((e) => e.toolName), ['Read', 'Bash']);
  assert.equal(tu[0].toolUseId, 'toolu_1');
  const tr = ev.filter((e) => e.kind === 'tool_result');
  assert.deepEqual(tr.map((e) => e.bytes), [11, 8]);
  assert.equal(tr[0].toolUseId, 'toolu_1');
  assert.deepEqual(tr.map((e) => e.lines), [1, 1]);
});
test('lines não conta "\\n" final como linha extra', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deviakit-lines-'));
  const mk = (text) => {
    const f = path.join(dir, 't.jsonl');
    const rows = [
      { type: 'assistant', requestId: 'r', message: { id: 'm', content: [{ type: 'tool_use', id: 'u', name: 'Read', input: {} }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'u', content: text }] } },
    ];
    fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n'));
    return parseTranscript(f).events.find((e) => e.kind === 'tool_result').lines;
  };
  assert.equal(mk('a\nb\n'), 2);
  assert.equal(mk('a\nb'), 2);
  assert.equal(mk(''), 0);
});
test('filtros since e project', () => {
  assert.equal(listTranscripts(ROOT, { since: new Date('2999-01-01') }).length, 0);
  assert.equal(listTranscripts(ROOT, { project: 'acme-app' }).length, 3);
  assert.equal(listTranscripts(ROOT, { project: 'zzz' }).length, 0);
});
