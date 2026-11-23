import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseTranscript } from '../../src/metrics/transcripts.mjs';
import { aggregate } from '../../src/metrics/aggregate.mjs';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const F = (p) => path.join(FIX, p);
const s = parseTranscript(F('transcripts/c--Acme-App/s2.jsonl'));
const o = { correctionPatterns: ['errado', 'de novo'], groupBy: 'session' };
const r = aggregate([s], o);

test('cacheHitRate = cacheRead/(input+cacheRead+cacheWrite)', () => assert.equal(r.totals.cacheHitRate, 3000 / 3022));
test('cacheHitRate por grupo inclui cacheWrite', () => assert.equal(r.groups[0].cacheHitRate, 3000 / 3022));
test('totais', () => assert.deepEqual({ ...r.totals, cacheHitRate: 0 }, { input: 12, output: 50, cacheRead: 3000, cacheWrite: 10, cacheHitRate: 0 }));
test('toolCalls', () => assert.deepEqual(r.toolCalls, { Read: 3, Bash: 1, Edit: 1 }));
test('Read > 300 linhas sem offset conta 1', () => assert.equal(r.largeReadsNoOffset, 1));
test('bytes de Bash', () => assert.equal(r.bashBytes, 1234));
test('retrabalho só após edição', () => assert.deepEqual(r.rework, { corrections: 1, promptsAfterEdit: 2, rate: 0.5, nudges: null }));
test('log sem verify-gate → zeros', () => {
  assert.deepEqual(aggregate([s], { ...o, hookLog: F('hooks.log') }).verifyRounds, { runs: 0, failures: 0, fixedInTurn: 0, giveUps: 0, timeouts: 0 });
});
test('sem hooks.log → guardBlocks null', () => assert.equal(aggregate([s], { ...o, hookLog: undefined }).guardBlocks, null));
test('hooks.log ausente → null', () => assert.equal(aggregate([s], { ...o, hookLog: F('nope.log') }).guardBlocks, null));
test('hooks.log conta decision=deny', () => assert.equal(aggregate([s], { ...o, hookLog: F('hooks.log') }).guardBlocks, 2));
test('groupBy session/project/day', () => {
  assert.deepEqual(r.groups.map((g) => g.key), ['s2']);
  assert.deepEqual(aggregate([s], { ...o, groupBy: 'project' }).groups.map((g) => g.key), ['c--Acme-App']);
  const d = aggregate([s], { ...o, groupBy: 'day' }).groups;
  assert.deepEqual(d.map((g) => g.key), ['2026-01-02']);
  assert.equal(d[0].input, 12);
});
test('since filtra deny do hooks.log por ts', () => {
  const g = (since) => aggregate([s], { ...o, hookLog: F('hooks.log'), since }).guardBlocks;
  assert.equal(g(new Date('2026-01-02T10:00:01.500Z')), 1);
  assert.equal(g(new Date('2026-01-02T10:00:00.000Z')), 2);
  assert.equal(g(new Date('2999-01-01')), 0);
});
test('skippedLines somado', () => assert.equal(aggregate([{ ...s, skippedLines: 2 }, { ...s, skippedLines: 3 }], o).skippedLines, 5));
test('sem dados → taxas 0', () => {
  const e = aggregate([], o);
  assert.equal(e.totals.cacheHitRate, 0);
  assert.equal(e.rework.rate, 0);
});

test('since filtra uso e eventos por ts, não só o arquivo (bate com ccusage)', () => {
  const old = '2026-11-01T10:00:00Z', neu = '2026-11-03T10:00:00Z';
  const sess = {
    sessionId: 's', project: 'p', isSubagent: false, skippedLines: 0,
    usage: [
      { key: 'a', ts: old, input: 100, output: 100, cacheRead: 100, cacheWrite: 100 },
      { key: 'b', ts: neu, input: 1, output: 2, cacheRead: 3, cacheWrite: 4 },
    ],
    events: [
      { kind: 'tool_use', ts: old, toolName: 'Read', toolUseId: 'x', input: {} },
      { kind: 'tool_use', ts: neu, toolName: 'Bash', toolUseId: 'y', input: {} },
    ],
  };
  const r = aggregate([sess], { groupBy: 'day', since: new Date('2026-11-02T00:00:00Z') });
  assert.deepEqual({ ...r.totals, cacheHitRate: 0 }, { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, cacheHitRate: 0 });
  assert.deepEqual(r.toolCalls, { Bash: 1 });
  assert.deepEqual(r.groups.map((g) => g.key), ['2026-11-03']);
});

// --- initialContextTokens ---
const mkSession = (usage, isSubagent = false) => ({
  sessionId: 's', project: 'p', isSubagent, skippedLines: 0, events: [],
  usage: usage.map((u, i) => ({ key: String(i), output: 0, input: 0, cacheRead: 0, cacheWrite: 0, ...u })),
});

test('aggregate: initialContextTokens = média do 1o usage das sessões principais, ignora subagente', () => {
  const r = aggregate([
    mkSession([{ ts: '2026-11-03T10:00:00Z', input: 10, cacheRead: 9000, cacheWrite: 990 }, { ts: '2026-11-03T10:01:00Z', input: 500 }]),
    mkSession([{ ts: '2026-11-03T11:00:00Z', input: 4000, cacheRead: 10000 }]),
    mkSession([{ ts: '2026-11-03T11:00:00Z', input: 99999 }], true),
  ], { groupBy: 'session' });
  assert.equal(r.initialContextTokens, 12000);
  assert.equal(r.sessions, 2);
});

test('aggregate: usage fora da janela since não conta como 1o', () => {
  const r = aggregate([
    mkSession([{ ts: '2026-11-01T10:00:00Z', input: 99999 }, { ts: '2026-11-03T10:00:00Z', input: 7000 }]),
  ], { groupBy: 'session', since: new Date('2026-11-02T00:00:00Z') });
  assert.equal(r.initialContextTokens, 7000);
});

test('aggregate: sem sessões → initialContextTokens 0 e sessions 0', () => {
  const r = aggregate([], o);
  assert.equal(r.initialContextTokens, 0);
  assert.equal(r.sessions, 0);
});

// --- verify-gate e lesson-nudge (Fase 3) ---
const SINCE = new Date('2026-11-20T00:00:00.000Z');
const rv = aggregate([s], { ...o, hookLog: F('hooks-verify.log'), since: SINCE });

test('verifyRounds conta por outcome', () => {
  assert.deepEqual(rv.verifyRounds, { runs: 10, failures: 4, fixedInTurn: 2, giveUps: 1, timeouts: 1 });
});

test('sem log → verifyRounds null e nudges null', () => {
  const x = aggregate([s], { ...o, hookLog: F('nope.log') });
  assert.equal(x.verifyRounds, null);
  assert.equal(x.rework.nudges, null);
});

test('guardBlocks inclui hooks.log.1', () => assert.equal(rv.guardBlocks, 2));

test('rework.nudges', () => assert.equal(rv.rework.nudges, 2));

test('padrões da config', () => {
  const x = aggregate([s], { ...o, correctionPatterns: ['refaz'] });
  assert.equal(x.rework.corrections, 0);
  const y = aggregate([s], { ...o, correctionPatterns: ['ERRADO'] });
  assert.equal(y.rework.corrections, 1);
});
